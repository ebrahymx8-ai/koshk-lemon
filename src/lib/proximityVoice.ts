import {
  getVoiceDirectionKey,
  getVoicePairId,
  sendVoiceSignal,
  subscribePairVoiceSignals,
} from "@/lib/roomService";
import type { VoiceSignalMessage, VoiceStatus } from "@/types/game";

export const DEFAULT_PROXIMITY_DISTANCE = 12;

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
  ],
};

export function computeProximityGain(
  distance: number,
  maxDistance = DEFAULT_PROXIMITY_DISTANCE
): number {
  if (!Number.isFinite(distance) || maxDistance <= 0 || distance >= maxDistance) {
    return 0;
  }
  const fullVolumeRadius = Math.min(2.2, maxDistance * 0.25);
  if (distance <= fullVolumeRadius) return 1;
  const t = (distance - fullVolumeRadius) / Math.max(0.01, maxDistance - fullVolumeRadius);
  return Math.max(0, Math.min(1, Math.pow(1 - t, 1.35)));
}

export function computeDistance3D(
  a: [number, number, number],
  b: [number, number, number]
): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

interface PeerAudioEntry {
  remoteId: string;
  pairId: string;
  isInitiator: boolean; // Deterministic: localPlayerId < remoteId initiates offers
  polite: boolean; // Deterministic: localPlayerId > remoteId yields on glare
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement | null;
  remoteStream: MediaStream | null;
  analyser: AnalyserNode | null;
  analyserSource: MediaStreamAudioSourceNode | null;
  analyserBuf: Uint8Array<ArrayBuffer> | null;
  pendingCandidates: RTCIceCandidateInit[];
  unsubPair: () => void;
  makingOffer: boolean;
  ignoreOffer: boolean;
  targetGain: number;
  connected: boolean;
  connectionState: RTCPeerConnectionState;
  audioBlocked: boolean;
  speaking: boolean;
  audioLevel: number; // 0..100
}

