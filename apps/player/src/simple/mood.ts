// Pure helpers for the Simple view: the mood the background shows, and the
// one sentence that says what is wrong (CONTEXT.md: Signal lost).
import type { BioStatus, PresetKey, StateId } from 'blueprint-sound';

/** Weights of the four moods, in Preset order: baseline, meditation, stress, drowsiness. They add up to 1. */
export type Mood = [number, number, number, number];

export const MOOD_LABELS: Record<PresetKey, string> = {
  baseline: 'Baseline',
  meditation: 'Meditation',
  stress: 'Stress',
  drowsiness: 'Drowsiness',
};

/** The mood a SimData state stands for. States beyond the four Presets sit between two of them. */
export function moodOfState(id: StateId | null): Mood {
  switch (id) {
    case 1:
      return [0, 1, 0, 0];
    case 2:
      return [0, 0, 1, 0];
    case 3:
      return [0, 0, 0, 1];
    case 4: // coherence: calm and steady
      return [0.5, 0.5, 0, 0];
    case 5: // active focus: awake and busy
      return [0.5, 0, 0.5, 0];
    default:
      return [1, 0, 0, 0];
  }
}

/**
 * Move `current` toward `target` with a time constant in seconds, so the
 * background glides between moods the way SimData glides between Presets.
 */
export function glide(current: number, target: number, dt: number, seconds: number): number {
  if (!Number.isFinite(current)) return target;
  if (seconds <= 0) return target;
  const k = 1 - Math.exp(-Math.max(0, dt) / seconds);
  return current + (target - current) * k;
}

export function glideMood(current: Mood, target: Mood, dt: number, seconds: number): Mood {
  return current.map((v, i) => glide(v, target[i]!, dt, seconds)) as Mood;
}

export type StatusAction = 'demo' | 'play' | 'reattach' | null;

export interface SimpleStatus {
  pill: 'live' | 'demo' | 'connecting' | 'offline';
  pillText: string;
  /** One plain sentence, or null when all is well. */
  message: string | null;
  /** The one button that fixes it, if there is one. */
  action: StatusAction;
  actionLabel: string;
  /** Sounds fade out (Signal lost), and the background goes still. */
  lost: boolean;
}

export function simpleStatus(status: BioStatus): SimpleStatus {
  const demo = status.source === 'demo';
  const sim = demo ? 'The demo body' : 'SimData';
  if (status.connection === 'connecting') {
    return { pill: 'connecting', pillText: 'Connecting', message: null, action: null, actionLabel: '', lost: false };
  }
  if (status.connection === 'disconnected') {
    return demo
      ? { pill: 'offline', pillText: 'Demo stopped', message: 'The demo body stopped. Reload the page.', action: null, actionLabel: '', lost: true }
      : {
          pill: 'offline',
          pillText: 'No SimData',
          message: "Can't reach SimData. Open SimData on this laptop, or use the demo body.",
          action: 'demo',
          actionLabel: 'Use the demo body',
          lost: true,
        };
  }
  const pill = demo ? 'demo' : 'live';
  const pillText = demo ? 'Demo body' : 'Live';
  if (status.paused) {
    return { pill, pillText, message: `${sim} is paused, so the sound fades out.`, action: 'play', actionLabel: 'Play', lost: true };
  }
  if (status.detached) {
    return {
      pill,
      pillText,
      message: 'A sensor is detached: the brain and skin signals are lost, so their sounds fade out.',
      action: 'reattach',
      actionLabel: 'Reattach sensor',
      lost: true,
    };
  }
  if (Object.keys(status.lost).length) {
    return { pill, pillText, message: 'Some signals are lost, so their sounds fade out.', action: null, actionLabel: '', lost: true };
  }
  return { pill, pillText, message: null, action: null, actionLabel: '', lost: false };
}
