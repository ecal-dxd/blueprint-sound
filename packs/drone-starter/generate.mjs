#!/usr/bin/env node
// Generates the starter drone pack (ticket T09): four looping layers in D and
// three one-shots for the eda.burst event. Every sound is synthesised here from
// a fixed seed, so the files are our own work and the whole folder is CC0.
// Node >= 20, no dependencies.
//
//   node packs/drone-starter/generate.mjs             rewrite layers/, oneshots/ and pack.json
//   node packs/drone-starter/generate.mjs --masters   also write 48 kHz / 24-bit masters to masters/ (git-ignored)
//   node packs/drone-starter/generate.mjs --preview   also write masters/preview-mix.wav, a 64 s mix to listen to
//   node packs/drone-starter/generate.mjs --out DIR   write into DIR instead of this folder (the tests use it)
//
// How the loops stay seamless
// - Each layer is one period of a periodic signal, L seconds long.
// - Every oscillator makes a whole number of cycles in L: frequencies are
//   rounded to a multiple of 1/L Hz (never more than 1.5 cents off the note).
// - Every movement (swells, filter sweeps, tremolo) also makes whole cycles in L.
// - Noise is made for one period, and every filter and reverb runs around the
//   loop several times before the kept pass, so the tail at the end flows into
//   the start ("circular" processing).
// - Each file holds 0.25 s of the loop's end before loopStart and 0.25 s of its
//   start after loopEnd, so a browser that resamples the file (32 kHz to
//   48 kHz) has clean material around both loop points.
// - The layers have different lengths (20, 18, 16 and 17 s), so the mix of all
//   four only repeats after hours.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const { values: options } = parseArgs({
  options: {
    out: { type: 'string' },
    masters: { type: 'boolean', default: false },
    preview: { type: 'boolean', default: false },
    quiet: { type: 'boolean', default: false },
  },
});
const OUT = resolve(options.out ?? HERE);
const log = options.quiet ? () => {} : (...args) => console.log(...args);

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const SEED = 0x7090d;
const WEB = { sampleRate: 32000, bits: 16 };
const MASTER = { sampleRate: 48000, bits: 24 };
/** Seconds of loop copied before loopStart and after loopEnd. Whole samples at 32, 44.1 and 48 kHz. */
const PAD = 0.25;
/** Each layer's integrated loudness (ITU-R BS.1770, mono). */
const LAYER_LUFS = -20;
/** Each one-shot's loudest 400 ms (momentary loudness). A little above one layer. */
const ONESHOT_LUFS = -17;
/** Sample peaks must stay under -1 dBFS; we aim a little lower, as true peak. */
const PEAK_LIMIT_DB = -1.5;

// Key of D, A4 = 440 Hz. Intervals over D are pure (just intonation).
const TUNING = 440;
const D4 = TUNING * 2 ** (-7 / 12); // 293.66 Hz
const D = (octave) => D4 * 2 ** (octave - 4);
const FIFTH = 3 / 2;
const NINTH = 9 / 8; // E over D
const MINOR_SECOND = 16 / 15; // Eb over D
const MAJOR_SEVENTH_BELOW = 15 / 16; // C# under D
const TRITONE = 45 / 32; // G# over D

const LAYERS = [
  { id: 'sub', label: 'Sub (deep root)', seconds: 20, build: buildSub },
  { id: 'body', label: 'Body (warm pad)', seconds: 18, build: buildBody },
  { id: 'air', label: 'Air (shimmer)', seconds: 16, build: buildAir },
  { id: 'tension', label: 'Tension (grit)', seconds: 17, build: buildTension },
].map((layer, i) => ({ ...layer, file: `layers/starter_D_${i + 1}_${layer.id}.wav` }));

const ONESHOTS = [
  { name: 'gust', seconds: 3.6, build: buildGust },
  { name: 'metal', seconds: 3.2, build: buildMetal },
  { name: 'gong', seconds: 4, build: buildGong },
].map((shot, i) => ({ ...shot, file: `oneshots/burst_0${i + 1}_${shot.name}.wav` }));

const MANIFEST_HEAD = {
  format: 'blueprint-sound/pack',
  version: 1,
  id: 'drone-starter',
  name: 'Starter drones in D',
  key: 'D',
  tuning: TUNING,
  sampleRate: WEB.sampleRate,
  license: 'CC0-1.0',
};

const DEFAULT_MAPPINGS = [
  { from: 'theta', to: 'sub', inRange: [0, 0.9], smoothing: 1 },
  { from: 'calm', to: 'body', inRange: [0.2, 1], smoothing: 1 },
  { from: 'coherence', to: 'air', inRange: [0.5, 1], curve: 'exp', smoothing: 1 },
  { from: 'beta', to: 'tension', inRange: [0.3, 1], smoothing: 1 },
];

