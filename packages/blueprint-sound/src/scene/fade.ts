// Fades on a gain, safe to interrupt: pause(), resume(), crossfades and the Mix use them.

/** The shortest fade, in seconds: shorter would click. */
export const MIN_FADE = 0.01;

/** Seconds as given by a student: a number ≥ 0, else the default. */
export function fadeSeconds(seconds: number | undefined, fallback: number): number {
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? seconds : fallback;
}

/**
 * Glide an AudioParam to `value`, starting `at` (an audio time), so that it is
 * about 95 % of the way there after `seconds`.
 *
 * It uses setTargetAtTime, which always starts from wherever the value is right
 * now: a new fade can interrupt one still running without a jump or a click.
 * `speed` makes the curve steeper (> 1) or gentler (< 1) for the same length.
 */
export function fadeParam(param: AudioParam, value: number, at: number, seconds: number, speed = 1): void {
  param.cancelScheduledValues(at);
  param.setTargetAtTime(value, at, Math.max(seconds, MIN_FADE) / (3 * speed));
}
