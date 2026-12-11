/**
 * Small Web Audio helpers shared by Heart & Breath and Band Choir (ticket T03).
 *
 * Plain Web Audio only: no AudioWorklet, no ConstantSourceNode, no
 * cancelAndHoldAtTime, so the same code runs on iPhone Safari, Android Chrome
 * and in an OfflineAudioContext for tests.
 */
import type { InstrumentInput, InstrumentTrigger } from '../contracts.js';

/** Signal lost: time constant of the fade out. After 2 s the level is about −35 dB. */
export const LOST_TAU = 0.5;
/** Signal back: time constant of the fade in (about 2 s to full level). */
export const RETURN_TAU = 0.4;
/** For how long set() glides more slowly after a signal comes back, in seconds. */
export const RETURN_GLIDE = 2;

export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Exponential interpolation between two positive numbers: `t` 0 → lo, 1 → hi. */
export const expLerp = (lo: number, hi: number, t: number): number => lo * Math.pow(hi / lo, clamp01(t));

export const lerp = (lo: number, hi: number, t: number): number => lo + (hi - lo) * t;

/** True for an OfflineAudioContext: its clock does not run, so any future time is fine. */
export function isOffline(ctx: BaseAudioContext): boolean {
  return typeof (ctx as { startRendering?: unknown }).startRendering === 'function';
}

let clockWarned = false;

/**
 * The audio time at which to act on a `time` argument.
 *
 * - Missing or not a number: now.
 * - Slightly in the past (late event): now.
 * - Far from the audio clock (more than 1 s late or 4 s ahead) on a live
 *   context: the caller is probably using another clock (for example a Bio
 *   whose clock was not switched with `startAudio({ bio })`). Warn once and
 *   act now, so the sound still plays.
 */
export function audioTime(ctx: BaseAudioContext, time: number | undefined): number {
  const now = ctx.currentTime;
  if (time === undefined || !Number.isFinite(time)) return now;
  if (isOffline(ctx)) return Math.max(time, now);
  if (time < now - 1 || time > now + 4) {
    if (!clockWarned) {
      clockWarned = true;
      console.warn(
        `blueprint-sound: an instrument got time ${time.toFixed(2)} s but the audio clock is at ${now.toFixed(2)} s. ` +
          'Playing now instead. Pass your bio to startAudio({ bio }) so events use the audio clock.',
      );
    }
    return now;
  }
  return Math.max(time, now);
}

/** Glide a parameter toward a value. Ignores values that are not numbers. */
export function glide(param: AudioParam, value: number, time: number, tau: number): void {
  if (!Number.isFinite(value)) return;
  param.setTargetAtTime(value, time, tau);
}

/** Set a parameter's starting value before anything plays. */
export function setAt(param: AudioParam, value: number, time: number): void {
  param.setValueAtTime(value, time);
}

/** A deterministic random generator (mulberry32), so every instrument sounds the same each time. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A mono buffer of soft noise (white noise, gently low-passed), for breath and air. */
export function noiseBuffer(ctx: BaseAudioContext, seconds: number, seed: number): AudioBuffer {
  const length = Math.max(1, Math.round(seconds * ctx.sampleRate));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  const rand = seededRandom(seed);
  let prev = 0;
  for (let i = 0; i < length; i++) {
    const white = rand() * 2 - 1;
    prev = prev * 0.35 + white * 0.65;
    data[i] = prev;
  }
  // Crossfade the end into the start so the loop has no click.
  const fade = Math.min(length >> 1, Math.round(ctx.sampleRate * 0.05));
  for (let i = 0; i < fade; i++) {
    const k = i / fade;
    const head = data[i]!;
    const tail = data[length - fade + i]!;
    data[length - fade + i] = tail * (1 - k) + head * k;
  }
  return buffer;
}

/** A looping noise source that starts now. */
export function loopNoise(ctx: BaseAudioContext, buffer: AudioBuffer, offset = 0): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  src.start(ctx.currentTime, offset % buffer.duration);
  return src;
}

/** A stereo panner when the browser has one, otherwise a plain gain (old iOS). */
export function panner(ctx: BaseAudioContext, pan: number): AudioNode {
  if (typeof ctx.createStereoPanner === 'function') {
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    return p;
  }
  return ctx.createGain();
}

/**
 * A safety soft limiter for an instrument's output: exactly linear up to
 * −9 dBFS, then a smooth curve that never goes above −6 dBFS. At default
 * settings nothing reaches it; it only rounds off rare peaks when every
 * input is pushed to the top at once.
 */
export function softLimiter(ctx: BaseAudioContext, knee = 0.35, ceiling = 0.5): WaveShaperNode {
  const n = 4097;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    const y = a <= knee ? a : knee + (ceiling - knee) * Math.tanh((a - knee) / (ceiling - knee));
    curve[i] = Math.sign(x) * y;
  }
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve;
  return shaper;
}

/** A GainNode with a fixed starting gain. */
export function gainNode(ctx: BaseAudioContext, gain: number): GainNode {
  const g = ctx.createGain();
  g.gain.value = gain;
  return g;
}

/**
 * Signal lost for one input: a gain on the path of whatever the input drives.
 * `setLost(true)` fades it to `floor` (0 by default) over about 2 s; `false`
 * fades it back to 1.
 */
