export type KitchenSoundKind =
  | 'new_order'
  | 'updated_order'
  | 'start_prep'
  | 'line_tick'
  | 'mark_ready'
  | 'complete'
  | 'undo_void'
  | 'service_call';

let sharedAudioCtx: AudioContext | null = null;
let unlockBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtor();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {
      // Ignore autoplay resume errors until user gesture
    });
  }
  return sharedAudioCtx;
}

/**
 * Unlocks Web Audio on the first user pointer or keyboard interaction so
 * incoming kitchen SSE chimes play reliably without manual toggling.
 */
export function initKitchenAudioUnlock(): () => void {
  if (typeof window === 'undefined' || unlockBound) {
    return () => {};
  }
  unlockBound = true;

  const unlock = () => {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Safe fallback if browser blocks outside active event
      });
    }
    if (ctx && ctx.state === 'running') {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      unlockBound = false;
    }
  };

  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock, { passive: true });

  return () => {
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
    unlockBound = false;
  };
}

function scheduleTone(
  ctx: AudioContext,
  freq: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  wave: OscillatorType = 'sine',
): void {
  const start = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(freq, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0008, start + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + durationSec + 0.02);
}

/**
 * Plays a distinct hospitality chime for every KDS workflow event.
 */
export function playKitchenSound(kind: KitchenSoundKind): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    switch (kind) {
      case 'new_order':
        // Double-chime ticket printer bell
        scheduleTone(ctx, 880, 0, 0.14, 0.11, 'triangle');
        scheduleTone(ctx, 1174.66, 0.11, 0.18, 0.12, 'triangle');
        scheduleTone(ctx, 1046.5, 0.28, 0.14, 0.11, 'triangle');
        scheduleTone(ctx, 1318.51, 0.39, 0.26, 0.13, 'triangle');
        break;
      case 'updated_order':
        // Urgent 3-note attention pulse for edited active tickets
        scheduleTone(ctx, 987.77, 0, 0.11, 0.12, 'square');
        scheduleTone(ctx, 1318.51, 0.12, 0.11, 0.12, 'square');
        scheduleTone(ctx, 987.77, 0.24, 0.2, 0.12, 'square');
        break;
      case 'start_prep':
        // Crisp rising confirmation tone
        scheduleTone(ctx, 523.25, 0, 0.1, 0.09, 'sine');
        scheduleTone(ctx, 659.25, 0.09, 0.16, 0.1, 'sine');
        break;
      case 'line_tick':
        // Short tactile dish-check click
        scheduleTone(ctx, 739.99, 0, 0.045, 0.08, 'sine');
        scheduleTone(ctx, 880, 0.04, 0.055, 0.09, 'sine');
        break;
      case 'mark_ready':
        // Classic kitchen pass service bell harmonic chord
        scheduleTone(ctx, 1046.5, 0, 0.45, 0.12, 'sine');
        scheduleTone(ctx, 1567.98, 0, 0.38, 0.08, 'sine');
        scheduleTone(ctx, 2093.0, 0, 0.3, 0.05, 'sine');
        break;
      case 'complete':
        // Smooth 3-note completion cadence
        scheduleTone(ctx, 587.33, 0, 0.09, 0.08, 'sine');
        scheduleTone(ctx, 739.99, 0.08, 0.09, 0.09, 'sine');
        scheduleTone(ctx, 880, 0.16, 0.2, 0.1, 'sine');
        break;
      case 'undo_void':
        // Soft descending double-tone
        scheduleTone(ctx, 440, 0, 0.11, 0.09, 'triangle');
        scheduleTone(ctx, 329.63, 0.11, 0.18, 0.09, 'triangle');
        break;
      case 'service_call':
        // Gentle 2-tone hospitality service bell for table calls
        scheduleTone(ctx, 783.99, 0, 0.16, 0.11, 'sine');
        scheduleTone(ctx, 1046.5, 0.14, 0.28, 0.12, 'sine');
        break;
    }
  } catch {
    // Fail safely when AudioContext is unavailable or restricted
  }
}
