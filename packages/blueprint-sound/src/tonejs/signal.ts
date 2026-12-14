// Optional Tone.js add-on: a signal drives a Tone.js parameter (mapSignal).
import type { Bio, ReadableName, Unsubscribe } from '../contracts.js';
import { DERIVED, SIGNALS } from '../contracts.js';
import { CONTRAST_AVERAGE, contrastValue, glide, mapValue, sourceOf } from '../scene/mapping.js';
import { audioNow, checkContext, PREFIX, report } from './link.js';
import type { ParamLike, SignalCallback, SignalOptions, SignalTarget } from './types.js';

const READABLE: readonly string[] = [...SIGNALS, ...DERIVED];

/** Time constant of the fade while a signal is lost: about 2 seconds, as the toolkit's instruments. */
export const LOST_TAU = 0.5;
/** Time constant of the glide back when the signal returns. */
export const RETURN_TAU = 0.4;
/** The shortest glide between two frames, so a parameter never steps audibly. */
export const FRAME_TAU = 0.03;
/** Seconds between two tempo changes: Tone's Transport recounts its ticks on each one. */
export const TEMPO_EVERY = 0.25;

/** Tone units that are a volume, and the value that is silence in them. */
const SILENCE: Readonly<Record<string, number>> = { gain: 0, decibels: -Infinity };

/** Tone units where the default output range, 0 to 1, is almost never what a student means. */
const OWN_UNITS: Readonly<Record<string, string>> = {
  frequency: '[200, 2000] (Hz)',
  decibels: '[-30, 0] (dB)',
  bpm: '[60, 120] (BPM)',
  cents: '[-50, 50] (cents)',
  time: '[0.1, 1] (seconds)',
};

interface Param {
  setTargetAtTime(value: number, startTime: number, timeConstant: number): unknown;
  rampTo?(value: number, rampTime: number, startTime?: number): unknown;
  units?: string;
}

const isPair = (x: unknown): x is [number, number] =>
  Array.isArray(x) && x.length === 2 && x.every((v) => typeof v === 'number' && Number.isFinite(v));

function describe(x: unknown): string {
  if (x === null || x === undefined) return String(x);
  if (typeof x === 'number') return `the number ${x}`;
  if (typeof x === 'object') {
    const name = (x as { name?: unknown }).name;
    return typeof name === 'string' ? `a ${name}` : 'an object';
  }
  return typeof x;
}

function checkTarget(target: unknown, call: string): void {
  if (typeof target === 'function') return;
  if (typeof target === 'object' && target !== null && typeof (target as ParamLike).setTargetAtTime === 'function') return;
  let hint = '';
  if (typeof target === 'number') hint = ' Pass the parameter itself (synth.volume), not its value (synth.volume.value).';
  else if (typeof target === 'object' && target !== null) {
    const own = ['frequency', 'volume', 'gain', 'detune', 'Q', 'playbackRate'].filter(
      (k) => typeof (target as Record<string, unknown>)[k] === 'object',
    );
    if (own.length > 0) hint = ` Pass one of its parameters, such as .${own[0]}.`;
  }
  throw new Error(
    `${PREFIX} ${call}: the target must be a Tone.js parameter (filter.frequency, synth.volume), ` +
      `a Web Audio AudioParam, or a function (value, time) => {}. It is ${describe(target)}.${hint}`,
  );
}

function checkOptions(options: SignalOptions, call: string): void {
  if (typeof options !== 'object' || options === null) throw new Error(`${PREFIX} ${call}: the options must be an object, like { outRange: [200, 2000] }.`);
  for (const key of ['inRange', 'outRange'] as const) {
    if (options[key] !== undefined && !isPair(options[key])) {
      throw new Error(`${PREFIX} ${call}: "${key}" must be two numbers, like [0, 1]. It is ${JSON.stringify(options[key])}.`);
    }
  }
  const { lost, every, smoothing } = options;
  if (lost !== undefined && lost !== 'hold' && !(typeof lost === 'number' && !Number.isNaN(lost))) {
    throw new Error(`${PREFIX} ${call}: "lost" must be 'hold' or a number. It is ${JSON.stringify(lost)}.`);
  }
  if (every !== undefined && !(typeof every === 'number' && every >= 0 && Number.isFinite(every))) {
    throw new Error(`${PREFIX} ${call}: "every" must be a number of seconds, 0 or more. It is ${JSON.stringify(every)}.`);
  }
  if (smoothing !== undefined && !(typeof smoothing === 'number' && smoothing >= 0 && Number.isFinite(smoothing))) {
    throw new Error(`${PREFIX} ${call}: "smoothing" must be a number of seconds, 0 or more. It is ${JSON.stringify(smoothing)}.`);
  }
}

/**
 * A signal drives a Tone.js parameter: a Mapping, in your own code. On every
 * frame it reads the signal (0–1), shapes it like a Mapping in a Scene
 * (inRange, curve, invert, contrast, outside) and glides the parameter to the
 * matching value of `outRange`, in the parameter's own unit.
 *
 * When the signal is lost, a volume fades out over about 2 seconds and comes
 * back when the signal returns; any other parameter holds its last value (see
 * `lost`). Returns a function that stops the mapping.
 *
 * ```js
 * mapSignal(bio, 'calm', filter.frequency, { outRange: [300, 3000], curve: 'exp' });
 * mapSignal(bio, 'breath', noise.volume, { outRange: [-30, -6] });
 * mapSignal(bio, 'focus', (value, time) => console.log(value));   // or your own function
 * ```
 */