export class LostFader {
  readonly node: GainNode;
  lost = false;
  /** Audio time until which set() should glide slowly (after a return). */
  recoverUntil = 0;
  constructor(ctx: BaseAudioContext, private readonly floor = 0) {
    this.node = gainNode(ctx, 1);
  }
  set(lost: boolean, time: number): void {
    if (lost === this.lost) return;
    this.lost = lost;
    if (lost) glide(this.node.gain, this.floor, time, LOST_TAU);
    else {
      glide(this.node.gain, 1, time, RETURN_TAU);
      this.recoverUntil = time + RETURN_GLIDE;
    }
  }
}

/**
 * Bookkeeping for an instrument's inputs and triggers: last values, unknown
 * names (warned once, then ignored), and the guard against bursts of the same
 * trigger (for example several late heartbeats after a background tab wakes).
 */
export class InputBank {
  readonly values: Record<string, number> = {};
  private readonly warned = new Set<string>();
  private readonly lastFired: Record<string, number> = {};
  constructor(
    private readonly instrument: string,
    readonly inputs: readonly InstrumentInput[],
    readonly triggers: readonly InstrumentTrigger[],
  ) {
    for (const input of inputs) this.values[input.name] = input.default;
  }

  hasInput(name: string): boolean {
    if (name in this.values) return true;
    this.warn(`input '${name}'`, `Inputs are: ${this.inputs.map((i) => i.name).join(', ')}.`);
    return false;
  }

  hasTrigger(name: string): boolean {
    if (this.triggers.some((t) => t.name === name)) return true;
    this.warn(`trigger '${name}'`, `Triggers are: ${this.triggers.map((t) => t.name).join(', ')}.`);
    return false;
  }

  defaultOf(name: string): number {
    return this.inputs.find((i) => i.name === name)?.default ?? 0;
  }

  /** False when the same trigger fired less than `minGap` seconds ago. */
  accept(name: string, time: number, minGap: number): boolean {
    const last = this.lastFired[name];
    if (last !== undefined && time - last < minGap && time >= last) return false;
    this.lastFired[name] = time;
    return true;
  }

  private warn(what: string, help: string): void {
    if (this.warned.has(what)) return;
    this.warned.add(what);
    console.warn(`blueprint-sound: ${this.instrument} has no ${what}. ${help}`);
  }
}

/**
 * Keeps track of short-lived voices (a heartbeat, a chime) so dispose() can
 * stop them and finished ones disconnect themselves.
 */
export class OneShots {
  private readonly live = new Set<AudioScheduledSourceNode>();

  /** Register sources that end at `stopTime`; `nodes` are disconnected when the last one ends. */
  add(sources: AudioScheduledSourceNode[], nodes: AudioNode[], stopTime: number): void {
    let left = sources.length;
    for (const src of sources) {
      this.live.add(src);
      src.onended = () => {
        this.live.delete(src);
        src.disconnect();
        if (--left === 0) for (const n of nodes) n.disconnect();
      };
      src.stop(stopTime);
    }
  }

  stopAll(): void {
    for (const src of this.live) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // already stopped
      }
    }
    this.live.clear();
  }

  get size(): number {
    return this.live.size;
  }
}

/**
 * A soft percussive envelope on a gain param: silent before `time`, a short
 * linear attack, then an exponential decay. Returns when it is inaudible.
 */
export function pluck(param: AudioParam, time: number, peak: number, attack: number, tau: number): number {
  param.setValueAtTime(0, time);
  param.linearRampToValueAtTime(peak, time + attack);
  param.setTargetAtTime(0, time + attack, tau);
  return time + attack + tau * 8;
}

/**
 * Fourier coefficients for a tone with these harmonic amplitudes (index 0 = the
 * fundamental), with Schroeder phases: the same timbre as a sawtooth-like sum,
 * but a much lower crest factor, so it sounds louder for the same peak level.
 * `flip` mirrors the phases: two detuned copies, one flipped, never line up
 * into a double-height peak.
 */
export function lowCrestCoefficients(amps: readonly number[], flip = false): { real: Float32Array; imag: Float32Array } {
  const real = new Float32Array(amps.length + 1);
  const imag = new Float32Array(amps.length + 1);
  const total = amps.reduce((sum, a) => sum + a * a, 0) || 1;
  for (let k = 1; k <= amps.length; k++) {
    let phase = 0;
    for (let l = 1; l < k; l++) phase -= (2 * Math.PI * (k - l) * amps[l - 1]! ** 2) / total;
    if (flip) phase = -phase;
    real[k] = amps[k - 1]! * Math.sin(phase);
    imag[k] = amps[k - 1]! * Math.cos(phase);
  }
  return { real, imag };
}

/**
 * The RMS level of a wave after the browser normalises its peak to 1, so
 * voices with different spectra can be matched in loudness.
 */
export function normalisedRms({ real, imag }: { real: Float32Array; imag: Float32Array }): number {
  const n = 2048;
  let peak = 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    let x = 0;
    for (let k = 1; k < imag.length; k++) {
      const ph = (2 * Math.PI * k * i) / n;
      x += real[k]! * Math.cos(ph) + imag[k]! * Math.sin(ph);
    }
    peak = Math.max(peak, Math.abs(x));
    sum += x * x;
  }
  return peak > 0 ? Math.sqrt(sum / n) / peak : 0;
}

/** A PeriodicWave with these harmonic amplitudes and low-crest phases. */
export function harmonicWave(ctx: BaseAudioContext, amps: readonly number[], flip = false): PeriodicWave {
  const { real, imag } = lowCrestCoefficients(amps, flip);
  return ctx.createPeriodicWave(real, imag);
}