// ---------------------------------------------------------------------------
// Randomness (seeded) and small maths
// ---------------------------------------------------------------------------

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = 2 * Math.PI;
const dbToGain = (db) => 10 ** (db / 20);
const gainToDb = (gain) => 20 * Math.log10(gain);
const cents = (c) => 2 ** (c / 1200);

/** Magnitude of a 2-pole low-pass at f for cutoff fc, with resonance q (0.707 = no peak). */
function lowpass2(f, fc, q = Math.SQRT1_2) {
  const x = f / fc;
  return 1 / Math.sqrt((1 - x * x) ** 2 + (x / q) ** 2);
}

function peakOf(buf) {
  let p = 0;
  for (let i = 0; i < buf.length; i++) p = Math.max(p, Math.abs(buf[i]));
  return p;
}

function scale(buf, gain) {
  for (let i = 0; i < buf.length; i++) buf[i] *= gain;
  return buf;
}

function mixInto(target, source, gain = 1) {
  for (let i = 0; i < target.length; i++) target[i] += gain * source[i];
  return target;
}

function removeDc(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i];
  const mean = sum / buf.length;
  for (let i = 0; i < buf.length; i++) buf[i] -= mean;
  return buf;
}

/** Soft saturation: normalise to peak 1, then tanh. Keeps a periodic signal periodic. */
function saturate(buf, drive) {
  const norm = 1 / peakOf(buf);
  for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(drive * buf[i] * norm);
  return buf;
}

// ---------------------------------------------------------------------------
// Loops: periodic building blocks
// ---------------------------------------------------------------------------

const sineTables = new Map();
/** sin(2πi/N) for i in [0, N): exact phases for whole-cycle oscillators. */
function sineTable(N) {
  let table = sineTables.get(N);
  if (!table) {
    table = new Float64Array(N);
    for (let i = 0; i < N; i++) table[i] = Math.sin((TAU * i) / N);
    sineTables.set(N, table);
  }
  return table;
}

/** One loop period: L seconds at a sample rate, with a 1 kHz control rate. */
class Loop {
  constructor(seconds, sampleRate, rng) {
    this.L = seconds;
    this.sr = sampleRate;
    this.N = seconds * sampleRate;
    this.block = sampleRate / 1000; // samples per control point
    this.M = seconds * 1000; // control points per loop
    this.rng = rng;
    this.sin = sineTable(this.N);
  }

  buffer() {
    return new Float64Array(this.N);
  }

  /** Whole cycles per loop for a frequency: the oscillator's frequency is cycles / L. */
  cycles(freq) {
    return Math.max(1, Math.round(freq * this.L));
  }

  /** A control curve: fn(t) sampled at 1 kHz over the loop. */
  control(fn) {
    const out = new Float64Array(this.M);
    for (let j = 0; j < this.M; j++) out[j] = fn(j / 1000);
    return out;
  }

  /** A sine LFO making `cycles` whole cycles per loop. */
  lfo(cycles, phase = this.rng()) {
    const L = this.L;
    return (t) => Math.sin(TAU * ((cycles * t) / L + phase));
  }

  /** A smooth, periodic random curve in about [-1, 1]. */
  wander(minCycles = 1, maxCycles = 3) {
    const parts = [];
    for (let c = minCycles; c <= maxCycles; c++) parts.push({ c, a: (0.4 + 0.6 * this.rng()) / c, p: this.rng() });
    const norm = parts.reduce((s, x) => s + x.a, 0);
    const L = this.L;
    return (t) => parts.reduce((s, x) => s + x.a * Math.sin(TAU * ((x.c * t) / L + x.p)), 0) / norm;
  }

  /**
   * Add one sine making `k` whole cycles per loop. `gain` is a number or a
   * control curve (linearly interpolated, wrapping at the end of the loop).
   */
  partial(buf, k, gain, phase = this.rng()) {
    const { N, sin, block, M } = this;
    if (k <= 0 || k >= N / 2) return;
    let idx = Math.floor(phase * N) % N;
    if (typeof gain === 'number') {
      for (let n = 0; n < N; n++) {
        buf[n] += gain * sin[idx];
        idx += k;
        if (idx >= N) idx -= N;
      }
      return;
    }
    let n = 0;
    for (let j = 0; j < M; j++) {
      const g0 = gain[j];
      const g1 = gain[j + 1 === M ? 0 : j + 1];
      const dg = (g1 - g0) / block;
      let g = g0;
      for (let b = 0; b < block; b++, n++) {
        buf[n] += g * sin[idx];
        g += dg;
        idx += k;
        if (idx >= N) idx -= N;
      }
    }
  }

  /** White noise for one period (Gaussian). */
  noise() {
    const buf = this.buffer();
    for (let n = 0; n < this.N; n += 2) {
      const r = Math.sqrt(-2 * Math.log(1 - this.rng()));
      const a = TAU * this.rng();
      buf[n] = r * Math.cos(a);
      if (n + 1 < this.N) buf[n + 1] = r * Math.sin(a);
    }
    return buf;
  }

