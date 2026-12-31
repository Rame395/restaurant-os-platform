export type KitchenSoundKind =
  | 'new_order'
  | 'updated_order'
  | 'start_prep'
  | 'line_tick'
  | 'mark_ready'
  | 'complete'
  | 'undo_void'
  | 'service_call'
  | 'pending_approval'
  | 'print_job'
  | 'hall_ready';

export type AlertVolume = 'loud' | 'normal' | 'off';

export interface PlaySoundOptions {
  /** Play even when global volume is set to 'off' (used for manual test bells & display toggle). */
  force?: boolean;
  /** Override the stored global volume multiplier for this sound. */
  volumeOverride?: 'loud' | 'normal';
}

const ALERT_VOLUME_STORAGE_KEY = 'sbk_alert_volume_v1';
const LEGACY_KDS_SOUND_KEY = 'sbk_kds_sound';
const DEBOUNCE_WINDOW_MS = 350;

let sharedAudioCtx: AudioContext | null = null;
let masterGainNode: GainNode | null = null;
let compressorNode: DynamicsCompressorNode | null = null;
let unlockRefCount = 0;
let unlockBound = false;
let boundUnlockHandler: (() => void) | null = null;
const lastPlayedAt = new Map<KitchenSoundKind, number>();

export function getAlertVolume(): AlertVolume {
  if (typeof window === 'undefined') return 'loud';
  const stored = window.localStorage.getItem(ALERT_VOLUME_STORAGE_KEY);
  if (stored === 'loud' || stored === 'normal' || stored === 'off') {
    return stored;
  }
  if (window.localStorage.getItem(LEGACY_KDS_SOUND_KEY) === 'false') {
    return 'off';
  }
  return 'loud';
}

export function setAlertVolume(volume: AlertVolume): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(ALERT_VOLUME_STORAGE_KEY, volume);
  window.localStorage.setItem(LEGACY_KDS_SOUND_KEY, volume === 'off' ? 'false' : 'true');
}

export function cycleAlertVolume(): AlertVolume {
  const cur = getAlertVolume();
  const next: AlertVolume = cur === 'loud' ? 'normal' : cur === 'normal' ? 'off' : 'loud';
  setAlertVolume(next);
  return next;
}

export function formatAlertVolumeLabel(volume: AlertVolume): string {
  if (volume === 'loud') return 'Sound: Loud';
  if (volume === 'normal') return 'Sound: Normal';
  return 'Sound: Off';
}

function getAudioBus(): { ctx: AudioContext; destination: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  const AudioCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;

  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtor();
    masterGainNode = sharedAudioCtx.createGain();
    compressorNode = sharedAudioCtx.createDynamicsCompressor();
    compressorNode.threshold.setValueAtTime(-14, sharedAudioCtx.currentTime);
    compressorNode.knee.setValueAtTime(12, sharedAudioCtx.currentTime);
    compressorNode.ratio.setValueAtTime(6, sharedAudioCtx.currentTime);
    compressorNode.attack.setValueAtTime(0.003, sharedAudioCtx.currentTime);
    compressorNode.release.setValueAtTime(0.15, sharedAudioCtx.currentTime);

    masterGainNode.connect(compressorNode);
    compressorNode.connect(sharedAudioCtx.destination);
  }

  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {
      // Ignore autoplay resume errors until user gesture
    });
  }

  if (!masterGainNode) return null;
  return { ctx: sharedAudioCtx, destination: masterGainNode };
}

/**
 * Unlocks Web Audio on the first user pointer, touch, or keyboard interaction so
 * incoming kitchen/desk chimes play reliably across busy service screens.
 */
