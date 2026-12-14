/**
 * Built-in tones: our own synthesised sounds, made in the browser when a
 * layer first needs them (no files to download). Each is a Sample set with
 * one zone per two octaves, so notes far from a root still sound clean.
 *
 * Tones that sustain (soft, pad, air) loop a section that holds a whole
 * number of cycles of every partial, so the loop has no seam.
 */
import type { ToneName } from '../contracts.js';
import type { SampleSet, SampleZone } from './samples.js';

export type { ToneName };

export const TONES = ['soft', 'pad', 'air', 'pluck', 'bell', 'thump'] as const satisfies readonly ToneName[];

export const TONE_LABELS: Record<ToneName, string> = {
  soft: 'Soft tone',
  pad: 'Warm pad',
  air: 'Airy breath',
  pluck: 'Pluck',
  bell: 'Bell',
  thump: 'Soft thump',
};

export const TONE_HINTS: Record<ToneName, string> = {
  soft: 'a round organ-like note that holds',
  pad: 'a wide, slowly moving chord tone that holds',
  air: 'soft noise with a pitch, like wind',
  pluck: 'a short plucked string',
  bell: 'a ringing bell',
  thump: 'a low, soft drum hit',
};

/** Tones that hold their sound (good for signals); the others ring out (good for events). */
export const SUSTAINED_TONES: readonly ToneName[] = ['soft', 'pad', 'air'];

// The helpers below are shared with made-tones.ts (tones a student makes from a recipe).

/** 32768 Hz, so the 2-second loop is exactly 2^16 samples: one inverse FFT makes it. */
export const RATE = 32768;
export const N = 65536;
/** Seconds of the seamless loop (N / RATE): partials sit on multiples of 1 / LOOP Hz. */
export const LOOP = N / RATE;
const ATTACK = 0.05;
/** Each tone is made at three notes (D2, D4, D6); each plays the notes nearest to it. */
export const ROOTS = [38, 62, 86];

export const hz = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);
export const midiOf = (f: number) => 69 + 12 * Math.log2(f / 440);
/** The nearest frequency that fits a whole number of cycles in the loop. */
export const fit = (f: number) => Math.max(1, Math.round(f * LOOP)) / LOOP;

export type Partial = { f: number; a: number; decay?: number; phase?: number };

/** Small deterministic noise, so tones sound the same on every page load. */
export function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** In-place inverse FFT (radix 2) of N points; returns the real part. */
function inverseFft(re: Float64Array, im: Float64Array): Float32Array {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const step = (2 * Math.PI) / size; // + sign: inverse
    const wr = Math.cos(step);
    const wi = Math.sin(step);
    for (let start = 0; start < n; start += size) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < size / 2; k++) {
        const a = start + k;
        const b = a + size / 2;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = re[i]!;
  return out;
}

/** One loop period (N samples) that repeats without a seam: partials on the 1/LOOP Hz grid. */
export function period(partials: Partial[]): Float32Array {
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (const p of partials) {
    const k = Math.round(p.f * LOOP);
    if (k <= 0 || k >= N / 2 - 1 || p.f > RATE / 2 - 500) continue;
    const phase = p.phase ?? 0;
    // sin(wt + phase) = Im(e^{i(wt+phase)}): put a/2 at ±k with the matching phases.
    re[k]! += (p.a / 2) * Math.sin(phase);
    im[k]! += (-p.a / 2) * Math.cos(phase);
    re[N - k]! += (p.a / 2) * Math.sin(phase);
    im[N - k]! += (p.a / 2) * Math.cos(phase);
  }
  return inverseFft(re, im);
}

function normalise(out: Float32Array, level = 0.7) {
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]!));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i]! *= level / peak;
}

/** Decaying partials, with a rotating phasor (cheaper than Math.sin per sample). */
function ringing(ctx: BaseAudioContext, seconds: number, partials: Partial[], attack: number): AudioBuffer {
  const length = Math.round(seconds * RATE);
  const buffer = ctx.createBuffer(1, length, RATE);
  const out = buffer.getChannelData(0);
  for (const p of partials) {
    if (p.f >= RATE / 2 - 500 || p.a === 0) continue;
    const w = (2 * Math.PI * p.f) / RATE;
    const k = p.decay ? Math.exp(-1 / (p.decay * RATE)) : 1;
    const c = Math.cos(w) * k;
    const s = Math.sin(w) * k;
    let x = p.a * Math.cos(p.phase ?? 0);
    let y = p.a * Math.sin(p.phase ?? 0);
    for (let i = 0; i < length; i++) {
      out[i]! += y;
      const nx = x * c - y * s;
      y = x * s + y * c;
      x = nx;
    }
  }
  const ramp = Math.max(1, Math.round(attack * RATE));
  for (let i = 0; i < ramp && i < length; i++) out[i]! *= i / ramp;
  normalise(out);
  return buffer;
}

/** A sustained tone: one period with a fade-in, then the same period, which loops without a seam. */
function sustained(ctx: BaseAudioContext, partials: Partial[], root: number): SampleZone {
  const one = period(partials);
  normalise(one);
  const buffer = ctx.createBuffer(1, N * 2, RATE);
  const out = buffer.getChannelData(0);
  const fade = Math.round(ATTACK * RATE);
  for (let i = 0; i < N; i++) out[i] = one[i]! * (i < fade ? Math.sin((Math.PI / 2) * (i / fade)) : 1);
  out.set(one, N);
  return { buffer, keys: [0, 127], velocities: [1, 127], root, loop: [LOOP, LOOP * 2], attack: 0.08, release: 0.6 };
}