  /**
   * Run a stateful processor around the loop: warm-up passes first, then the
   * kept pass. process(x, n) gets the sample and its index in the loop.
   */
  circular(input, process, warmupSeconds) {
    const passes = Math.max(1, Math.ceil(warmupSeconds / this.L));
    for (let p = 0; p < passes; p++) for (let n = 0; n < this.N; n++) process(input[n], n);
    const out = this.buffer();
    for (let n = 0; n < this.N; n++) out[n] = process(input[n], n);
    return out;
  }

  /** Band-pass (or other mode) noise with a moving centre, run circularly. */
  filtered(input, { mode, fc, q }) {
    const svf = new Svf();
    const fcCurve = typeof fc === 'function' ? this.control(fc) : null;
    const { block, sr } = this;
    let g = Math.tan((Math.PI * (fcCurve ? fcCurve[0] : fc)) / sr);
    const k = 1 / q;
    return this.circular(
      input,
      (x, n) => {
        if (fcCurve && n % block === 0) g = Math.tan((Math.PI * fcCurve[n / block]) / sr);
        svf.run(x, g, k);
        return svf[mode];
      },
      1,
    );
  }

  /** Feedback-delay-network reverb, run circularly so its tail wraps around. */
  reverb(input, { rt60, damping, mix, size = 1 }) {
    const reverb = new Reverb(this.sr, { rt60, damping, size });
    const wet = this.circular(input, (x) => reverb.run(x), rt60 * 3);
    const dryRms = rms(input);
    const wetRms = rms(wet);
    const out = this.buffer();
    const wetGain = wetRms > 0 ? (dryRms / wetRms) * mix : 0;
    for (let n = 0; n < this.N; n++) out[n] = (1 - mix) * input[n] + wetGain * wet[n];
    return out;
  }
}

function rms(buf) {
  let s = 0;
  for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / buf.length);
}

/** Zero-delay-feedback state-variable filter (Zavalishin). Safe to modulate. */
class Svf {
  constructor() {
    this.ic1 = 0;
    this.ic2 = 0;
    this.lp = 0;
    this.bp = 0;
    this.hp = 0;
  }

  run(x, g, k) {
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const v3 = x - this.ic2;
    const v1 = a1 * this.ic1 + a2 * v3;
    const v2 = this.ic2 + a2 * this.ic1 + a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.lp = v2;
    this.bp = v1;
    this.hp = x - k * v1 - v2;
  }
}

/** Eight-line feedback delay network, mono in and out, with damping. */
class Reverb {
  constructor(sr, { rt60, damping, size }) {
    const ms = [29.7, 37.1, 41.1, 43.7, 53.3, 59.9, 67.3, 79.1];
    this.lines = ms.map((m) => {
      const length = Math.round((m * size * sr) / 1000);
      return {
        buf: new Float64Array(length),
        pos: 0,
        gain: 10 ** ((-3 * length) / (rt60 * sr)),
        lp: 0,
      };
    });
    this.damp = Math.exp((-TAU * damping) / sr);
    this.v = new Float64Array(8);
  }

  run(x) {
    const { lines, v, damp } = this;
    let out = 0;
    for (let i = 0; i < 8; i++) {
      const line = lines[i];
      const y = line.buf[line.pos];
      line.lp = (1 - damp) * y + damp * line.lp;
      v[i] = line.lp;
      out += i % 2 ? -y : y;
    }
    // Fast Walsh-Hadamard transform, scaled to stay energy-preserving.
    for (let h = 1; h < 8; h *= 2) {
      for (let i = 0; i < 8; i += h * 2) {
        for (let j = i; j < i + h; j++) {
          const a = v[j];
          const b = v[j + h];
          v[j] = a + b;
          v[j + h] = a - b;
        }
      }
    }
    const norm = 1 / Math.sqrt(8);
    for (let i = 0; i < 8; i++) {
      const line = lines[i];
      line.buf[line.pos] = x + line.gain * v[i] * norm;
      line.pos = line.pos + 1 === line.buf.length ? 0 : line.pos + 1;
    }
    return out / Math.sqrt(8);
  }
}

// ---------------------------------------------------------------------------
// The four layers
// ---------------------------------------------------------------------------

/**
 * Saw-like harmonic stack of one note, added into `buf`. `shape(n, f, j)`
 * returns the gain of harmonic n (frequency f) at control point j.
 */
function addHarmonics(loop, buf, k0, maxFreq, shape) {
  for (let n = 1; (n * k0) / loop.L < maxFreq; n++) {
    const f = (n * k0) / loop.L;
    const gain = new Float64Array(loop.M);
    let max = 0;
    for (let j = 0; j < loop.M; j++) {
      gain[j] = shape(n, f, j);
      max = Math.max(max, Math.abs(gain[j]));
    }
    if (max < 1e-5) continue;
    loop.partial(buf, n * k0, gain);
  }
}

