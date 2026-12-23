import { sendVoiceSignal, subscribeVoiceSignals } from "@/lib/roomService";
import type { VoiceSignalMessage, VoiceStatus } from "@/types/game";

export const DEFAULT_PROXIMITY_DISTANCE = 12;

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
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
  pc: RTCPeerConnection;
  gainNode: GainNode | null;
  sourceNode: MediaStreamAudioSourceNode | null;
  sinkAudioEl: HTMLAudioElement | null;
  pendingCandidates: RTCIceCandidateInit[];
  connected: boolean;
}

function makeSignalId(): string {
  return `sig-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
  private loopbackSource: MediaStreamAudioSourceNode | null = null;
  private loopbackGain: GainNode | null = null;
  private loopbackEnabled = false;
  private peers = new Map<string, PeerAudioEntry>();
  private unsubSignals: (() => void) | null = null;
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

  async start(): Promise<void> {
    if (this.disposed) return;

    // Subscribe to room signaling right away so we can receive audio even if mic is denied
    if (!this.unsubSignals) {
      this.unsubSignals = subscribeVoiceSignals(
        this.roomCode,
        this.mode,
        this.localPlayerId,
        (signal) => {
          void this.handleIncomingSignal(signal);
        }
      );
    }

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
      this.ensureAudioContext();
      this.setStatus("active");

      // Attach local audio tracks to any existing peer connections
      for (const [remoteId, entry] of this.peers.entries()) {
        const senders = entry.pc.getSenders();
        if (senders.length === 0) {
          stream.getTracks().forEach((track) => {
            entry.pc.addTrack(track, stream);
          });
          if (this.localPlayerId < remoteId) {
            void this.createAndSendOffer(remoteId, entry);
          }
        }
      }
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

  syncPeers(remotePlayerIds: string[]): void {
    if (this.disposed) return;
    const activeSet = new Set(remotePlayerIds);

    // Close connections for players who left the room
    for (const [remoteId] of this.peers.entries()) {
      if (!activeSet.has(remoteId)) {
        this.closePeer(remoteId);
      }
    }

    // Create connections for newly present players
    for (const remoteId of remotePlayerIds) {
      if (remoteId === this.localPlayerId) continue;
      if (!this.peers.has(remoteId)) {
        const entry = this.createPeerEntry(remoteId);
        if (this.localPlayerId < remoteId) {
          void this.createAndSendOffer(remoteId, entry);
        }
      }
    }
  }

  private createPeerEntry(remoteId: string): PeerAudioEntry {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    const entry: PeerAudioEntry = {
      pc,
      gainNode: null,
      sourceNode: null,
      sinkAudioEl: null,
      pendingCandidates: [],
      connected: false,
    };

    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => {
        pc.addTrack(track, this.localStream!);
      });
    } else {
      pc.addTransceiver("audio", { direction: "recvonly" });
    }

    pc.onicecandidate = (event) => {
      if (!event.candidate || this.disposed) return;
      void sendVoiceSignal(this.roomCode, this.mode, {
        id: makeSignalId(),
        from: this.localPlayerId,
        to: remoteId,
        kind: "ice",
        candidate: event.candidate.toJSON(),
        createdAt: Date.now(),
      });
    };

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      entry.connected = state === "connected";
      this.onPeerStateChange();
    };

    pc.ontrack = (event) => {
      const remoteStream = event.streams[0] ?? new MediaStream([event.track]);
      this.attachRemoteStream(entry, remoteStream);
      entry.connected = true;
      this.onPeerStateChange();
    };

    this.peers.set(remoteId, entry);
    return entry;
  }

  private attachRemoteStream(entry: PeerAudioEntry, stream: MediaStream): void {
    if (this.disposed) return;

    // Chromium requires a muted audio element attached to remote WebRTC stream for AudioContext decoding
    if (typeof document !== "undefined" && !entry.sinkAudioEl) {
      const audioEl = document.createElement("audio");
      audioEl.srcObject = stream;
      audioEl.muted = true;
      audioEl.autoplay = true;
      void audioEl.play().catch(() => {});
      entry.sinkAudioEl = audioEl;
    }

    const ctx = this.ensureAudioContext();
    if (!ctx) return;

    if (entry.sourceNode) {
      entry.sourceNode.disconnect();
    }
    if (entry.gainNode) {
      entry.gainNode.disconnect();
    }

    const source = ctx.createMediaStreamSource(stream);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(gain);
    gain.connect(ctx.destination);

    entry.sourceNode = source;
    entry.gainNode = gain;
  }

  private async createAndSendOffer(
    remoteId: string,
    entry: PeerAudioEntry
  ): Promise<void> {
    try {
      const offer = await entry.pc.createOffer({ offerToReceiveAudio: true });
      await entry.pc.setLocalDescription(offer);
      await sendVoiceSignal(this.roomCode, this.mode, {
        id: makeSignalId(),
        from: this.localPlayerId,
        to: remoteId,
        kind: "offer",
        sdp: offer,
        createdAt: Date.now(),
      });
    } catch {
      // Ignore transient signaling errors
    }
  }

  private async handleIncomingSignal(signal: VoiceSignalMessage): Promise<void> {
    if (this.disposed) return;
    const remoteId = signal.from;

    if (signal.kind === "hangup") {
      this.closePeer(remoteId);
      return;
    }

    const entry = this.peers.get(remoteId) ?? this.createPeerEntry(remoteId);

    try {
      if (signal.kind === "offer" && signal.sdp) {
        await entry.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        await this.flushCandidates(entry);
        const answer = await entry.pc.createAnswer();
        await entry.pc.setLocalDescription(answer);
        await sendVoiceSignal(this.roomCode, this.mode, {
          id: makeSignalId(),
          from: this.localPlayerId,
          to: remoteId,
          kind: "answer",
          sdp: answer,
          createdAt: Date.now(),
        });
      } else if (signal.kind === "answer" && signal.sdp) {
        if (entry.pc.signalingState === "have-local-offer") {
          await entry.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
          await this.flushCandidates(entry);
        }
      } else if (signal.kind === "ice" && signal.candidate) {
        if (entry.pc.remoteDescription) {
          await entry.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
        } else {
          entry.pendingCandidates.push(signal.candidate);
        }
      }
    } catch {
      // Ignore out-of-order / stale signaling packets
    }
  }

  private async flushCandidates(entry: PeerAudioEntry): Promise<void> {
    while (entry.pendingCandidates.length > 0) {
      const cand = entry.pendingCandidates.shift();
      if (cand) {
        try {
          await entry.pc.addIceCandidate(new RTCIceCandidate(cand));
        } catch {
          // Ignore invalid candidate
        }
      }
    }
  }

  setPeerGain(remoteId: string, gainValue: number): void {
    const entry = this.peers.get(remoteId);
    if (!entry?.gainNode || !this.audioCtx) return;
    const clamped = Math.max(0, Math.min(1, gainValue));
    entry.gainNode.gain.setTargetAtTime(clamped, this.audioCtx.currentTime, 0.06);
  }

  isPeerConnected(remoteId: string): boolean {
    return this.peers.get(remoteId)?.connected ?? false;
  }

  private closePeer(remoteId: string): void {
    const entry = this.peers.get(remoteId);
    if (!entry) return;
    try {
      entry.sourceNode?.disconnect();
      entry.gainNode?.disconnect();
      if (entry.sinkAudioEl) {
        entry.sinkAudioEl.pause();
        entry.sinkAudioEl.srcObject = null;
      }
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
    if (this.unsubSignals) {
      this.unsubSignals();
      this.unsubSignals = null;
    }
    for (const remoteId of Array.from(this.peers.keys())) {
      void sendVoiceSignal(this.roomCode, this.mode, {
        id: makeSignalId(),
        from: this.localPlayerId,
        to: remoteId,
        kind: "hangup",
        createdAt: Date.now(),
      });
      this.closePeer(remoteId);
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((track) => track.stop());
      this.localStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }
}
