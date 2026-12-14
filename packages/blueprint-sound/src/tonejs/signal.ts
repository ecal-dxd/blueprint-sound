// Optional Tone.js add-on: a signal drives a Tone.js parameter (mapSignal).
import type { Bio, ReadableName, Unsubscribe } from '../contracts.js';
import { READABLE } from '../core/cross.js';
import { LOST_TAU, RETURN_GLIDE, RETURN_TAU } from '../instruments/shared-t03-audio.js';
import { glide, mapFrame, sourceOf } from '../scene/mapping.js';
import { audioNow, checkContext, PREFIX, report } from './link.js';
import type { ParamLike, SignalCallback, SignalOptions, SignalTarget } from './types.js';

/** The shortest glide between two frames, so a parameter never steps audibly. */
export const FRAME_TAU = 0.03;
/** Seconds between two tempo changes: Tone's Transport recounts its ticks on each one. */
export const TEMPO_EVERY = 0.25;
/** How often a function target hears a fade while its signal is lost, in seconds. */
const FADE_STEP = 0.05;
/** How long that fade runs: by then it is within 0.3% of its end (6 × LOST_TAU). */
const FADE_FOR = 6 * LOST_TAU;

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
  readonly units?: string;
  readonly value?: unknown;
}

/** How one kind of target follows the mapping. Chosen once, when the mapping starts. */
interface Output {
  /** Seconds between two updates; 0 is every frame. */
  readonly every: number;
  /** Glide toward `goal` with time constant `tau`; `dt` is the time since the last call. */
  follow(goal: number, at: number, tau: number, dt: number): void;
  /** The signal is lost: glide to `value` over about 2 seconds. */
  fadeTo(value: number, at: number): void;
  /** The signal is back (the next follow() glides back). */
  back(): void;
  stop(): void;
}

/** A Tone.js parameter or an AudioParam: the audio thread glides, frame by frame. */
function paramOutput(param: Param): Output {
  return {
    every: 0,
    follow: (goal, at, tau) => void param.setTargetAtTime(goal, at, Math.max(tau, FRAME_TAU)),
    fadeTo: (value, at) => void param.setTargetAtTime(value, at, LOST_TAU),
    back: () => {},
    stop: () => {},
  };
}

/** A tempo (Tone.getTransport().bpm): smoothed here, sent four times a second with rampTo(). */
function tempoOutput(param: Param & Required<Pick<Param, 'rampTo'>>): Output {
  let value: number | undefined;
  return {
    every: TEMPO_EVERY,
    follow(goal, at, tau, dt) {
      value = value === undefined ? goal : glide(value, goal, tau, dt);
      param.rampTo(value, TEMPO_EVERY, at);
    },
    fadeTo: (to, at) => void param.rampTo(to, 3 * LOST_TAU, at),
    back() {
      // Glide back from where the fade got to, not from before the signal was lost.
      if (typeof param.value === 'number' && Number.isFinite(param.value)) value = param.value;
    },
    stop: () => {},
  };
}

/** Your function: smoothed here; while the signal is lost, a timer fades it (frames may stop). */
function callbackOutput(callback: SignalCallback, now: () => number): Output {
  let value: number | undefined;
  let timer: ReturnType<typeof setInterval> | null = null;
  const stopFade = (): void => {
    if (timer !== null) clearInterval(timer);
    timer = null;
  };
  return {
    every: 0,
    follow(goal, at, tau, dt) {
      value = value === undefined ? goal : glide(value, goal, tau, dt);
      callback(value, at);
    },
    fadeTo(to) {
      stopFade();
      let left = FADE_FOR;
      timer = setInterval(() => {
        left -= FADE_STEP;
        value = left <= 0 || value === undefined ? to : glide(value, to, LOST_TAU, FADE_STEP);
        try {
          callback(value, now());
        } catch (err) {
          report(err);
        }
        if (left <= 0) stopFade();
      }, FADE_STEP * 1000);
    },
    back: stopFade,
    stop: stopFade,
  };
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
  const { lost, smoothing } = options;
  if (lost !== undefined && lost !== 'hold' && !(typeof lost === 'number' && !Number.isNaN(lost))) {
    throw new Error(`${PREFIX} ${call}: "lost" must be 'hold' or a number. It is ${JSON.stringify(lost)}.`);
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
 * mapSignal(bio, 'breath', wind.gain, { outRange: [0.05, 0.4] });
 * mapSignal(bio, 'focus', (value, time) => console.log(value));   // or your own function
 * ```
 */
export function mapSignal(bio: Bio, from: ReadableName, target: SignalTarget, options: SignalOptions = {}): Unsubscribe {
  const call = `mapSignal(bio, '${String(from)}', ...)`;
  if (!READABLE.includes(from)) {
    throw new Error(`${PREFIX} ${call}: '${String(from)}' is not a signal. Signals are: ${READABLE.join(', ')}.`);
  }
  checkTarget(target, call);
  checkOptions(options, call);
  checkContext(target, call);

  const now = (): number => audioNow(bio, target);
  const param = typeof target === 'function' ? null : (target as unknown as Param);
  const units = param?.units;
  const out: Output = !param
    ? callbackOutput(target as SignalCallback, now)
    : units === 'bpm' && typeof param.rampTo === 'function'
      ? tempoOutput(param as Param & Required<Pick<Param, 'rampTo'>>)
      : paramOutput(param);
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
  /** Bio time of the last frame and of the last value sent. */
  let lastFrame: number | null = null;
  let lastSent: number | null = null;
  let lost = false;
  /** Audio time until which the parameter glides back from a lost signal. */
  let returnUntil = -Infinity;
  let stopped = false;

  function enterLost(at: number): void {
    if (lost) return;
    lost = true;
    if (lostValue !== 'hold') out.fadeTo(lostValue, at);
  }

  function leaveLost(at: number): void {
    if (!lost) return;
    lost = false;
    out.back();
    lastSent = null; // the pause is not glide time: start gliding from the next frame
    if (lostValue !== 'hold') returnUntil = at + RETURN_GLIDE;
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

    const frame = mapFrame(options, bio.n(from), average, dt);
    average = frame.average;
    if (!Number.isFinite(frame.value)) return;
    if (out.every > 0 && lastSent !== null && t - lastSent < out.every - 1e-6) return;
    const sinceSent = lastSent === null ? 0 : Math.min(Math.max(t - lastSent, 0), 1);
    lastSent = t;
    out.follow(frame.value, at, Math.max(smoothing, at < returnUntil ? RETURN_TAU : 0), sinceSent);
  }

  // Lost or back without a frame (the connection dropped): the status says so.
  const onStatus = (): void => {
    if (!stopped && bio.lost(source) !== null) enterLost(now());
  };

  const guard = (fn: () => void) => () => {
    try {
      fn();
    } catch (err) {
      report(err);
    }
  };
  const offFrame = bio.onFrame(guard(tick));
  const offStatus = bio.onStatus(guard(onStatus));
  if (bio.frame) tick();
  else onStatus();

  return () => {
    if (stopped) return;
    stopped = true;
    offFrame();
    offStatus();
    out.stop();
  };
}
