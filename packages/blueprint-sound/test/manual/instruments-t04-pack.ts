/**
 * A stand-in drone pack, synthesised in the browser, for the T04 manual page
 * (until the real starter pack of ticket T09 lands). Same shape as the starter
 * pack: layers sub, body, air, tension in D, and an eda.burst one-shot.
 *
 * Every partial makes whole cycles over the loop, so the loops are seamless.
 * Each layer is set to about −20 dBFS RMS with peaks under −1 dBFS.
 */
import type { LoadedPackRef, PackManifest } from '../../src/contracts.js';

const D2 = 73.416;

function wav(samples: Float32Array, rate: number): Blob {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const v = new DataView(buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((x, i) => v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, x)) * 32767), true));
  return new Blob([buffer], { type: 'audio/wav' });
}

/** Scale to a target RMS (dBFS), then keep the peak under −1 dBFS. */
function level(x: Float32Array, rmsDb = -20): Float32Array {
  let sum = 0;
  let peak = 0;
  for (const s of x) {
    sum += s * s;
    peak = Math.max(peak, Math.abs(s));
  }
  const rms = Math.sqrt(sum / x.length);
  let g = Math.pow(10, rmsDb / 20) / Math.max(rms, 1e-9);
  const maxPeak = Math.pow(10, -1 / 20);
  if (peak * g > maxPeak) g = maxPeak / peak;
  return x.map((s) => s * g);
}

function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sum of partials, each snapped to whole cycles over the loop, with a slow
 * amplitude movement that also makes whole cycles.
 */
function partials(rate: number, seconds: number, list: { hz: number; amp: number; wobble?: number; cycles?: number }[]) {
  const n = Math.round(rate * seconds);
  const out = new Float32Array(n);
  const rnd = random(list.length * 31 + Math.round(list[0]!.hz));
  for (const p of list) {
    const f = Math.max(1, Math.round(p.hz * seconds)) / seconds;
    const lfo = (p.cycles ?? 1 + Math.floor(rnd() * 3)) / seconds;
    const phase = rnd() * Math.PI * 2;
    const lfoPhase = rnd() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      const a = p.amp * (1 - (p.wobble ?? 0.3) * (0.5 + 0.5 * Math.sin(2 * Math.PI * lfo * t + lfoPhase)));
      out[i]! += a * Math.sin(2 * Math.PI * f * t + phase);
    }
  }
  return out;
}

function gust(rate: number, seconds: number, seed: number) {
  const n = Math.round(rate * seconds);
  const out = new Float32Array(n);
  const rnd = random(seed);
  let lp = 0;
  let bp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = Math.min(1, t / 0.25) * Math.exp(-Math.max(0, t - 0.25) / 0.5);
    const k = 0.02 + 0.2 * Math.exp(-t / 0.6); // the gust darkens as it passes
    lp += k * ((rnd() * 2 - 1) - lp);
    bp += 0.5 * (lp - bp);
    out[i] = (lp - bp * 0.5) * env;
  }
  return out;
}

/** Build the stand-in pack as blob URLs. Takes a moment (about 1 s) on a laptop. */
export function makeStandInPack(rate = 32000, loop = 16): LoadedPackRef {
  const d = (semitones: number) => D2 * Math.pow(2, semitones / 12);
  const files: Record<string, Float32Array> = {
    'sub.wav': level(partials(rate, loop, [
      { hz: d(-12), amp: 1, wobble: 0.2, cycles: 1 },
      { hz: d(0), amp: 0.6, wobble: 0.4, cycles: 2 },
      { hz: d(7), amp: 0.15, wobble: 0.6 },
    ])),
    'body.wav': level(partials(rate, loop, [
      { hz: d(12), amp: 1 },
      { hz: d(19), amp: 0.7 },
      { hz: d(24), amp: 0.5 },
      { hz: d(31), amp: 0.35 },
      { hz: d(12) * 1.003, amp: 0.4, wobble: 0.8 },
      { hz: d(36), amp: 0.15 },
    ])),
    'air.wav': level(partials(rate, loop, [
      { hz: d(48), amp: 0.6, wobble: 0.9 },
      { hz: d(55), amp: 0.5, wobble: 0.9 },
      { hz: d(52), amp: 0.35, wobble: 0.9 },
      { hz: d(60), amp: 0.3, wobble: 0.9 },
      { hz: d(62), amp: 0.2, wobble: 0.9 },
    ])),
    'tension.wav': level(partials(rate, loop, [
      { hz: d(24), amp: 0.7, wobble: 0.5 },
      { hz: d(25), amp: 0.6, wobble: 0.7, cycles: 5 },
      { hz: d(30), amp: 0.5, wobble: 0.7, cycles: 7 },
      { hz: d(25) * 1.012, amp: 0.4, wobble: 0.5, cycles: 3 },
      { hz: d(37), amp: 0.25, wobble: 0.9, cycles: 11 },
    ])),
    'burst-1.wav': level(gust(rate, 2.5, 1), -14),
    'burst-2.wav': level(gust(rate, 2.5, 2), -14),
  };
  const urls: Record<string, string> = {};
  for (const [name, samples] of Object.entries(files)) urls[name] = URL.createObjectURL(wav(samples, rate));
  const layer = (id: string, label: string) => ({ id, label, file: urls[`${id}.wav`]!, loopStart: 0, loopEnd: loop });
  const manifest: PackManifest = {
    format: 'blueprint-sound/pack',
    version: 1,
    id: 'stand-in',
    name: 'Stand-in (generated in this page)',
    key: 'D',
    tuning: 440,
    sampleRate: rate,
    license: 'CC0-1.0',
    layers: [layer('sub', 'Sub'), layer('body', 'Body'), layer('air', 'Air'), layer('tension', 'Tension')],
    oneshots: { 'eda.burst': [urls['burst-1.wav']!, urls['burst-2.wav']!] },
    defaultMappings: [
      { from: 'theta', to: 'sub', inRange: [0, 0.9], smoothing: 1 },
      { from: 'calm', to: 'body', inRange: [0.2, 1], smoothing: 1 },
      { from: 'coherence', to: 'air', inRange: [0.5, 1], curve: 'exp', smoothing: 1 },
      { from: 'beta', to: 'tension', inRange: [0.3, 1], smoothing: 1 },
    ],
  };
  return { manifest, baseUrl: location.href };
}