/** The notes each root plays: half way to the next root. */
export function rootKeys(i: number): [number, number] {
  const root = ROOTS[i]!;
  const lo = i === 0 ? 0 : Math.floor((ROOTS[i - 1]! + root) / 2) + 1;
  const hi = i === ROOTS.length - 1 ? 127 : Math.floor((root + ROOTS[i + 1]!) / 2);
  return [lo, hi];
}

function zones(make: (root: number) => SampleZone): SampleZone[] {
  return ROOTS.map((root, i) => ({ ...make(root), keys: rootKeys(i) }));
}

function soft(ctx: BaseAudioContext, root: number): SampleZone {
  const f = fit(hz(root));
  const partials = [1, 0.28, 0.1, 0.04].map((a, i) => ({ f: f * (i + 1), a }));
  return sustained(ctx, partials, midiOf(f));
}

function pad(ctx: BaseAudioContext, root: number): SampleZone {
  const f = fit(hz(root));
  const partials: Partial[] = [];
  // Three saw-like voices.
  for (const detune of [-1, 0, 1]) {
    for (let n = 1; n <= 24; n++) {
      // One grid step (1/LOOP Hz) of detune per voice: the three voices beat slowly against each other.
      partials.push({ f: f * n + detune / LOOP, a: (0.6 / n) * Math.exp(-n / 9), phase: detune * n * 1.7 });
    }
  }
  return sustained(ctx, partials, midiOf(f));
}

function air(ctx: BaseAudioContext, root: number): SampleZone {
  const f = fit(hz(root));
  const rnd = random(root * 7919);
  const partials: Partial[] = [];
  // Many partials with random phases, in two soft bands around the note and its octave: noise with a pitch.
  for (let k = Math.max(1, Math.round((f * 0.5) * LOOP)); k <= Math.round(f * 3.2 * LOOP); k++) {
    const fk = k / LOOP;
    const band = (c: number, w: number) => Math.exp(-Math.pow(Math.log2(fk / c) / w, 2));
    const a = band(f, 0.05) * 1 + band(f * 2, 0.05) * 0.45 + 0.02;
    partials.push({ f: fk, a: a * (0.6 + 0.4 * rnd()), phase: rnd() * 2 * Math.PI });
  }
  return sustained(ctx, partials, midiOf(f));
}

function pluck(ctx: BaseAudioContext, root: number): SampleZone {
  const f = hz(root);
  const partials: Partial[] = [];
  for (let n = 1; n <= 30; n++) partials.push({ f: f * n, a: 1 / Math.pow(n, 1.1), decay: 1.6 / (1 + 0.45 * (n - 1)) });
  const buffer = ringing(ctx, 2.6, partials, 0.002);
  return { buffer, keys: [0, 127], velocities: [1, 127], root, attack: 0.001, release: 0.25 };
}

function bell(ctx: BaseAudioContext, root: number): SampleZone {
  const f = hz(root);
  const ratios = [1, 2, 2.76, 4.07, 5.4, 6.98, 8.93];
  const amps = [1, 0.45, 0.6, 0.3, 0.25, 0.12, 0.08];
  const partials: Partial[] = ratios.map((r, i) => ({ f: f * r, a: amps[i]!, decay: 3.2 / (1 + i * 0.7) }));
  const buffer = ringing(ctx, 3.6, partials, 0.003);
  return { buffer, keys: [0, 127], velocities: [1, 127], root, attack: 0.001, release: 0.4 };
}

function thump(ctx: BaseAudioContext): SampleZone {
  // A sine that falls from 2.5× to its note in 60 ms: a soft kick. Rendered at D2, played across the keyboard.
  const root = 38;
  const f = hz(root);
  const seconds = 0.7;
  const length = Math.round(seconds * RATE);
  const buffer = ctx.createBuffer(1, length, RATE);
  const out = buffer.getChannelData(0);
  let phase = 0;
  for (let i = 0; i < length; i++) {
    const t = i / RATE;
    const freq = f * (1 + 1.5 * Math.exp(-t / 0.02));
    phase += (2 * Math.PI * freq) / RATE;
    const env = (t < 0.002 ? t / 0.002 : 1) * Math.exp(-t / 0.16);
    out[i] = 0.75 * env * (Math.sin(phase) + 0.08 * Math.sin(2 * phase));
  }
  return { buffer, keys: [0, 127], velocities: [1, 127], root, attack: 0.001, release: 0.1 };
}

const made = new WeakMap<BaseAudioContext, Map<ToneName, SampleSet>>();

/** A built-in tone as a Sample set, made once per audio context. */
export function toneSampleSet(ctx: BaseAudioContext, tone: ToneName): SampleSet {
  let cache = made.get(ctx);
  if (!cache) made.set(ctx, (cache = new Map()));
  let set = cache.get(tone);
  if (!set) {
    const z =
      tone === 'thump'
        ? [thump(ctx)]
        : zones((root) =>
            tone === 'pad' ? pad(ctx, root) : tone === 'air' ? air(ctx, root) : tone === 'pluck' ? pluck(ctx, root) : tone === 'bell' ? bell(ctx, root) : soft(ctx, root),
          );
    set = { name: TONE_LABELS[tone] ?? tone, source: 'tone', zones: z };
    cache.set(tone, set);
  }
  return set;
}

export function isTone(name: unknown): name is ToneName {
  return typeof name === 'string' && (TONES as readonly string[]).includes(name);
}