export function initKitchenAudioUnlock(): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  unlockRefCount += 1;

  if (!unlockBound) {
    unlockBound = true;
    const unlock = () => {
      const bus = getAudioBus();
      if (bus && bus.ctx.state === 'suspended') {
        void bus.ctx.resume().catch(() => {
          // Safe fallback if browser blocks outside active event
        });
      }
      if (bus && bus.ctx.state === 'running') {
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
        window.removeEventListener('touchstart', unlock);
        unlockBound = false;
        boundUnlockHandler = null;
      }
    };
    boundUnlockHandler = unlock;
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    window.addEventListener('touchstart', unlock, { passive: true });
  }

  return () => {
    unlockRefCount = Math.max(0, unlockRefCount - 1);
    if (unlockRefCount === 0 && unlockBound && boundUnlockHandler) {
      window.removeEventListener('pointerdown', boundUnlockHandler);
      window.removeEventListener('keydown', boundUnlockHandler);
      window.removeEventListener('touchstart', boundUnlockHandler);
      unlockBound = false;
      boundUnlockHandler = null;
    }
  };
}

function scheduleTone(
  ctx: AudioContext,
  destination: AudioNode,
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
  gain.gain.linearRampToValueAtTime(peakGain, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0005, start + durationSec);
  osc.connect(gain);
  gain.connect(destination);
  osc.start(start);
  osc.stop(start + durationSec + 0.03);
}

/**
 * Struck brass hospitality bell synthesis: layered fundamental, bright octave,
 * shimmer overtone, and a short striker transient with multi-second decay.
 */
function scheduleBellStrike(
  ctx: AudioContext,
  destination: AudioNode,
  freq: number,
  startOffsetSec: number,
  ringSec: number,
  peakGain: number,
): void {
  scheduleTone(ctx, destination, freq, startOffsetSec, ringSec, peakGain, 'sine');
  scheduleTone(
    ctx,
    destination,
    freq * 2,
    startOffsetSec,
    Math.max(0.18, ringSec * 0.65),
    peakGain * 0.45,
    'sine',
  );
  scheduleTone(
    ctx,
    destination,
    freq * 2.76,
    startOffsetSec,
    Math.max(0.12, ringSec * 0.42),
    peakGain * 0.22,
    'sine',
  );
  scheduleTone(
    ctx,
    destination,
    freq * 3,
    startOffsetSec,
    0.045,
    peakGain * 0.3,
    'triangle',
  );
}

/**
 * Warm hospitality chime for lounge, guest collection display, and counter till alerts.
 */
function scheduleWarmChime(
  ctx: AudioContext,
  destination: AudioNode,
  freq: number,
  startOffsetSec: number,
  ringSec: number,
  peakGain: number,
): void {
  scheduleTone(ctx, destination, freq, startOffsetSec, ringSec, peakGain, 'sine');
  scheduleTone(
    ctx,
    destination,
    freq * 2,
    startOffsetSec,
    Math.max(0.15, ringSec * 0.55),
    peakGain * 0.32,
    'sine',
  );
  scheduleTone(
    ctx,
    destination,
    freq * 3,
    startOffsetSec,
    0.035,
    peakGain * 0.14,
    'triangle',
  );
}

/**
 * Plays a distinct, multi-second hospitality alert or tactile UI confirmation chime.
 */
