export type SoundKind =
  | "pick"
  | "drop"
  | "chop"
  | "squeeze"
  | "pour"
  | "addon_ice"
  | "addon_mint"
  | "addon_other"
  | "coin"
  | "buy"
  | "error"
  | "angry"
  | "seat_sit"
  | "seat_stand"
  | "rush_warn"
  | "rush_start"
  | "vip_arrive"
  | "quest_done";

const SFX_MUTE_STORAGE_KEY = "koshk-lemon-sfx-muted-v1";

let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!audioCtx) {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctor) return null;
    audioCtx = new Ctor();
  }
  if (audioCtx.state === "suspended") {
    void audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

/**
 * Unlocks Web Audio playback on the first user click/touch/key gesture.
 */
export function unlockGameAudio(): void {
  const ctx = getCtx();
  if (ctx && ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
}

export function readSfxMuted(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(SFX_MUTE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writeSfxMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SFX_MUTE_STORAGE_KEY, muted ? "1" : "0");
  } catch {
    // Ignore storage quota issues
  }
}

export function playGameSound(kind: SoundKind, muted: boolean): void {
  if (muted) return;
  const ctx = getCtx();
  if (!ctx) return;

  const now = ctx.currentTime;

  const beep = (
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = "triangle",
    gainPeak = 0.14,
    delay = 0
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + delay);
    osc.frequency.exponentialRampToValueAtTime(
      Math.max(40, endFreq),
      now + delay + duration
    );

    gain.gain.setValueAtTime(0.0001, now + delay);
    gain.gain.linearRampToValueAtTime(gainPeak, now + delay + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + duration + 0.02);
  };

  switch (kind) {
    case "pick":
      beep(420, 680, 0.1, "sine", 0.13);
      break;
    case "drop":
      beep(360, 180, 0.11, "triangle", 0.12);
      break;
    case "chop":
      beep(240, 110, 0.08, "square", 0.09);
      beep(520, 320, 0.06, "triangle", 0.08, 0.03);
      break;
    case "squeeze":
      beep(280, 520, 0.14, "sine", 0.12, 0);
      beep(440, 660, 0.12, "sine", 0.1, 0.07);
      beep(580, 360, 0.08, "triangle", 0.07, 0.14);
      break;
    case "pour":
      beep(480, 840, 0.18, "sine", 0.12);
      break;
    case "addon_ice":
      // Crisp crystalline ice-cube clink
      beep(1480, 1960, 0.07, "sine", 0.11, 0);
      beep(1920, 2340, 0.08, "triangle", 0.09, 0.05);
      break;
    case "addon_mint":
      // Light fresh leaf chime
      beep(680, 920, 0.09, "sine", 0.1, 0);
      beep(920, 1180, 0.08, "sine", 0.08, 0.05);
      break;
    case "addon_other":
      beep(600, 880, 0.1, "triangle", 0.11, 0);
      break;
    case "coin":
      // Crisp cash-register sale bell
      beep(880, 880, 0.07, "triangle", 0.14, 0);
      beep(1318.5, 1568, 0.19, "sine", 0.15, 0.06);
      break;
    case "buy":
      beep(523.25, 523.25, 0.08, "triangle", 0.14, 0);
      beep(659.25, 659.25, 0.08, "triangle", 0.14, 0.07);
      beep(783.99, 1046.5, 0.18, "triangle", 0.15, 0.14);
      break;
    case "error":
      beep(210, 150, 0.14, "sawtooth", 0.09);
      break;
    case "angry":
      // Annoyed huff/grumble
      beep(270, 155, 0.18, "sawtooth", 0.12, 0);
      beep(205, 105, 0.26, "square", 0.1, 0.16);
      break;
    case "seat_sit":
      // Subtle wooden chair scoot/sit
      beep(190, 130, 0.09, "triangle", 0.07, 0);
      break;
    case "seat_stand":
      // Light upward chair stand cue
      beep(150, 235, 0.09, "triangle", 0.065, 0);
      break;
    case "rush_warn":
      // Urgent 3-pulse pre-rush warning
      beep(660, 660, 0.08, "triangle", 0.13, 0);
      beep(660, 660, 0.08, "triangle", 0.13, 0.14);
      beep(880, 880, 0.14, "triangle", 0.14, 0.28);
      break;
    case "rush_start":
      // Energetic Rush Hour fanfare
      beep(523.25, 659.25, 0.1, "triangle", 0.14, 0);
      beep(659.25, 783.99, 0.1, "triangle", 0.15, 0.09);
      beep(783.99, 1046.5, 0.24, "triangle", 0.16, 0.18);
      break;
    case "vip_arrive":
      // Golden VIP inspector chime
      beep(587.33, 587.33, 0.09, "sine", 0.13, 0);
      beep(880, 880, 0.1, "sine", 0.14, 0.09);
      beep(1174.66, 1318.5, 0.22, "triangle", 0.15, 0.18);
      break;
    case "quest_done":
      // Rewarding quest completion chord
      beep(523.25, 523.25, 0.08, "triangle", 0.13, 0);
      beep(659.25, 659.25, 0.08, "triangle", 0.13, 0.07);
      beep(783.99, 783.99, 0.09, "triangle", 0.14, 0.14);
      beep(1046.5, 1046.5, 0.24, "sine", 0.15, 0.21);
      break;
  }
}