/**
 * Sub: D1 and D2, round and slow. A detuned D2 beats once every 10 s. The D2
 * harmonics (up to about 500 Hz) let phone speakers, which cannot play D1 or
 * D2 themselves, still hear the root, with a soft resonance moving slowly
 * between about 280 and 600 Hz.
 */
function buildSub(loop) {
  const buf = loop.buffer();
  const once = loop.lfo(1);
  const thrice = loop.lfo(3);
  const swell = loop.control((t) => 0.8 + 0.14 * once(t) + 0.06 * thrice(t));
  const sweep = loop.wander(1, 3);
  const cutoff = loop.control((t) => 280 * 2 ** (1.1 * (0.5 + 0.5 * sweep(t))));

  // The sub-octave, a pure sine.
  const subGain = new Float64Array(loop.M);
  for (let j = 0; j < loop.M; j++) subGain[j] = 0.55 * swell[j];
  loop.partial(buf, loop.cycles(D(1)), subGain);

  // The root, a soft organ tone, plus a copy 0.1 Hz higher.
  const k = loop.cycles(D(2));
  for (const voice of [
    { k0: k, amp: 1 },
    { k0: k + 2, amp: 0.45 },
  ]) {
    addHarmonics(loop, buf, voice.k0, 1600, (n, f, j) => voice.amp * swell[j] * n ** -1.35 * lowpass2(f, cutoff[j], 1.4));
  }
  return buf;
}

/** Body: a warm pad of fifths and octaves, D2 to A4, slowly breathing. */
function buildBody(loop) {
  const buf = loop.buffer();
  const notes = [
    { f: D(2), amp: 0.2 },
    { f: D(2) * FIFTH, amp: 0.3 },
    { f: D(3), amp: 0.7 },
    { f: D(3) * FIFTH, amp: 0.62 },
    { f: D(4), amp: 0.5 },
    { f: D(4) * FIFTH, amp: 0.28 },
  ];
  const sweep = loop.wander(1, 3);
  const cutoff = loop.control((t) => 520 * 2 ** (1.2 * (0.5 + 0.5 * sweep(t))));
  for (const note of notes) {
    const breathe = loop.lfo(1 + Math.floor(loop.rng() * 3));
    const level = loop.control((t) => note.amp * (0.62 + 0.38 * breathe(t)));
    const center = loop.cycles(note.f);
    for (const detune of [-7, 0, 6]) {
      let k0 = loop.cycles(note.f * cents(detune));
      if (detune !== 0 && k0 === center) k0 += Math.sign(detune);
      addHarmonics(loop, buf, k0, 5000, (n, f, j) => (level[j] / 3) * (1 / n) * lowpass2(f, cutoff[j], 0.9));
    }
  }
  saturate(buf, 1.4);
  // Leave the lowest octave to the sub layer.
  const pad = loop.filtered(buf, { mode: 'hp', fc: 90, q: Math.SQRT1_2 });
  return loop.reverb(pad, { rt60: 3.5, damping: 3200, mix: 0.32 });
}

/** Air: high partials of D (D, A, E) twinkling in and out, a breath of noise, a long reverb. */
function buildAir(loop) {
  const buf = loop.buffer();
  const partials = [
    [D(5), 1.0],
    [D(5) * FIFTH, 0.8],
    [D(6), 0.72],
    [D(6) * NINTH, 0.45],
    [D(6) * FIFTH, 0.5],
    [D(7), 0.34],
    [D(7) * NINTH, 0.22],
    [D(7) * FIFTH, 0.18],
    [D(8), 0.1],
  ];
  const twinkle = (amp) => {
    const lfo = loop.lfo(2 + Math.floor(loop.rng() * 6));
    return loop.control((t) => amp * (0.1 + 0.9 * (0.5 + 0.5 * lfo(t)) ** 2));
  };
  for (const [f, amp] of partials) {
    const k = loop.cycles(f);
    loop.partial(buf, k, twinkle(amp));
    const offsets = [-3, -2, 2, 3];
    const twin = k + offsets[Math.floor(loop.rng() * offsets.length)];
    loop.partial(buf, twin, twinkle(0.55 * amp));
  }
  // A soft breath of high noise.
  const centre = loop.wander(1, 2);
  const breath = loop.wander(1, 4);
  const hiss = loop.filtered(loop.noise(), { mode: 'bp', fc: (t) => 6000 * 2 ** (0.35 * centre(t)), q: 0.8 });
  const hissLevel = loop.control((t) => 0.6 + 0.4 * breath(t));
  const level = 0.18 * (rms(buf) / rms(hiss));
  for (let n = 0; n < loop.N; n++) buf[n] += level * hissLevel[Math.floor(n / loop.block)] * hiss[n];
  return loop.reverb(buf, { rt60: 6, damping: 7000, mix: 0.55, size: 1.3 });
}