export function playKitchenSound(kind: KitchenSoundKind, opts?: PlaySoundOptions): void {
  try {
    const storedVol = getAlertVolume();
    const effectiveVol = opts?.volumeOverride ?? storedVol;
    if (effectiveVol === 'off' && !opts?.force) {
      return;
    }

    const nowMs = Date.now();
    const prevMs = lastPlayedAt.get(kind) ?? 0;
    if (!opts?.force && nowMs - prevMs < DEBOUNCE_WINDOW_MS) {
      return;
    }
    lastPlayedAt.set(kind, nowMs);

    const bus = getAudioBus();
    if (!bus) return;

    const gainScale = effectiveVol === 'normal' ? 0.52 : 1.0;
    if (masterGainNode) {
      masterGainNode.gain.setValueAtTime(gainScale, bus.ctx.currentTime);
    }

    const { ctx, destination } = bus;

    switch (kind) {
      case 'new_order':
        // Double-ring kitchen pass bell (~1.95s total ring)
        scheduleBellStrike(ctx, destination, 880, 0, 0.65, 0.48);
        scheduleBellStrike(ctx, destination, 1174.66, 0.18, 0.75, 0.52);
        scheduleBellStrike(ctx, destination, 1046.5, 0.62, 0.7, 0.5);
        scheduleBellStrike(ctx, destination, 1318.51, 0.82, 1.1, 0.58);
        break;

      case 'updated_order':
        // Urgent 2-phrase attention bell for edited tickets (~1.80s)
        scheduleBellStrike(ctx, destination, 987.77, 0, 0.45, 0.52);
        scheduleBellStrike(ctx, destination, 1318.51, 0.16, 0.55, 0.56);
        scheduleBellStrike(ctx, destination, 987.77, 0.65, 0.45, 0.54);
        scheduleBellStrike(ctx, destination, 1318.51, 0.81, 0.95, 0.6);
        break;

      case 'service_call':
        // Front-of-house double-struck brass service bell (~1.85s)
        scheduleBellStrike(ctx, destination, 783.99, 0, 0.85, 0.46);
        scheduleBellStrike(ctx, destination, 1046.5, 0.12, 0.9, 0.5);
        scheduleBellStrike(ctx, destination, 783.99, 0.62, 0.85, 0.46);
        scheduleBellStrike(ctx, destination, 1046.5, 0.74, 1.1, 0.55);
        break;

      case 'pending_approval':
        // Distinct 3-note rising till doorbell + confirming chime (~1.95s)
        scheduleWarmChime(ctx, destination, 659.25, 0, 0.55, 0.45);
        scheduleWarmChime(ctx, destination, 830.61, 0.2, 0.55, 0.48);
        scheduleWarmChime(ctx, destination, 987.77, 0.4, 0.75, 0.52);
        scheduleBellStrike(ctx, destination, 1318.51, 0.88, 1.05, 0.54);
        scheduleWarmChime(ctx, destination, 987.77, 0.88, 0.95, 0.36);
        break;

      case 'print_job':
        // Crisp double thermal receipt desk bell (~1.40s)
        scheduleBellStrike(ctx, destination, 880, 0, 0.55, 0.48);
        scheduleBellStrike(ctx, destination, 1318.51, 0.22, 1.15, 0.54);
        break;

      case 'hall_ready':
        // Warm 4-note customer collection lounge chime (~1.75s)
        scheduleWarmChime(ctx, destination, 523.25, 0, 0.65, 0.42);
        scheduleWarmChime(ctx, destination, 659.25, 0.22, 0.65, 0.45);
        scheduleWarmChime(ctx, destination, 783.99, 0.44, 0.75, 0.48);
        scheduleWarmChime(ctx, destination, 1046.5, 0.68, 1.05, 0.52);
        break;

      case 'mark_ready':
        // Classic resonant pass bell chord (~1.20s)
        scheduleBellStrike(ctx, destination, 1046.5, 0, 1.15, 0.52);
        scheduleWarmChime(ctx, destination, 1567.98, 0, 0.95, 0.32);
        break;

      case 'start_prep':
        // Crisp rising confirmation tone (~0.32s)
        scheduleTone(ctx, destination, 523.25, 0, 0.16, 0.24, 'triangle');
        scheduleTone(ctx, destination, 659.25, 0.1, 0.22, 0.28, 'triangle');
        break;

      case 'complete':
        // Smooth 3-note bump cadence (~0.48s)
        scheduleTone(ctx, destination, 587.33, 0, 0.14, 0.22, 'triangle');
        scheduleTone(ctx, destination, 739.99, 0.1, 0.16, 0.25, 'triangle');
        scheduleTone(ctx, destination, 880, 0.2, 0.28, 0.28, 'triangle');
        break;

      case 'line_tick':
        // Tactile dish-check confirmation click (~0.16s)
        scheduleTone(ctx, destination, 739.99, 0, 0.08, 0.16, 'sine');
        scheduleTone(ctx, destination, 880, 0.05, 0.1, 0.18, 'sine');
        break;

      case 'undo_void':
        // Soft descending recall/void cadence (~0.42s)
        scheduleTone(ctx, destination, 440, 0, 0.18, 0.24, 'triangle');
        scheduleTone(ctx, destination, 329.63, 0.14, 0.26, 0.26, 'triangle');
        break;
    }
  } catch {
    // Fail safely when AudioContext is unavailable or restricted
  }
}
