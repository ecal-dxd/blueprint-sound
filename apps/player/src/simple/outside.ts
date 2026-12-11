// What a mapping sends now, for the level behind each name and the
// visualizer: the same steps as the engine. Contrast comes first, then the
// part of the signal (a window for a layer: outside it, the layer is silent),
// the curve, Flip and the out range.
//
// The engine does this in the package's runner. Here it is only drawn, so a
// signal that is lost stays NaN (nothing drawn) instead of the low end.
import { outsideGain, type Mapping } from 'blueprint-sound';
import { mapValue } from '../logic/mapping-preview.js';

/** In a Layers Scene a signal mapping's part is a window: outside it, the layer fades out. */
export const OUTSIDE_OFF: Partial<Mapping> = { outside: 'off' };

// Contrast: the package's runner applies it (core PR 28: CONTRAST_AVERAGE,
// contrastValue, glide). Until that is on main, the preview keeps these copies.

/** Seconds: the running average contrast measures changes from. */
export const CONTRAST_AVERAGE = 10;

/** 0 → ×1, 0.5 → about ×3, 1 → ×10. */
export function contrastGain(contrast: number): number {
  return 10 ** Math.min(1, Math.max(0, contrast));
}

/** The signal with its distance from the running average made bigger, kept within 0–1. */
export function contrastValue(n: number, average: number, contrast: number): number {
  if (!Number.isFinite(n) || !(contrast > 0) || !Number.isFinite(average)) return n;
  const v = average + (n - average) * contrastGain(contrast);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function contrastOf(mapping: Mapping): number {
  const v = (mapping as { contrast?: unknown }).contrast;
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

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
    const contrast = contrastOf(mapping);
    if (!(contrast > 0) || !Number.isFinite(n)) return sentValue(n, mapping);
    const state = this.averages.get(key);
    let avg = n;
    if (state) {
      const dt = Math.max(0, (now - state.at) / 1000);
      avg = state.avg + (n - state.avg) * (1 - Math.exp(-dt / CONTRAST_AVERAGE));
    }
    this.averages.set(key, { avg, at: now });
    return sentValue(contrastValue(n, avg, contrast), mapping);
  }
}
