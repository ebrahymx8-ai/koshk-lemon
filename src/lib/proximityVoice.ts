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
  polite: boolean;
  pc: RTCPeerConnection;
  audioTransceiver: RTCRtpTransceiver;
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

export class ProximityVoiceManager {
  private roomCode: string;
  private mode: "firebase" | "local";
  private localPlayerId: string;
  private onStatusChange: (status: VoiceStatus) => void;
  private onPeerStateChange: () => void;

  private status: VoiceStatus = "idle";
  private micMuted = false;
  private localStream: MediaStream | null = null;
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
    onStatusChange: (status: VoiceStatus) => void;
    onPeerStateChange: () => void;
  }) {
    this.roomCode = options.roomCode;
    this.mode = options.mode;
    this.localPlayerId = options.localPlayerId;
    this.micMuted = options.initialMicMuted;
    this.onStatusChange = options.onStatusChange;
    this.onPeerStateChange = options.onPeerStateChange;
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

    if (this.localStream) {
      this.setStatus("active");
      await this.attachLocalTrackToAllPeers();
      return;
    }

    this.setStatus("connecting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      if (this.disposed) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.localStream = stream;
      this.applyMicMuteToTracks();
      this.attachLocalAnalyser(stream);
      this.setStatus("active");

      // Immediately attach the mic track via replaceTrack on every existing peer's sendrecv transceiver
      await this.attachLocalTrackToAllPeers();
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
    }
  }

  private async attachLocalTrackToAllPeers(): Promise<void> {
    if (!this.localStream || this.disposed) return;
    const audioTrack = this.localStream.getAudioTracks()[0] ?? null;
    if (!audioTrack) return;

    for (const entry of this.peers.values()) {
      try {
        entry.audioTransceiver.direction = "sendrecv";
        await entry.audioTransceiver.sender.replaceTrack(audioTrack);
        // Renegotiate if the negotiated direction wasn't already sendrecv
        if (
          entry.audioTransceiver.currentDirection !== "sendrecv" &&
          entry.pc.signalingState === "stable"
        ) {
          await this.createAndSendOffer(entry);
        }
      } catch {
        // Ignore transient replaceTrack errors on closing peers
      }
    }
  }

  private applyMicMuteToTracks(): void {
    if (!this.localStream) return;
    this.localStream.getAudioTracks().forEach((track) => {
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
        entry.audioEl.muted = false;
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

  isLocalSpeaking(): boolean {
    if (this.micMuted || !this.localStream) return false;
    return computeRmsLevel(this.localAnalyser, this.localAnalyserBuf) > 0.028;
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

    if (!this.localStream) return;
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    if (!this.loopbackSource) {
      this.loopbackSource = ctx.createMediaStreamSource(this.localStream);
      this.loopbackGain = ctx.createGain();
      this.loopbackGain.gain.value = this.micMuted ? 0 : 0.32;
      this.loopbackSource.connect(this.loopbackGain);
      this.loopbackGain.connect(ctx.destination);
    }
  }

  /**
   * Synchronizes full-mesh peer connections with ALL other online players in the room
   * (every pair gets its own `minId_maxId` signaling channel — never host-only).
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
        // Deterministic initiator per pair (minId offers immediately; both sides can renegotiate via Perfect Negotiation)
        if (!entry.polite) {
          void this.createAndSendOffer(entry);
        }
      }
    }
  }

  private createPeerEntry(remoteId: string): PeerAudioEntry {
    const pairId = getVoicePairId(this.localPlayerId, remoteId);
    // Perfect Negotiation: lexicographically greater ID is the polite peer on offer glare
    const polite = this.localPlayerId > remoteId;
    const pc = new RTCPeerConnection(RTC_CONFIG);

    // ALWAYS negotiate a bidirectional `sendrecv` transceiver so late mic grants work immediately via replaceTrack!
    const existingTrack = this.localStream?.getAudioTracks()[0] ?? null;
    const audioTransceiver = pc.addTransceiver("audio", {
      direction: "sendrecv",
      streams: this.localStream ? [this.localStream] : [],
    });
    if (existingTrack) {
      void audioTransceiver.sender.replaceTrack(existingTrack).catch(() => {});
    }

    const entry: PeerAudioEntry = {
      remoteId,
      pairId,
      polite,
      pc,
      audioTransceiver,
      audioEl: null,
      remoteStream: null,
      analyser: null,
      analyserSource: null,
      analyserBuf: null,
      pendingCandidates: [],
      unsubPair: () => {},
      makingOffer: false,
      ignoreOffer: false,
      targetGain: 0,
      connected: false,
      connectionState: pc.connectionState,
      audioBlocked: false,
      speaking: false,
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
      if (state === "failed") {
        // Attempt clean ICE restart if the connection drops
        if (!entry.polite && !this.disposed) {
          void this.createAndSendOffer(entry, true);
        }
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

    // Dedicated unmuted `<audio playsInline>` element per remote peer for reliable web & mobile playback
    if (typeof document !== "undefined") {
      if (!entry.audioEl) {
        const audioEl = document.createElement("audio");
        audioEl.autoplay = true;
        audioEl.muted = false;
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
      entry.audioEl.muted = false;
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

    // Attach non-destination AnalyserNode for live remote speaking detection (no duplicate audio output!)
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
        // Speaking meter is optional if AudioContext cannot bind remote stream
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
        // Ensure our local mic track is attached & direction is sendrecv before answering
        const localTrack = this.localStream?.getAudioTracks()[0] ?? null;
        entry.audioTransceiver.direction = "sendrecv";
        if (localTrack && entry.audioTransceiver.sender.track !== localTrack) {
          await entry.audioTransceiver.sender.replaceTrack(localTrack);
        }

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
    audioBlocked: boolean;
  } {
    const entry = this.peers.get(remoteId);
    if (!entry) {
      return {
        connected: false,
        connectionState: "new",
        speaking: false,
        audioBlocked: false,
      };
    }
    const rms = computeRmsLevel(entry.analyser, entry.analyserBuf);
    entry.speaking = entry.connected && rms > 0.025;
    return {
      connected: entry.connected,
      connectionState: entry.connectionState,
      speaking: entry.speaking,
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
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => track.stop());
      this.localStream = null;
    }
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