/** Tension: a buzzing cluster around D3 (C#, D, Eb and the tritone G#), with hiss and crackle. */
function buildTension(loop) {
  const tones = loop.buffer();
  const voices = [
    { f: D(3) * MAJOR_SEVENTH_BELOW, amp: 0.7 },
    { f: D(3), amp: 1 },
    { f: D(3) * MINOR_SECOND, amp: 0.8 },
    { f: D(3) * TRITONE, amp: 0.5 },
  ];
  const sweep = loop.wander(1, 4);
  const cutoff = loop.control((t) => 380 * 2 ** (2 * (0.5 + 0.5 * sweep(t))));
  for (const voice of voices) {
    const swap = loop.lfo(1 + Math.floor(loop.rng() * 2));
    const level = loop.control((t) => voice.amp * (0.55 + 0.45 * swap(t)));
    addHarmonics(loop, tones, loop.cycles(voice.f), 4500, (n, f, j) => level[j] * (1 / n) * Math.min(4, lowpass2(f, cutoff[j], 2.5)));
  }
  saturate(tones, 2.4);
  // Saturation adds low difference tones (around 10 Hz); keep the low end for the sub.
  const grit = loop.filtered(tones, { mode: 'hp', fc: 120, q: Math.SQRT1_2 });

  // Hiss with a rough flutter (about 7 Hz, whole cycles per loop).
  const centre = loop.wander(1, 3);
  const hiss = loop.filtered(loop.noise(), { mode: 'bp', fc: (t) => 1500 * 2 ** (0.75 * centre(t)), q: 2.5 });
  const flutter = loop.lfo(loop.cycles(7.3));
  const flutterCurve = loop.control((t) => 0.6 + 0.4 * flutter(t));
  for (let n = 0; n < loop.N; n++) hiss[n] *= flutterCurve[Math.floor(n / loop.block)];

  // Crackle: sparse clicks, softened by a high-pass and a short decay.
  const clicks = loop.buffer();
  const count = Math.round(9 * loop.L);
  for (let c = 0; c < count; c++) {
    const at = Math.floor(loop.rng() * loop.N);
    clicks[at] += (loop.rng() < 0.5 ? -1 : 1) * loop.rng() ** 3;
  }
  const crackle = loop.filtered(clicks, { mode: 'bp', fc: 3200, q: 1.2 });

  const out = loop.buffer();
  mixInto(out, grit, 1);
  mixInto(out, hiss, (0.28 * rms(grit)) / rms(hiss));
  mixInto(out, crackle, (0.3 * peakOf(grit)) / peakOf(crackle));
  return loop.reverb(out, { rt60: 1.6, damping: 4500, mix: 0.2, size: 0.8 });
}

// ---------------------------------------------------------------------------
// One-shots for eda.burst (they start and end at silence)
// ---------------------------------------------------------------------------

/** A gust of wind that swells to its peak at 1.2 s (when phasic EDA peaks), with a faint whistle on D and A. */
function buildGust(sr, seconds, rng) {
  const N = Math.round(seconds * sr);
  const out = new Float64Array(N);
  const peakAt = 1.2;
  const env = (t) => (t < peakAt ? Math.sin((Math.PI / 2) * (t / peakAt)) ** 2 : Math.exp(-(t - peakAt) / 0.75));
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(TAU * rng());
  const body = new Svf();
  const rumble = new Svf();
  const whistleD = new Svf();
  const whistleA = new Svf();
  const gD = Math.tan((Math.PI * D(5)) / sr);
  const gA = Math.tan((Math.PI * D(5) * FIFTH) / sr);
  const gR = Math.tan((Math.PI * 180) / sr);
  for (let n = 0; n < N; n++) {
    const t = n / sr;
    const e = env(t);
    const x = gauss();
    body.run(x, Math.tan((Math.PI * (380 + 1700 * e ** 0.8)) / sr), 1 / 1.1);
    rumble.run(x, gR, 1 / 0.7);
    whistleD.run(x, gD, 1 / 18);
    whistleA.run(x, gA, 1 / 18);
    out[n] = e * (body.bp + 0.6 * rumble.lp + 0.9 * e * (whistleD.bp + 0.7 * whistleA.bp));
  }
  return out;
}

/** Modal synthesis: decaying sine pairs (each mode split in two, so it shimmers). */
function modal(sr, seconds, rng, { f1, modes, t60, bend = 0, strike }) {
  const N = Math.round(seconds * sr);
  const out = new Float64Array(N);
  for (const [ratio, amp] of modes) {
    const f = f1 * ratio;
    if (f > sr * 0.45) continue;
    const decay = t60 * (f1 / f) ** 0.55;
    const split = 0.3 + 1.2 * rng();
    for (const [df, a] of [
      [0, 1],
      [split, 0.6],
    ]) {
      let phase = TAU * rng();
      for (let n = 0; n < N; n++) {
        const t = n / sr;
        const glide = 1 - bend * (1 - Math.exp(-t / 0.4));
        phase += (TAU * (f + df) * glide) / sr;
        out[n] += amp * a * Math.exp((-6.91 * t) / decay) * Math.sin(phase);
      }
    }
  }
  // The strike: a few milliseconds of filtered noise.
  const svf = new Svf();
  const g = Math.tan((Math.PI * strike.fc) / sr);
  const strikeN = Math.round(strike.seconds * sr);
  const peak = peakOf(out);
  for (let n = 0; n < strikeN; n++) {
    svf.run(rng() * 2 - 1, g, 1 / 0.9);
    out[n] += strike.level * peak * svf.bp * (1 - n / strikeN) ** 2;
  }
  return out;
}

