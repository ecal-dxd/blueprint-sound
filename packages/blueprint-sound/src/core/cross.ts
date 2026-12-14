// Crossings: an Event when a signal passes a level the student chooses
// (CONTEXT.md: Crossing). Works on any Bio, so Bio.onCross, the Scene runner
// and test fakes share one detector.
import type { Bio, CrossDirection, CrossEvent, CrossOptions, ReadableName, Unsubscribe } from '../contracts.js';
import { DERIVED, SIGNALS } from '../contracts.js';
import { sourceOf } from '../scene/mapping.js';

/** The directions a crossing can listen to, in the order a menu shows them. */
export const CROSS_DIRECTIONS: readonly CrossDirection[] = ['up', 'down', 'both'];

/**
 * How far past its level (0–1) a signal goes before it counts as crossing, by
 * default. Smooth signals cross right away; a signal that wobbles around the
 * level by less than this fires once instead of again and again.
 */
export const CROSS_MARGIN = 0.02;

/** Every name a mapping or a crossing can read: the signals and the derived values. */
export const READABLE: readonly string[] = [...SIGNALS, ...DERIVED];

/**
 * Finds the moments a stream of 0–1 values crosses a level. Pure: feed it
 * values with step(), it says when one crossed.
 *
 * It is a Schmitt trigger centred on the level: the signal counts as above
 * once it reaches level + margin, and as below once it falls to
 * level − margin. Up and down crossings therefore always take turns, and
 * nothing fires for the first value (where the signal starts is not a
 * crossing).
 */
export class CrossDetector {
  readonly level: number;
  readonly direction: CrossDirection;
  readonly margin: number;
  private side: 'above' | 'below' | null = null;

  constructor(options: CrossOptions) {
    this.level = options.level;
    this.direction = options.direction ?? 'up';
    this.margin = options.margin ?? CROSS_MARGIN;
  }

  /** True above the level, false below it, null before the first value. */
  get above(): boolean | null {
    return this.side === null ? null : this.side === 'above';
  }

  /** Read the next value. Returns the way it just crossed, when this detector listens to that way, else null. */
  step(n: number): 'up' | 'down' | null {
    if (!Number.isFinite(n)) return null;
    if (this.side === null) {
      this.side = n >= this.level ? 'above' : 'below';
      return null;
    }
    // Kept inside 0–1, so a level at either end can still be reached.
    const top = Math.min(this.level + this.margin, 1);
    const bottom = Math.max(this.level - this.margin, 0);
    let crossed: 'up' | 'down' | null = null;
    if (this.side === 'below' && n >= top) {
      this.side = 'above';
      crossed = 'up';
    } else if (this.side === 'above' && n <= bottom) {
      this.side = 'below';
      crossed = 'down';
    }
    if (crossed && (this.direction === 'both' || this.direction === crossed)) return crossed;
    return null;
  }

  /** Forget where the signal was: the next value starts again without firing. */
  reset(): void {
    this.side = null;
  }
}

/**
 * Check what a student passed to onCross() and fill in the defaults, or throw
 * an Error that says how to fix it.
 */
export function crossOptions(signal: ReadableName, options: number | CrossOptions): Required<CrossOptions> {
  const call = `onCross('${signal}', …)`;
  if (!READABLE.includes(signal)) {
    throw new Error(`blueprint-sound: ${call}: '${signal}' is not a signal. Signals are: ${READABLE.join(', ')}.`);
  }
  const o: CrossOptions = typeof options === 'number' ? { level: options } : (options ?? ({} as CrossOptions));
  const level = o.level;
  if (typeof level !== 'number' || !Number.isFinite(level) || level < 0 || level > 1) {
    const hint =
      typeof level === 'number' && level > 1
        ? ` For ${level} in ${signal}'s own unit, use normalise('${signal}', ${level}).`
        : '';
    throw new Error(
      `blueprint-sound: ${call}: the level must be a number from 0 (the bottom of the signal's range) to 1 (the top). It is ${String(level)}.${hint}`,
    );
  }
  const direction = o.direction ?? 'up';
  if (!CROSS_DIRECTIONS.includes(direction)) {
    throw new Error(`blueprint-sound: ${call}: "direction" must be 'up', 'down' or 'both'. It is ${JSON.stringify(direction)}.`);
  }
  const margin = o.margin ?? CROSS_MARGIN;
  if (typeof margin !== 'number' || !Number.isFinite(margin) || margin < 0 || margin >= 0.5) {
    throw new Error(`blueprint-sound: ${call}: "margin" must be a number from 0 to just under 0.5. It is ${String(margin)}.`);
  }
  return { level, direction, margin };
}

/**
 * Call back each time `signal` crosses a level (Bio.onCross, for any Bio).
 * It reads bio.n(signal) on every frame. While the signal is lost nothing
 * fires, and the signal holds its last value, so a crossing is never made up
 * by a lost signal.
 */
export function watchCross(
  bio: Bio,
  signal: ReadableName,
  options: number | CrossOptions,
  callback: (event: CrossEvent) => void,
): Unsubscribe {
  const o = crossOptions(signal, options);
  const detector = new CrossDetector(o);
  const source = sourceOf(signal);
  const read = (): number | null => (bio.lost(source) === null ? bio.n(signal) : null);
  // Start from where the signal is now, so the first frame can already cross.
  if (bio.frame) {
    const n = read();
    if (n !== null) detector.step(n);
  }
  return bio.onFrame(() => {
    const n = read();
    if (n === null) return;
    const direction = detector.step(n);
    if (direction) callback({ time: bio.clock(), signal, level: o.level, direction, value: n });
  });
}
