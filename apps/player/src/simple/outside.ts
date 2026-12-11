// What a mapping sends now, for the level behind each name and the
// visualizer: the same steps as the engine. Contrast comes first, then the
// part of the signal (a window for a layer: outside it, the layer is silent),
// the curve, Flip and the out range.
//
// The engine does this in the package's runner, with the same functions
// (contrastValue, glide, outsideGain). Here it is only drawn, so a signal
// that is lost stays NaN (nothing drawn) instead of the low end.
import { CONTRAST_AVERAGE, contrastValue, glide, outsideGain, type Mapping } from 'blueprint-sound';
import { mapValue } from '../logic/mapping-preview.js';

/** In a Layers Scene a signal mapping's part is a window: outside it, the layer fades out. */
export const OUTSIDE_OFF: Partial<Mapping> = { outside: 'off' };

/** What a mapping sends for a signal value that is already through contrast. NaN stays NaN. */
export function sentValue(n: number, mapping: Mapping): number {
  const value = mapValue(n, mapping);
  if (!Number.isFinite(value)) return value;
  const lo = (mapping.outRange ?? [0, 1])[0];
  return lo + (value - lo) * outsideGain(mapping, n);
}

/**
 * Previews of what each mapping sends, with contrast: keeps a running average
 * per mapping (by key), as the runner does. Call `value` at a steady rate.
 */
export class SentPreview {
  private readonly averages = new Map<string, { avg: number; at: number }>();

  value(key: string, n: number, mapping: Mapping, now = performance.now()): number {
    const contrast = mapping.contrast ?? 0;
    if (!(contrast > 0) || !Number.isFinite(n)) return sentValue(n, mapping);
    const state = this.averages.get(key);
    const avg = state ? glide(state.avg, n, CONTRAST_AVERAGE, (now - state.at) / 1000) : n;
    this.averages.set(key, { avg, at: now });
    return sentValue(contrastValue(n, avg, contrast), mapping);
  }
}