export function mapSignal(bio: Bio, from: ReadableName, target: SignalTarget, options: SignalOptions = {}): Unsubscribe {
  const call = `mapSignal(bio, '${String(from)}', …)`;
  if (!READABLE.includes(from)) {
    throw new Error(`${PREFIX} ${call}: '${String(from)}' is not a signal. Signals are: ${READABLE.join(', ')}.`);
  }
  checkTarget(target, call);
  checkOptions(options, call);
  checkContext(target, call);

  const callback = typeof target === 'function' ? (target as SignalCallback) : null;
  const param = callback ? null : (target as unknown as Param);
  const units = param?.units;
  const tempo = units === 'bpm' && typeof param?.rampTo === 'function';
  const every = options.every ?? (tempo ? TEMPO_EVERY : 0);
  const lostValue: 'hold' | number = options.lost ?? (units !== undefined && units in SILENCE ? SILENCE[units]! : 'hold');
  const smoothing = options.smoothing ?? 0;
  const source = sourceOf(from);

  if (options.outRange === undefined && units !== undefined && units in OWN_UNITS) {
    console.warn(
      `${PREFIX} ${call}: this parameter is in ${units}, but no outRange is given, so it only moves from 0 to 1. ` +
        `Give the range you want, like { outRange: ${OWN_UNITS[units]} }.`,
    );
  }

  /** The signal's running average, for contrast. It freezes while the signal is lost. */
  let average: number | undefined;
  /** The last value sent, for targets smoothed here (functions and tempos). */
  let value: number | undefined;
  /** Bio time of the last frame and of the last value sent. */
  let lastFrame: number | null = null;
  let lastSent: number | null = null;
  let lost = false;
  /** Audio time until which the parameter glides back from a lost signal. */
  let returnUntil = -Infinity;
  let fadeTimer: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const now = (): number => audioNow(bio, target);

  function stopFade(): void {
    if (fadeTimer !== null) clearInterval(fadeTimer);
    fadeTimer = null;
  }

  /** A function target fades here, on a timer: frames may stop while the signal is lost. */
  function fadeCallback(to: number): void {
    stopFade();
    const step = 0.05;
    let left = 3;
    fadeTimer = setInterval(() => {
      left -= step;
      value = value === undefined ? to : glide(value, to, LOST_TAU, step);
      callback!(value, now());
      if (left <= 0 || stopped || !lost) {
        if (left <= 0 && lost) callback!(to, now());
        stopFade();
      }
    }, step * 1000);
  }

  function enterLost(at: number): void {
    if (lost) return;
    lost = true;
    if (lostValue === 'hold') return;
    if (callback) fadeCallback(lostValue);
    else if (tempo) param!.rampTo!(lostValue, 3 * LOST_TAU, at);
    else param!.setTargetAtTime(lostValue, at, LOST_TAU);
  }

  function leaveLost(at: number): void {
    if (!lost) return;
    lost = false;
    stopFade();
    if (lostValue !== 'hold') returnUntil = at + 3 * RETURN_TAU;
  }

  function tick(): void {
    if (stopped) return;
    const t = bio.clock();
    const dt = lastFrame === null ? 0 : Math.min(Math.max(t - lastFrame, 0), 1);
    lastFrame = t;
    const at = now();
    if (bio.lost(source) !== null) {
      enterLost(at);
      return; // hold the value and the average while the signal is lost
    }
    leaveLost(at);

    const n = bio.n(from);
    average = average === undefined || !Number.isFinite(average) ? n : glide(average, n, CONTRAST_AVERAGE, dt);
    const goal = mapValue(options, contrastValue(n, average, options.contrast));
    if (!Number.isFinite(goal)) return;

    if (every > 0 && lastSent !== null && t - lastSent < every - 1e-6) return;
    const sinceSent = lastSent === null ? 0 : Math.min(Math.max(t - lastSent, 0), 1);
    lastSent = t;
    const back = at < returnUntil ? RETURN_TAU : 0;

    if (callback || tempo) {
      // Smoothed here: one step of the same glide an AudioParam would make.
      value = value === undefined ? goal : glide(value, goal, Math.max(smoothing, back), sinceSent);
      if (callback) callback(value, at);
      else param!.rampTo!(value, Math.max(every, FRAME_TAU), at);
    } else {
      param!.setTargetAtTime(goal, at, Math.max(smoothing, back, FRAME_TAU));
    }
  }

  function onStatus(): void {
    if (stopped) return;
    const at = now();
    if (bio.lost(source) !== null) enterLost(at);
    // Back again: the next frame glides the parameter back.
  }

  const offFrame = bio.onFrame(() => {
    try {
      tick();
    } catch (err) {
      report(err);
    }
  });
  const offStatus = bio.onStatus(() => {
    try {
      onStatus();
    } catch (err) {
      report(err);
    }
  });
  if (bio.frame) tick();
  else onStatus();

  return () => {
    if (stopped) return;
    stopped = true;
    offFrame();
    offStatus();
    stopFade();
  };
}