/** A bright struck metal bar on A4: free-bar modes, clangy and short. */
function buildMetal(sr, seconds, rng) {
  return modal(sr, seconds, rng, {
    f1: D(4) * FIFTH,
    modes: [
      [1, 1],
      [2.756, 0.55],
      [5.404, 0.32],
      [8.933, 0.16],
      [13.34, 0.08],
    ],
    t60: 2.6,
    strike: { fc: 4200, seconds: 0.006, level: 1.2 },
  });
}

/** A low struck plate on D3, a little like a small gong: some modes near A and E, some not. */
function buildGong(sr, seconds, rng) {
  return modal(sr, seconds, rng, {
    f1: D(3),
    modes: [
      [1, 1],
      [1.5, 0.7],
      [2.21, 0.5],
      [2.99, 0.45],
      [4.05, 0.3],
      [4.5, 0.22],
      [5.42, 0.18],
      [6.83, 0.1],
    ],
    t60: 3.6,
    bend: 0.006,
    strike: { fc: 900, seconds: 0.012, level: 0.6 },
  });
}

// ---------------------------------------------------------------------------
// Loudness (ITU-R BS.1770-4, mono) and peaks
// ---------------------------------------------------------------------------

/** K-weighting coefficients for any sample rate (same derivation as libebur128). */
function kWeightingStages(sr) {
  let f0 = 1681.974450955533;
  const G = 3.999843853973347;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / sr);
  const Vh = 10 ** (G / 20);
  const Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q + K * K;
  const shelf = {
    b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0],
    a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0],
  };
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / sr);
  a0 = 1 + K / Q + K * K;
  const highpass = { b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] };
  return [shelf, highpass];
}

function kWeight(buf, sr, periodic) {
  let y = Float64Array.from(buf);
  for (const { b, a } of kWeightingStages(sr)) {
    const x = y;
    y = new Float64Array(x.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let pass = 0; pass < (periodic ? 2 : 1); pass++) {
      for (let n = 0; n < x.length; n++) {
        const v = b[0] * x[n] + b[1] * x1 + b[2] * x2 - a[0] * y1 - a[1] * y2;
        x2 = x1;
        x1 = x[n];
        y2 = y1;
        y1 = v;
        y[n] = v;
      }
    }
  }
  return y;
}

/** Mean square of each 400 ms block, every 100 ms (wrapping around when periodic). */
function blockPowers(weighted, sr, periodic) {
  const size = Math.round(0.4 * sr);
  const step = Math.round(0.1 * sr);
  const N = weighted.length;
  const last = periodic ? N - step : N - size;
  const powers = [];
  for (let start = 0; start <= last; start += step) {
    let s = 0;
    for (let i = 0; i < size; i++) {
      const v = weighted[(start + i) % N];
      s += v * v;
    }
    powers.push(s / size);
  }
  return powers;
}

const powerToLufs = (p) => -0.691 + 10 * Math.log10(p);

/** Gated integrated loudness in LUFS. */
function integratedLoudness(buf, sr, periodic) {
  const powers = blockPowers(kWeight(buf, sr, periodic), sr, periodic);
  const absGated = powers.filter((p) => powerToLufs(p) > -70);
  const relGate = powerToLufs(absGated.reduce((s, p) => s + p, 0) / absGated.length) - 10;
  const gated = absGated.filter((p) => powerToLufs(p) > relGate);
  return powerToLufs(gated.reduce((s, p) => s + p, 0) / gated.length);
}

/** Loudest 400 ms block in LUFS. */
function maxMomentaryLoudness(buf, sr) {
  return powerToLufs(Math.max(...blockPowers(kWeight(buf, sr, false), sr, false)));
}

