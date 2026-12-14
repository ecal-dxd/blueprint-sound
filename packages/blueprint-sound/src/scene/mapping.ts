// Ticket T05: what one mapping does to one value. Pure functions, no audio.
import type { CrossOptions, Curve, EventMapping, Mapping, Outside, ReadableName, SignalName } from '../contracts.js';
import { EVENTS } from '../contracts.js';

/** The curves a mapping can use, in the order a menu shows them. */
export const CURVES: readonly Curve[] = ['linear', 'exp', 'log', 'smooth'];

/** What a mapping can do outside its part of the signal. */
export const OUTSIDES: readonly Outside[] = ['hold', 'off'];

/**
 * How far past an end of its part (on the 0–1 signal) a mapping with
 * `outside: 'off'` takes to fade out: a short fade, not a cut, so a signal
 * moving around an end never clicks.
 */
export const OUTSIDE_FADE = 0.04;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/** Shape a 0–1 value: exp = x², log = √x, smooth = smoothstep. */
export function applyCurve(curve: Curve, x: number): number {
  switch (curve) {
    case 'exp':
      return x * x;
    case 'log':
      return Math.sqrt(x);
    case 'smooth':
      return x * x * (3 - 2 * x);
    default:
      return x;
  }
}

/** Seconds: the running average a mapping's Contrast compares the signal with. */
export const CONTRAST_AVERAGE = 10;

/** How many times bigger Contrast makes a change: 10^contrast, so ×1 (off) to ×10. */
export function contrastGain(contrast: number | undefined): number {
  if (!(typeof contrast === 'number' && contrast > 0)) return 1;
  return 10 ** Math.min(contrast, 1);
}

/**
 * The signal with Contrast: its distance from its running average `avg`,
 * multiplied by contrastGain(), kept within 0–1. Off (contrast 0), it is `n`.
 */
export function contrastValue(n: number, avg: number, contrast: number | undefined): number {
  const gain = contrastGain(contrast);
  if (gain === 1 || !Number.isFinite(n) || !Number.isFinite(avg)) return n;
  return clamp01(avg + (n - avg) * gain);
}

/**
 * 1 inside the mapping's part of the signal, fading to 0 just past either end.
 * Always 1 unless the mapping has `outside: 'off'`.
 */
export function outsideGain(mapping: Pick<Mapping, 'inRange' | 'outside'>, n: number): number {
  if (mapping.outside !== 'off' || !Number.isFinite(n)) return 1;
  const [a, b] = mapping.inRange ?? [0, 1];
  const past = n < a ? a - n : n > b ? n - b : 0;
  return past > 0 ? Math.max(0, 1 - past / OUTSIDE_FADE) : 1;
}

/**
 * What a mapping sends to its input for a normalised signal value (0–1),
 * before its extra smoothing: inRange (rescale and clamp), curve, invert,
 * then outRange. With `outside: 'off'`, past either end of inRange the value
 * fades to outRange[0].
 */
export function mapValue(mapping: Pick<Mapping, 'inRange' | 'outRange' | 'curve' | 'invert' | 'outside'>, n: number): number {
  const [a, b] = mapping.inRange ?? [0, 1];
  let x: number;
  if (!Number.isFinite(n)) x = 0;
  else if (a === b) x = n >= a ? 1 : 0;
  else x = clamp01((n - a) / (b - a));
  x = applyCurve(mapping.curve ?? 'linear', x);
  if (mapping.invert) x = 1 - x;
  const [lo, hi] = mapping.outRange ?? [0, 1];
  return lo + x * (hi - lo) * outsideGain(mapping, n);
}

/**
 * One frame of a mapping, before its extra smoothing: move the signal's
 * running average (for Contrast) toward `n` over `dt` seconds, then shape `n`
 * with mapValue(). Pass the average this returned on the previous frame
 * (undefined on the first one). The Scene runner and the Tone.js add-on share it.
 */
export function mapFrame(
  mapping: Pick<Mapping, 'inRange' | 'outRange' | 'curve' | 'invert' | 'outside' | 'contrast'>,
  n: number,
  average: number | undefined,
  dt: number,
): { average: number; value: number } {
  const avg = average === undefined || !Number.isFinite(average) ? n : glide(average, n, CONTRAST_AVERAGE, dt);
  return { average: avg, value: mapValue(mapping, contrastValue(n, avg, mapping.contrast)) };
}

/** The SimData signal a readable name depends on: derived values follow their source. */
export function sourceOf(name: ReadableName): SignalName {
  switch (name) {
    case 'heart.phase':
      return 'bpm';
    case 'breath.phase':
    case 'breath.rate':
      return 'breath';
    default:
      return name;
  }
}

/**
 * One step of a one-pole low-pass: move `current` toward `target` with time
 * constant `tau` seconds over `dt` seconds. `tau` 0 jumps straight to target.
 */
export function glide(current: number, target: number, tau: number, dt: number): number {
  if (!(tau > 0) || !Number.isFinite(current)) return target;
  if (!(dt > 0)) return current;
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}

/**
 * The crossing an event mapping listens to, or null when it listens to an
 * event. A mapping whose `from` is a signal fires each time that signal
 * crosses its `level` (CONTEXT.md: Crossing).
 */
export function crossOf(mapping: Pick<EventMapping, 'from' | 'level' | 'direction' | 'margin'>): (CrossOptions & { signal: ReadableName }) | null {
  if ((EVENTS as readonly string[]).includes(mapping.from)) return null;
  const cross: CrossOptions & { signal: ReadableName } = { signal: mapping.from as ReadableName, level: mapping.level ?? 0.5 };
  if (mapping.direction !== undefined) cross.direction = mapping.direction;
  if (mapping.margin !== undefined) cross.margin = mapping.margin;
  return cross;
}
