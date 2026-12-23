type SoundKind =
  | "pick"
  | "drop"
  | "chop"
  | "squeeze"
  | "pour"
  | "coin"
  | "buy"
  | "error"
  | "angry";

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
    void audioCtx.resume();
  }
  return audioCtx;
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
    gain.gain.linearRampToValueAtTime(gainPeak, now + delay + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + delay + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + delay);
    osc.stop(now + delay + duration + 0.02);
  };

  switch (kind) {
    case "pick":
      beep(420, 680, 0.11, "sine", 0.14);
      break;
    case "drop":
      beep(360, 180, 0.12, "triangle", 0.13);
      break;
    case "chop":
      beep(240, 110, 0.09, "square", 0.1);
      beep(520, 320, 0.07, "triangle", 0.08, 0.03);
      break;
    case "squeeze":
      beep(300, 480, 0.16, "sine", 0.12);
      beep(460, 620, 0.14, "sine", 0.1, 0.08);
      break;
    case "pour":
      beep(500, 820, 0.18, "sine", 0.12);
      break;
    case "coin":
      beep(784, 784, 0.09, "triangle", 0.15, 0);
      beep(1046.5, 1318.5, 0.18, "triangle", 0.16, 0.08);
      break;
    case "buy":
      beep(523.25, 523.25, 0.09, "triangle", 0.15, 0);
      beep(659.25, 659.25, 0.09, "triangle", 0.15, 0.08);
      beep(783.99, 1046.5, 0.2, "triangle", 0.16, 0.16);
      break;
    case "error":
      beep(210, 150, 0.14, "sawtooth", 0.09);
      break;
    case "angry":
      beep(290, 170, 0.18, "sawtooth", 0.14, 0);
      beep(220, 110, 0.28, "square", 0.12, 0.17);
      break;
  }
}