/** True-peak estimate: 4x oversampling with a windowed sinc (wrapping when periodic). */
function truePeak(buf, periodic) {
  const taps = 16;
  const phases = [0.25, 0.5, 0.75].map((frac) => {
    const h = [];
    for (let m = -taps + 1; m <= taps; m++) {
      const x = m - frac;
      const w = 0.5 + 0.5 * Math.cos((Math.PI * x) / taps);
      h.push((Math.sin(Math.PI * x) / (Math.PI * x)) * w);
    }
    return h;
  });
  const N = buf.length;
  let peak = peakOf(buf);
  for (let n = 0; n < N; n++) {
    for (const h of phases) {
      let s = 0;
      for (let i = 0; i < h.length; i++) {
        let idx = n + i - taps + 1;
        if (periodic) idx = (idx + N) % N;
        else if (idx < 0 || idx >= N) continue;
        s += h[i] * buf[idx];
      }
      peak = Math.max(peak, Math.abs(s));
    }
  }
  return peak;
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/** Float samples (full scale = 1) to integers, with seeded TPDF dither. */
function quantise(buf, bits, rng) {
  const full = 2 ** (bits - 1);
  const out = new Int32Array(buf.length);
  for (let i = 0; i < buf.length; i++) {
    const v = Math.round(buf[i] * full + (rng() - rng()));
    out[i] = Math.max(-full, Math.min(full - 1, v));
  }
  return out;
}

/** A plain mono PCM WAV file: RIFF header, fmt chunk, data chunk. */
function wavFile(samples, sampleRate, bits) {
  const bytes = bits / 8;
  const dataSize = samples.length * bytes;
  const pad = dataSize % 2;
  const buf = Buffer.alloc(44 + dataSize + pad);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize + pad, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * bytes, 28);
  buf.writeUInt16LE(bytes, 32);
  buf.writeUInt16LE(bits, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);
  let off = 44;
  for (let i = 0; i < samples.length; i++, off += bytes) {
    if (bits === 16) buf.writeInt16LE(samples[i], off);
    else buf.writeIntLE(samples[i], off, 3);
  }
  return buf;
}

/** The loop with PAD seconds of its end before it and PAD seconds of its start after it. */
function padLoop(loopSamples, sampleRate) {
  const P = Math.round(PAD * sampleRate);
  const N = loopSamples.length;
  const out = new Int32Array(N + 2 * P);
  out.set(loopSamples.subarray(N - P), 0);
  out.set(loopSamples, P);
  out.set(loopSamples.subarray(0, P), P + N);
  return out;
}

