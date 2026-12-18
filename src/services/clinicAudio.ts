// Synthesized clinical Web Audio API chimes (zero external sound asset dependencies)

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
}

export function unlockClinicAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Ignore autoplay restriction errors
  }
}

export type ClinicChimeKind = 'call' | 'urgent' | 'checkin' | 'billing' | 'ack';

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain = 0.16,
  type: OscillatorType = 'sine',
) {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.02);
}

function playBellNote(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
) {
  // Bell-like tone: strong fundamental + quiet octave harmonic for a clear "ting tong" ring.
  playTone(ctx, freq, startOffsetSec, durationSec, peakGain, 'triangle');
  playTone(ctx, freq * 2, startOffsetSec, durationSec * 0.6, peakGain * 0.28, 'sine');
  playTone(ctx, freq * 3, startOffsetSec, durationSec * 0.35, peakGain * 0.12, 'sine');
}

export function playClinicChime(kind: ClinicChimeKind, muted = false): void {
  if (muted) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    if (kind === 'call') {
      // Pleasant hospital intercom 2-tone bell (E5 -> A5)
      playTone(ctx, 659.25, 0, 0.22, 0.18, 'triangle');
      playTone(ctx, 880.0, 0.18, 0.34, 0.2, 'triangle');
    } else if (kind === 'urgent') {
      // Loud "ting tong" two-tone bell for next-patient / priority alerts.
      playBellNote(ctx, 1318.51, 0, 0.7, 0.62);
      playBellNote(ctx, 987.77, 0.34, 0.95, 0.62);
      playBellNote(ctx, 1318.51, 1.15, 0.7, 0.55);
      playBellNote(ctx, 987.77, 1.49, 0.95, 0.55);
    } else if (kind === 'checkin') {
      // Soft ascending patient arrival chime (C5 -> G5)
      playTone(ctx, 523.25, 0, 0.16, 0.14, 'sine');
      playTone(ctx, 783.99, 0.14, 0.24, 0.15, 'sine');
    } else if (kind === 'billing') {
      // Gentle checkout bell (G5 -> B5)
      playTone(ctx, 783.99, 0, 0.14, 0.14, 'sine');
      playTone(ctx, 987.77, 0.12, 0.24, 0.15, 'sine');
    } else if (kind === 'ack') {
      // Quick subtle acknowledgment ping
      playTone(ctx, 740.0, 0, 0.12, 0.1, 'sine');
    }
  } catch {
    // Audio playback unavailable
  }
}