function makeSignalId(): string {
  return `sig-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function computeRmsLevel(
  analyser: AnalyserNode | null,
  buf: Uint8Array<ArrayBuffer> | null
): number {
  if (!analyser || !buf) return 0;
  analyser.getByteTimeDomainData(buf);
  let sumSq = 0;
  for (let i = 0; i < buf.length; i++) {
    const centered = (buf[i] - 128) / 128;
    sumSq += centered * centered;
  }
  return Math.sqrt(sumSq / buf.length);
}

function rmsToMeterPercent(rms: number): number {
  // Maps quiet room ~0.005 -> 0% and normal speech ~0.18 -> 100% smoothly
  const normalized = Math.max(0, (rms - 0.006) / 0.16);
  return Math.max(0, Math.min(100, Math.round(normalized * 100)));
}

export class ProximityVoiceManager {
  private roomCode: string;
  private mode: "firebase" | "local";
  private localPlayerId: string;
  private localStreamRef: { current: MediaStream | null };
  private onStatusChange: (status: VoiceStatus) => void;
  private onPeerStateChange: () => void;

  private status: VoiceStatus = "idle";
  private micMuted = false;
  private startingMicPromise: Promise<void> | null = null;
  private audioCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private localAnalyserSource: MediaStreamAudioSourceNode | null = null;
  private localAnalyserBuf: Uint8Array<ArrayBuffer> | null = null;
  private loopbackSource: MediaStreamAudioSourceNode | null = null;
  private loopbackGain: GainNode | null = null;
  private loopbackEnabled = false;
  private audioContainerEl: HTMLDivElement | null = null;
  private peers = new Map<string, PeerAudioEntry>();
  private disposed = false;

  constructor(options: {
    roomCode: string;
    mode: "firebase" | "local";
    localPlayerId: string;
    initialMicMuted: boolean;
    localStreamRef?: { current: MediaStream | null };
    onStatusChange: (status: VoiceStatus) => void;
    onPeerStateChange: () => void;
  }) {
    this.roomCode = options.roomCode;
    this.mode = options.mode;
    this.localPlayerId = options.localPlayerId;
    this.micMuted = options.initialMicMuted;
    this.localStreamRef = options.localStreamRef ?? { current: null };
    this.onStatusChange = options.onStatusChange;
    this.onPeerStateChange = options.onPeerStateChange;
  }

  private getLocalStream(): MediaStream | null {
    const stream = this.localStreamRef.current;
    if (!stream) return null;
    const hasLiveTrack = stream
      .getAudioTracks()
      .some((t) => t.readyState === "live");
    if (!hasLiveTrack) {
      this.localStreamRef.current = null;
      return null;
    }
    return stream;
  }

  private setStatus(next: VoiceStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.onStatusChange(next);
  }

  private ensureAudioContainer(): HTMLDivElement | null {
    if (typeof document === "undefined") return null;
    if (!this.audioContainerEl) {
      const container = document.createElement("div");
      container.setAttribute("data-koshk-voice-sink", this.roomCode);
      container.style.position = "fixed";
      container.style.width = "0";
      container.style.height = "0";
      container.style.overflow = "hidden";
      container.style.pointerEvents = "none";
      document.body.appendChild(container);
      this.audioContainerEl = container;
    }
    return this.audioContainerEl;
  }

  private ensureAudioContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.audioCtx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return null;
      this.audioCtx = new Ctor();
    }
    if (this.audioCtx.state === "suspended") {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private attachLocalAnalyser(stream: MediaStream): void {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    try {
      this.localAnalyserSource?.disconnect();
      this.localAnalyser?.disconnect();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      this.localAnalyserSource = source;
      this.localAnalyser = analyser;
      this.localAnalyserBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    } catch {
      // Ignore analyser init errors on restricted audio stacks
    }
  }

  /**
   * Captures the device's own microphone via `getUserMedia({ audio: true })`, stores it
   * in `localStreamRef` (persisting across re-renders), and attaches tracks to all open
   * peer connections (with automatic renegotiation if any connection was already opened).
   */
  async start(): Promise<void> {
    if (this.disposed) return;

    if (
      typeof navigator === "undefined" ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== "function"
    ) {
      this.setStatus("unavailable");
      return;
    }

    const existing = this.getLocalStream();
    if (existing) {
      this.applyMicMuteToTracks();
      this.attachLocalAnalyser(existing);
      this.setStatus("active");
      await this.attachLocalTracksToAllPeers();
      return;
    }

    if (this.startingMicPromise) {
      return this.startingMicPromise;
    }

    this.setStatus("connecting");
    this.startingMicPromise = (async () => {
      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: false,
          });
        } catch (constraintErr) {
          const name = constraintErr instanceof Error ? constraintErr.name : "";
          if (
            name === "NotAllowedError" ||
            name === "PermissionDeniedError" ||
            name === "SecurityError"
          ) {
            throw constraintErr;
          }
          // Fallback to plain `{ audio: true }` on devices rejecting advanced constraints
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        }

        if (this.disposed) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        this.localStreamRef.current = stream;
        this.applyMicMuteToTracks();
        this.attachLocalAnalyser(stream);
        this.setStatus("active");

        // Immediately add/replace local mic track on ALL open RTCPeerConnections & renegotiate if needed
        await this.attachLocalTracksToAllPeers();
      } catch (err) {
        if (this.disposed) return;
        const name = err instanceof Error ? err.name : "";
        if (
          name === "NotAllowedError" ||
          name === "PermissionDeniedError" ||
          name === "SecurityError"
        ) {
          this.setStatus("denied");
        } else {
          this.setStatus("unavailable");
        }
      } finally {
        this.startingMicPromise = null;
      }
    })();

    return this.startingMicPromise;
  }

  /**
   * Ensures all audio tracks from `localStream` are attached to a single `RTCPeerConnection`
   * using standard Unified Plan semantics (no orphaned transceivers!).
   * Returns `true` if SDP renegotiation is needed so the remote peer receives our track.
   */
  private async ensureLocalTracksOnPeer(entry: PeerAudioEntry): Promise<boolean> {
    const stream = this.getLocalStream();
    if (!stream || this.disposed) return false;
    const tracks = stream.getAudioTracks();
    if (tracks.length === 0) return false;

    const pc = entry.pc;
    let needsRenegotiation = false;

    for (const track of tracks) {
      // 1. Already sending this exact track?
      const alreadySending = pc
        .getSenders()
        .some((s) => s.track && s.track.id === track.id);
      if (alreadySending) {
        const matchedTransceiver = pc
          .getTransceivers()
          .find((tr) => tr.sender.track?.id === track.id);
        if (matchedTransceiver) {
          if (matchedTransceiver.direction !== "sendrecv") {
            matchedTransceiver.direction = "sendrecv";
          }
          if (
            matchedTransceiver.currentDirection &&
            matchedTransceiver.currentDirection !== "sendrecv" &&
            matchedTransceiver.currentDirection !== "sendonly"
          ) {
            needsRenegotiation = true;
          }
        }
        continue;
      }

      // 2. Reuse an active audio transceiver (e.g. from incoming remote offer or initial offerer m-line)
      const audioTransceiver = pc
        .getTransceivers()
        .find(
          (tr) =>
            tr.currentDirection !== "stopped" &&
            tr.direction !== "stopped" &&
            (tr.receiver.track?.kind === "audio" || tr.sender.track?.kind === "audio")
        );

      if (audioTransceiver) {
        try {
          audioTransceiver.direction = "sendrecv";
          await audioTransceiver.sender.replaceTrack(track);
          if (typeof audioTransceiver.sender.setStreams === "function") {
            audioTransceiver.sender.setStreams(stream);
          }
          if (
            audioTransceiver.currentDirection !== "sendrecv" &&
            audioTransceiver.currentDirection !== "sendonly"
          ) {
            needsRenegotiation = true;
          }
        } catch {
          pc.addTrack(track, stream);
          needsRenegotiation = true;
        }
      } else {
        // 3. No audio transceiver yet -> standard `pc.addTrack(track, localStream)`
        pc.addTrack(track, stream);
        needsRenegotiation = true;
      }
    }

    return needsRenegotiation;
  }

  private async attachLocalTracksToAllPeers(): Promise<void> {
    if (!this.getLocalStream() || this.disposed) return;

    for (const entry of this.peers.values()) {
      try {
        const needsRenegotiation = await this.ensureLocalTracksOnPeer(entry);
        if (needsRenegotiation && entry.pc.signalingState === "stable") {
          // If the connection was already negotiated without our mic (e.g. late mic enable), renegotiate now!
          if (entry.pc.remoteDescription || entry.isInitiator) {
            await this.createAndSendOffer(entry);
          }
        }
      } catch (err) {
        console.error("[voice] attachLocalTracksToAllPeers error", {
          pairId: entry.pairId,
          err,
        });
      }
    }
  }

  private applyMicMuteToTracks(): void {
    const stream = this.getLocalStream();
    if (!stream) return;
    stream.getAudioTracks().forEach((track) => {
      track.enabled = !this.micMuted;
    });
    if (this.loopbackGain && this.audioCtx) {
      const target = this.loopbackEnabled && !this.micMuted ? 0.32 : 0;
      this.loopbackGain.gain.setTargetAtTime(target, this.audioCtx.currentTime, 0.04);
    }
  }

  setMicMuted(muted: boolean): void {
    this.micMuted = muted;
    this.applyMicMuteToTracks();
    this.ensureAudioContext();
  }

  /**
   * Explicit user-gesture audio unlock (`resumeAudio` / `play()`).
   * Unlocks AudioContext and retries `.play()` on every peer's `<audio>` element.
   */
  async resumeAudio(): Promise<boolean> {
    if (this.disposed) return false;
    let allUnlocked = true;

    const ctx = this.ensureAudioContext();
    if (ctx && ctx.state === "suspended") {
      try {
        await ctx.resume();
      } catch {
        allUnlocked = false;
      }
    }

    for (const entry of this.peers.values()) {
      if (entry.audioEl && entry.remoteStream) {
        entry.audioEl.muted = entry.targetGain <= 0.005;
        entry.audioEl.volume = Math.max(0, Math.min(1, entry.targetGain));
        try {
          await entry.audioEl.play();
          entry.audioBlocked = false;
        } catch {
          entry.audioBlocked = true;
          allUnlocked = false;
        }
      }
    }

    this.onPeerStateChange();
    return allUnlocked;
  }

  hasBlockedAudio(): boolean {
    if (this.audioCtx && this.audioCtx.state === "suspended" && this.peers.size > 0) {
      return true;
    }
    for (const entry of this.peers.values()) {
      if (entry.audioBlocked) return true;
    }
    return false;
  }

  getLocalAudioLevel(): number {
    if (this.micMuted || !this.getLocalStream()) return 0;
    const rms = computeRmsLevel(this.localAnalyser, this.localAnalyserBuf);
    return rmsToMeterPercent(rms);
  }

  isLocalSpeaking(): boolean {
    return this.getLocalAudioLevel() >= 14;
  }

  setLoopbackTest(enabled: boolean): void {
    this.loopbackEnabled = enabled;
    if (!enabled) {
      if (this.loopbackSource) {
        this.loopbackSource.disconnect();
        this.loopbackSource = null;
      }
      if (this.loopbackGain) {
        this.loopbackGain.disconnect();
        this.loopbackGain = null;
      }
      return;
    }

    const stream = this.getLocalStream();
    if (!stream) return;
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    if (!this.loopbackSource) {
      this.loopbackSource = ctx.createMediaStreamSource(stream);
      this.loopbackGain = ctx.createGain();
      this.loopbackGain.gain.value = this.micMuted ? 0 : 0.32;
      this.loopbackSource.connect(this.loopbackGain);
      this.loopbackGain.connect(ctx.destination);
    }
  }

  /**
   * Synchronizes full-mesh peer connections with ALL other online players in the room.
   * Rule: lexicographically smaller `playerId` initiates the initial offer to prevent glare.
   */
  syncPeers(remotePlayerIds: string[]): void {
    if (this.disposed) return;
    const activeSet = new Set(remotePlayerIds.filter((id) => id && id !== this.localPlayerId));

    // Close connections & remove Firestore listeners for players who left the room
    for (const remoteId of Array.from(this.peers.keys())) {
      if (!activeSet.has(remoteId)) {
        this.closePeer(remoteId);
      }
    }

    // Create a dedicated bidirectional connection for every active teammate in the room
    for (const remoteId of activeSet) {
      if (!this.peers.has(remoteId)) {
        const entry = this.createPeerEntry(remoteId);
        // Fixed deterministic offer initiator: smaller playerId starts the initial offer
        if (entry.isInitiator) {
          void this.createAndSendOffer(entry);
        }
      }
    }
  }

  private createPeerEntry(remoteId: string): PeerAudioEntry {
    const pairId = getVoicePairId(this.localPlayerId, remoteId);
    const isInitiator = this.localPlayerId < remoteId;
    const polite = !isInitiator;
    const pc = new RTCPeerConnection(RTC_CONFIG);

    // Add all local microphone tracks via `pc.addTrack(track, localStream)` right away if available!
    // Never pre-add an empty transceiver on the Answerer so Unified Plan never orphans a transceiver.
    const stream = this.getLocalStream();
    if (stream) {
      stream.getAudioTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });
    } else if (isInitiator) {
      // Offerer without mic yet still negotiates a single audio m-line to receive remote audio
      pc.addTransceiver("audio", { direction: "recvonly" });
    }

    const entry: PeerAudioEntry = {
      remoteId,
      pairId,
      isInitiator,
      polite,
      pc,
      audioEl: null,
      remoteStream: null,
      analyser: null,
      analyserSource: null,
      analyserBuf: null,
      pendingCandidates: [],
      unsubPair: () => {},
      makingOffer: false,
      ignoreOffer: false,
      targetGain: 0.85,
      connected: false,
      connectionState: pc.connectionState,
      audioBlocked: false,
      speaking: false,
      audioLevel: 0,
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || this.disposed) return;
      void sendVoiceSignal(this.roomCode, this.mode, {
        id: makeSignalId(),
        pairId,
        channelKey: getVoiceDirectionKey(this.localPlayerId, remoteId),
        from: this.localPlayerId,
        to: remoteId,
        kind: "ice",
        candidate: event.candidate.toJSON(),
        createdAt: Date.now(),
      });
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      entry.connectionState = state;
      entry.connected = state === "connected";
      if (state === "failed" && entry.isInitiator && !this.disposed) {
        void this.createAndSendOffer(entry, true);
      }
      this.onPeerStateChange();
    };

    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") {
        entry.connected = true;
        if (entry.connectionState === "new" || entry.connectionState === "connecting") {
          entry.connectionState = "connected";
        }
        this.onPeerStateChange();
      } else if (pc.iceConnectionState === "failed") {
        entry.connected = false;
        entry.connectionState = "failed";
        this.onPeerStateChange();
      }
    };

    pc.ontrack = (event) => {
      const remoteStream = event.streams[0] ?? new MediaStream([event.track]);
      this.attachRemoteStream(entry, remoteStream);
      entry.connected = true;
      if (entry.connectionState === "new" || entry.connectionState === "connecting") {
        entry.connectionState = "connected";
      }
      this.onPeerStateChange();
    };

    // Subscribe to this pair's dedicated Firestore/BroadcastChannel signaling docs
    entry.unsubPair = subscribePairVoiceSignals(
      this.roomCode,
      this.mode,
      this.localPlayerId,
      remoteId,
      (signal) => {
        void this.handleIncomingSignal(entry, signal);
      }
    );

    this.peers.set(remoteId, entry);
    return entry;
  }

  private attachRemoteStream(entry: PeerAudioEntry, stream: MediaStream): void {
    if (this.disposed) return;
    entry.remoteStream = stream;

    // Dedicated unmuted `<audio autoPlay playsInline>` element per remote peer
    if (typeof document !== "undefined") {
      if (!entry.audioEl) {
        const audioEl = document.createElement("audio");
        audioEl.autoplay = true;
        audioEl.muted = false;
        audioEl.setAttribute("autoplay", "true");
        audioEl.setAttribute("playsinline", "true");
        audioEl.setAttribute("webkit-playsinline", "true");
        (audioEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
        audioEl.setAttribute("data-peer-id", entry.remoteId);
        const container = this.ensureAudioContainer();
        if (container) {
          container.appendChild(audioEl);
        }
        entry.audioEl = audioEl;
      }

      entry.audioEl.srcObject = stream;
      entry.audioEl.muted = entry.targetGain <= 0.005;
      entry.audioEl.volume = Math.max(0, Math.min(1, entry.targetGain));
      void entry.audioEl
        .play()
        .then(() => {
          entry.audioBlocked = false;
          this.onPeerStateChange();
        })
        .catch(() => {
          // Browser blocked autoplay until explicit user gesture (`resumeAudio`)
          entry.audioBlocked = true;
          this.onPeerStateChange();
        });
    }

    // Attach non-destination AnalyserNode for live remote VAD level meter (no duplicate audio output!)
    const ctx = this.ensureAudioContext();
    if (ctx) {
      try {
        entry.analyserSource?.disconnect();
        entry.analyser?.disconnect();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        entry.analyserSource = source;
        entry.analyser = analyser;
        entry.analyserBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
      } catch {
        // VAD meter is optional if AudioContext cannot bind remote stream
      }
    }
  }

  private async createAndSendOffer(
    entry: PeerAudioEntry,
    iceRestart = false
  ): Promise<void> {
    if (this.disposed || entry.makingOffer) return;
    entry.makingOffer = true;
    try {
      // Ensure local mic tracks are attached before creating every offer
      await this.ensureLocalTracksOnPeer(entry);
      const offer = await entry.pc.createOffer({
        offerToReceiveAudio: true,
        iceRestart,
      });
      if (this.disposed) return;
      await entry.pc.setLocalDescription(offer);
      await sendVoiceSignal(this.roomCode, this.mode, {
        id: makeSignalId(),
        pairId: entry.pairId,
        channelKey: getVoiceDirectionKey(this.localPlayerId, entry.remoteId),
        from: this.localPlayerId,
        to: entry.remoteId,
        kind: "offer",
        sdp: {
          type: offer.type,
          sdp: offer.sdp,
        },
        createdAt: Date.now(),
      });
    } catch (err) {
      console.error("[voice] createAndSendOffer failed", {
        pairId: entry.pairId,
        err,
      });
    } finally {
      entry.makingOffer = false;
    }
  }

  private async handleIncomingSignal(
    entry: PeerAudioEntry,
    signal: VoiceSignalMessage
  ): Promise<void> {
    if (this.disposed) return;

    if (signal.kind === "hangup") {
      this.closePeer(entry.remoteId);
      return;
    }

    const pc = entry.pc;

    try {
      if (signal.kind === "offer" && signal.sdp) {
        const offerCollision =
          entry.makingOffer || pc.signalingState !== "stable";
        entry.ignoreOffer = !entry.polite && offerCollision;
        if (entry.ignoreOffer) {
          return;
        }

        if (offerCollision && pc.signalingState === "have-local-offer") {
          await pc.setLocalDescription({ type: "rollback" });
        }

        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));

        // Attach local mic tracks onto the negotiated audio transceiver BEFORE creating the answer!
        await this.ensureLocalTracksOnPeer(entry);

        await this.flushCandidates(entry);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await sendVoiceSignal(this.roomCode, this.mode, {
          id: makeSignalId(),
          pairId: entry.pairId,
          channelKey: getVoiceDirectionKey(this.localPlayerId, entry.remoteId),
          from: this.localPlayerId,
          to: entry.remoteId,
          kind: "answer",
          sdp: {
            type: answer.type,
            sdp: answer.sdp,
          },
          createdAt: Date.now(),
        });
      } else if (signal.kind === "answer" && signal.sdp) {
        if (pc.signalingState === "have-local-offer") {
          await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await this.flushCandidates(entry);
        }
      } else if (signal.kind === "ice" && signal.candidate) {
        if (pc.remoteDescription && pc.remoteDescription.type) {
          await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } else {
          entry.pendingCandidates.push(signal.candidate);
        }
      }
    } catch (err) {
      if (!entry.ignoreOffer) {
        console.error("[voice] handleIncomingSignal error", {
          pairId: entry.pairId,
          kind: signal.kind,
          err,
        });
      }
    }
  }

  private async flushCandidates(entry: PeerAudioEntry): Promise<void> {
    while (entry.pendingCandidates.length > 0) {
      const cand = entry.pendingCandidates.shift();
      if (cand) {
        try {
          await entry.pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore stale ICE candidate
        }
      }
    }
  }

  setPeerGain(remoteId: string, gainValue: number): void {
    const entry = this.peers.get(remoteId);
    if (!entry) return;
    const clamped = Math.max(0, Math.min(1, gainValue));
    entry.targetGain = clamped;
    if (entry.audioEl) {
      entry.audioEl.volume = clamped;
      entry.audioEl.muted = clamped <= 0.005;
    }
  }

  getPeerDiagnostics(remoteId: string): {
    connected: boolean;
    connectionState: RTCPeerConnectionState;
    speaking: boolean;
    audioLevel: number;
    audioBlocked: boolean;
  } {
    const entry = this.peers.get(remoteId);
    if (!entry) {
      return {
        connected: false,
        connectionState: "new",
        speaking: false,
        audioLevel: 0,
        audioBlocked: false,
      };
    }
    const rms = computeRmsLevel(entry.analyser, entry.analyserBuf);
    entry.audioLevel = entry.connected ? rmsToMeterPercent(rms) : 0;
    entry.speaking = entry.connected && entry.audioLevel >= 14;
    return {
      connected: entry.connected,
      connectionState: entry.connectionState,
      speaking: entry.speaking,
      audioLevel: entry.audioLevel,
      audioBlocked: entry.audioBlocked,
    };
  }

  isPeerConnected(remoteId: string): boolean {
    return this.peers.get(remoteId)?.connected ?? false;
  }

  private closePeer(remoteId: string): void {
    const entry = this.peers.get(remoteId);
    if (!entry) return;
    try {
      entry.unsubPair();
    } catch {
      // Ignore listener teardown error
    }
    try {
      entry.analyserSource?.disconnect();
      entry.analyser?.disconnect();
      if (entry.audioEl) {
        entry.audioEl.pause();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove();
      }
      entry.pc.onicecandidate = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.oniceconnectionstatechange = null;
      entry.pc.ontrack = null;
      entry.pc.close();
    } catch {
      // Ignore cleanup errors
    }
    this.peers.delete(remoteId);
    this.onPeerStateChange();
  }

  dispose(): void {
    this.disposed = true;
    this.setLoopbackTest(false);
    for (const entry of Array.from(this.peers.values())) {
      void sendVoiceSignal(this.roomCode, this.mode, {
        id: makeSignalId(),
        pairId: entry.pairId,
        channelKey: getVoiceDirectionKey(this.localPlayerId, entry.remoteId),
        from: this.localPlayerId,
        to: entry.remoteId,
        kind: "hangup",
        createdAt: Date.now(),
      });
      this.closePeer(entry.remoteId);
    }
    try {
      this.localAnalyserSource?.disconnect();
      this.localAnalyser?.disconnect();
    } catch {
      // Ignore
    }
    this.localAnalyserSource = null;
    this.localAnalyser = null;
    this.localAnalyserBuf = null;
    if (this.audioContainerEl) {
      this.audioContainerEl.remove();
      this.audioContainerEl = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