function writeOut(relative, data) {
  const path = join(OUT, relative);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  return data.length;
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function renderLayer(layer, index, format) {
  const rng = mulberry32(SEED + 101 * (index + 1));
  const loop = new Loop(layer.seconds, format.sampleRate, rng);
  const raw = removeDc(layer.build(loop));
  const loudness = integratedLoudness(raw, loop.sr, true);
  scale(raw, dbToGain(LAYER_LUFS - loudness));
  const tp = truePeak(raw, true);
  if (gainToDb(tp) > PEAK_LIMIT_DB) {
    throw new Error(`${layer.id}: true peak ${gainToDb(tp).toFixed(2)} dBTP at ${LAYER_LUFS} LUFS; lower the crest factor`);
  }
  const ditherRng = mulberry32(SEED + 7 * (index + 1));
  const loopSamples = quantise(raw, format.bits, ditherRng);
  return { samples: padLoop(loopSamples, loop.sr), loopSamples, stats: { lufs: LAYER_LUFS, truePeakDb: gainToDb(tp) } };
}

function renderOneshot(shot, index, format) {
  const rng = mulberry32(SEED + 1009 * (index + 1));
  const sr = format.sampleRate;
  const raw = shot.build(sr, shot.seconds, rng);
  // Start from silence (1 ms) and end at silence (the last 0.4 s fade out).
  const fadeIn = Math.round(0.001 * sr);
  const fadeOut = Math.round(0.4 * sr);
  for (let n = 0; n < fadeIn; n++) raw[n] *= Math.sin((Math.PI / 2) * (n / fadeIn)) ** 2;
  for (let n = 0; n < fadeOut; n++) raw[raw.length - 1 - n] *= Math.sin((Math.PI / 2) * (n / fadeOut)) ** 2;
  let gain = dbToGain(ONESHOT_LUFS - maxMomentaryLoudness(raw, sr));
  const tp = truePeak(raw, false) * gain;
  if (gainToDb(tp) > PEAK_LIMIT_DB) gain *= dbToGain(PEAK_LIMIT_DB - gainToDb(tp));
  scale(raw, gain);
  const samples = quantise(raw, format.bits, mulberry32(SEED + 13 * (index + 1)));
  samples[0] = 0;
  samples[samples.length - 1] = 0;
  return {
    samples,
    stats: { lufs: maxMomentaryLoudness(raw, sr), truePeakDb: gainToDb(truePeak(raw, false)) },
  };
}

function samplesToFloat(samples, bits) {
  const full = 2 ** (bits - 1);
  return Float64Array.from(samples, (v) => v / full);
}

/** A 64 s mono mix for listening: layers fade in and out like a session, with three bursts. */
function renderPreview(layerResults, shotResults, sr) {
  const seconds = 64;
  const N = seconds * sr;
  const out = new Float64Array(N);
  const smooth = (x) => x * x * (3 - 2 * x);
  // Level of each layer (0-1) over time, as [time, value] points.
  const curves = {
    sub: [[0, 0], [4, 0.9], [20, 0.8], [30, 0.35], [44, 0.2], [54, 0.7], [64, 0]],
    body: [[0, 0], [8, 0], [14, 0.85], [30, 0.9], [36, 0.3], [46, 0.25], [54, 0.85], [64, 0]],
    air: [[0, 0], [18, 0], [24, 0.9], [32, 0.8], [36, 0], [52, 0], [56, 0.6], [64, 0]],
    tension: [[0, 0], [30, 0], [36, 0.9], [46, 0.85], [52, 0.1], [64, 0]],
  };
  const at = (points, t) => {
    for (let i = 1; i < points.length; i++) {
      const [t0, v0] = points[i - 1];
      const [t1, v1] = points[i];
      if (t <= t1) return v0 + (v1 - v0) * smooth((t - t0) / (t1 - t0));
    }
    return points[points.length - 1][1];
  };
  LAYERS.forEach((layer, i) => {
    const loop = samplesToFloat(layerResults[i].loopSamples, WEB.bits);
    for (let n = 0; n < N; n++) {
      const v = at(curves[layer.id], n / sr);
      out[n] += Math.sin((Math.PI / 2) * v) * loop[n % loop.length]; // equal-power
    }
  });
  [
    [37, 0],
    [42, 1],
    [47, 2],
  ].forEach(([time, i]) => {
    const shot = samplesToFloat(shotResults[i].samples, WEB.bits);
    const start = time * sr;
    for (let n = 0; n < shot.length && start + n < N; n++) out[start + n] += shot[n];
  });
  const tp = peakOf(out);
  if (tp > dbToGain(-1)) scale(out, dbToGain(-1) / tp);
  return quantise(out, 16, mulberry32(SEED + 3));
}

function render(format) {
  const layers = LAYERS.map((layer, i) => renderLayer(layer, i, format));
  const shots = ONESHOTS.map((shot, i) => renderOneshot(shot, i, format));
  return { layers, shots };
}

function main() {
  const started = Date.now();
  const web = render(WEB);
  let total = 0;
  log(`Starter drone pack -> ${OUT}`);
  LAYERS.forEach((layer, i) => {
    const { samples, stats } = web.layers[i];
    const size = writeOut(layer.file, wavFile(samples, WEB.sampleRate, WEB.bits));
    total += size;
    log(`  ${layer.file}  ${layer.seconds} s loop  ${stats.lufs} LUFS  ${stats.truePeakDb.toFixed(1)} dBTP  ${(size / 1e6).toFixed(2)} MB`);
  });
  ONESHOTS.forEach((shot, i) => {
    const { samples, stats } = web.shots[i];
    const size = writeOut(shot.file, wavFile(samples, WEB.sampleRate, WEB.bits));
    total += size;
    log(`  ${shot.file}  ${shot.seconds} s  ${stats.lufs.toFixed(1)} LUFS max momentary  ${stats.truePeakDb.toFixed(1)} dBTP  ${(size / 1e6).toFixed(2)} MB`);
  });

  const manifest = {
    ...MANIFEST_HEAD,
    layers: LAYERS.map((layer) => ({
      id: layer.id,
      label: layer.label,
      file: layer.file,
      loopStart: PAD,
      loopEnd: PAD + layer.seconds,
      gainDb: 0,
    })),
    oneshots: { 'eda.burst': ONESHOTS.map((shot) => shot.file) },
    defaultMappings: DEFAULT_MAPPINGS,
  };
  // Pretty JSON, with short number arrays such as inRange kept on one line.
  const json = JSON.stringify(manifest, null, 2).replace(/\[\s+([-\d.]+),\s+([-\d.]+)\s+\]/g, '[$1, $2]');
  total += writeOut('pack.json', `${json}\n`);
  log(`  pack.json\n  total ${(total / 1e6).toFixed(2)} MB of sound and manifest`);

  if (options.preview) {
    const preview = renderPreview(web.layers, web.shots, WEB.sampleRate);
    writeOut('masters/preview-mix.wav', wavFile(preview, WEB.sampleRate, 16));
    log('  masters/preview-mix.wav (64 s mix, not committed)');
  }
  if (options.masters) {
    const masters = render(MASTER);
    LAYERS.forEach((layer, i) => {
      writeOut(`masters/starter_D_${i + 1}_${layer.id}_48k24.wav`, wavFile(masters.layers[i].samples, MASTER.sampleRate, MASTER.bits));
    });
    ONESHOTS.forEach((shot, i) => {
      writeOut(`masters/burst_0${i + 1}_${shot.name}_48k24.wav`, wavFile(masters.shots[i].samples, MASTER.sampleRate, MASTER.bits));
    });
    log('  masters/*_48k24.wav (48 kHz / 24-bit, not committed)');
  }
  log(`Done in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
}

main();
