// "Part of the signal" as a window. In a Layers Scene a signal mapping is
// saved with "outside": "off": inside its part the layer plays and follows the
// signal; past either end it fades out, instead of holding the loudness of
// the nearest end (what inRange alone does).
//
// The package's runner does not know "outside" yet (contract change request
// in PR 24), so the player applies it itself: the instrument the runner drives
// is wrapped, and each value a windowed mapping sends is scaled by
// outsideGain(). The field is kept in saved Scenes (parseScene keeps unknown
// mapping fields), so Scenes already carry it when the package learns it.
import type { Bio, Instrument, Mapping } from 'blueprint-sound';
import { mapValue } from '../logic/mapping-preview.js';
import type { Item } from './items.js';

/**
 * How far past an end of its part (on the 0–1 signal) a windowed mapping takes
 * to fade out. A short fade rather than a cut, so a signal moving around an
 * end never clicks.
 */
export const OUTSIDE_FADE = 0.04;

/** The Scene field a windowed mapping carries. */
export const OUTSIDE_OFF = { outside: 'off' } as unknown as Partial<Mapping>;

export function isWindowed(mapping: unknown): boolean {
  return (mapping as { outside?: unknown } | null)?.outside === 'off';
}

/** 1 inside the mapping's part, fading to 0 just past either end. Always 1 for a mapping that is not windowed. */
export function outsideGain(mapping: Mapping, n: number): number {
  if (!isWindowed(mapping) || !Number.isFinite(n)) return 1;
  const [a, b] = mapping.inRange ?? [0, 1];
  const past = n < a ? a - n : n > b ? n - b : 0;
  return past > 0 ? Math.max(0, 1 - past / OUTSIDE_FADE) : 1;
}

/** What the mapping sends for a signal value, window included: for the level behind each name and the visualizer. */
export function sentValue(n: number, mapping: Mapping): number {
  const value = mapValue(n, mapping);
  if (!Number.isFinite(value)) return value;
  const lo = (mapping.outRange ?? [0, 1])[0];
  return lo + (value - lo) * outsideGain(mapping, n);
}

/**
 * The instrument as the runner sees it: each value a windowed mapping sets is
 * scaled toward the low end of its out range when the signal leaves its part.
 * Everything else goes straight through (the wrapper inherits the rest).
 */
export function withWindows<T extends Instrument>(instrument: T, bio: Bio, items: () => readonly Item[]): T {
  const wrapped = Object.create(instrument) as T;
  wrapped.set = (input, value, time) => {
    const mapping = drivingMapping(items(), input);
    if (!mapping || !isWindowed(mapping)) return instrument.set(input, value, time);
    const lo = (mapping.outRange ?? [0, 1])[0];
    return instrument.set(input, lo + (value - lo) * outsideGain(mapping, bio.n(mapping.from)), time);
  };
  return wrapped;
}

/** The signal mapping that drives an input: like the runner, the last one playing wins. */
function drivingMapping(items: readonly Item[], input: string): Mapping | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === 'signal' && item.on && item.mapping.to === input) return item.mapping as Mapping;
  }
  return null;
}
