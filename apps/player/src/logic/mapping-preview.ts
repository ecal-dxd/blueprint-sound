// What a mapping sends to its input for a given signal value, for the live
// meter next to each mapping. It follows the steps in docs/tickets/T05:
// in-range (rescale and clamp) → curve → invert → out-range. The scene
// engine's own smoothing is left out: this is a preview, not the sound.
import type { Curve, Mapping } from 'blueprint-sound';

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export function applyCurve(x: number, curve: Curve = 'linear'): number {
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

/** Signal value (0–1, normalised) → input value. NaN stays NaN. */
export function mapValue(n: number, mapping: Mapping): number {
  if (!Number.isFinite(n)) return Number.NaN;
  const [lo, hi] = mapping.inRange ?? [0, 1];
  let x = hi > lo ? clamp01((n - lo) / (hi - lo)) : n >= hi ? 1 : 0;
  x = applyCurve(x, mapping.curve);
  if (mapping.invert) x = 1 - x;
  const [a, b] = mapping.outRange ?? [0, 1];
  return a + (b - a) * x;
}
