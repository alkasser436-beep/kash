let audioCtx: AudioContext | null = null;

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(
  frequency: number,
  durationMs: number,
  startOffsetMs: number = 0,
  volume: number = 0.08,
  type: OscillatorType = 'sine'
) {
  try {
    const ctx = getCtx();
    if (!ctx) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, ctx.currentTime + startOffsetMs / 1000);

    const start = ctx.currentTime + startOffsetMs / 1000;
    const end = start + durationMs / 1000;

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(end + 0.02);
  } catch {
    // Ignore audio errors on restricted environments
  }
}

export function playScanSuccess(enabled: boolean) {
  if (!enabled) return;
  playTone(1180, 75, 0, 0.07, 'sine');
}

export function playScanError(enabled: boolean) {
  if (!enabled) return;
  playTone(290, 120, 0, 0.1, 'sawtooth');
  playTone(220, 160, 140, 0.1, 'sawtooth');
}

export function playSaleComplete(enabled: boolean) {
  if (!enabled) return;
  playTone(784, 80, 0, 0.07, 'triangle');
  playTone(1046.5, 130, 85, 0.08, 'triangle');
}

export function playMobileArrival(enabled: boolean) {
  if (!enabled) return;
  playTone(660, 85, 0, 0.07, 'sine');
  playTone(990, 120, 90, 0.08, 'sine');
}
