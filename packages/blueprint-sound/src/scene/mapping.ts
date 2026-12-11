// Ticket T05: what one mapping does to one value. Pure functions, no audio.
import type { Curve, Mapping, ReadableName, SignalName } from '../contracts.js';

/** The curves a mapping can use, in the order a menu shows them. */
export const CURVES: readonly Curve[] = ['linear', 'exp', 'log', 'smooth'];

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

/**
 * What a mapping sends to its input for a normalised signal value (0–1),
 * before its extra smoothing: inRange (rescale and clamp), curve, invert,
 * then outRange.
 */
export function mapValue(mapping: Pick<Mapping, 'inRange' | 'outRange' | 'curve' | 'invert'>, n: number): number {
  const [a, b] = mapping.inRange ?? [0, 1];
  let x: number;
  if (!Number.isFinite(n)) x = 0;
  else if (a === b) x = n >= a ? 1 : 0;
  else x = clamp01((n - a) / (b - a));
  x = applyCurve(mapping.curve ?? 'linear', x);
  if (mapping.invert) x = 1 - x;
  const [lo, hi] = mapping.outRange ?? [0, 1];
  return lo + x * (hi - lo);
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
