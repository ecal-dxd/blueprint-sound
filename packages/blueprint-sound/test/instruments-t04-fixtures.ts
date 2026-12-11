/**
 * A tiny generated pack for the T04 tests (until the starter pack of T09 lands,
 * and to keep tests independent of it), plus a mocked fetch that serves it.
 */
import { vi } from 'vitest';
import { encodeWav } from './instruments-t04-fake-audio.js';

export const PACK_URL = 'http://pack.test/packs/tiny/';
export const RATE = 8000;

/** Layer id → sine frequency. Every frequency makes whole cycles over the 1 s loop. */
export const LAYER_HZ = { sub: 100, body: 300, air: 1000, tension: 1700 } as const;
export const BURST_HZ = 2500;
/** Amplitude of each layer's sine: −20 dBFS RMS. */
export const LAYER_AMP = 0.1414;

function sine(hz: number, seconds: number, amp: number, decay = 0): Float32Array {
  const n = Math.round(seconds * RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin((2 * Math.PI * hz * i) / RATE) * (decay ? Math.exp(-i / RATE / decay) : 1);
  return out;
}

export function tinyPackManifest() {
  return {
    format: 'blueprint-sound/pack',
    version: 1,
    id: 'tiny',
    name: 'Tiny test pack',
    key: 'D',
    tuning: 440,
    sampleRate: RATE,
    license: 'CC0-1.0',
    layers: Object.keys(LAYER_HZ).map((id) => ({
      id,
      label: id[0]!.toUpperCase() + id.slice(1),
      file: `${id}.wav`,
      // 0.25 s lead-in, then a 1 s loop: the file is 1.25 s long.
      loopStart: 0.25,
      loopEnd: 1.25,
    })),
    oneshots: { 'eda.burst': ['burst-1.wav', 'burst-2.wav'] },
    defaultMappings: [
      { from: 'theta', to: 'sub', inRange: [0, 0.9], smoothing: 1 },
      { from: 'calm', to: 'body', inRange: [0.2, 1], smoothing: 1 },
      { from: 'coherence', to: 'air', inRange: [0.5, 1], curve: 'exp', smoothing: 1 },
      { from: 'beta', to: 'tension', inRange: [0.3, 1], smoothing: 1 },
    ],
  };
}

export function tinyPackFiles(): Record<string, ArrayBuffer | string> {
  const files: Record<string, ArrayBuffer | string> = { 'pack.json': JSON.stringify(tinyPackManifest()) };
  for (const [id, hz] of Object.entries(LAYER_HZ)) files[`${id}.wav`] = encodeWav([sine(hz, 1.25, LAYER_AMP)], RATE);
  files['burst-1.wav'] = encodeWav([sine(BURST_HZ, 0.4, 0.5, 0.08)], RATE);
  files['burst-2.wav'] = encodeWav([sine(BURST_HZ, 0.4, 0.4, 0.08)], RATE);
  return files;
}

/** Replace global fetch with one that serves `files` under `base`. Returns the list of fetched URLs. */
export function mockFetch(files: Record<string, ArrayBuffer | string>, base = PACK_URL) {
  const requested: string[] = [];
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = String(input);
    requested.push(url);
    const name = url.startsWith(base) ? url.slice(base.length) : null;
    const body = name !== null ? files[name] : undefined;
    if (body === undefined) return new Response('not found', { status: 404 });
    return new Response(body, { status: 200 });
  });
  return requested;
}

/** Amplitude of one frequency in a buffer channel between two times (Goertzel with a Hann window, so loud neighbours do not leak in). */
export function amplitudeAt(data: Float32Array, sampleRate: number, hz: number, from: number, to: number): number {
  const a = Math.floor(from * sampleRate);
  const b = Math.min(data.length, Math.floor(to * sampleRate));
  const n = b - a;
  const w = (2 * Math.PI * hz) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  let windowSum = 0;
  for (let i = 0; i < n; i++) {
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    windowSum += win;
    const s = data[a + i]! * win + coeff * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return (2 * Math.sqrt(Math.max(0, power))) / windowSum;
}
