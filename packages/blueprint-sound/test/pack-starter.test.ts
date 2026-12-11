// Ticket T09: the starter drone pack in packs/drone-starter.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DERIVED, EVENTS, SIGNALS } from '../src/contracts.js';
import type { Mapping, PackLayer, PackManifest } from '../src/contracts.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const PACK = join(ROOT, 'packs/drone-starter');
const MAX_PACK_BYTES = 6_000_000;

// ---------------------------------------------------------------------------
// Manifest validation against the PackManifest contract
// ---------------------------------------------------------------------------

const MANIFEST_KEYS = ['format', 'version', 'id', 'name', 'key', 'tuning', 'sampleRate', 'license', 'layers', 'oneshots', 'defaultMappings'];
const LAYER_KEYS = ['id', 'label', 'file', 'loopStart', 'loopEnd', 'gainDb'];
const MAPPING_KEYS = ['from', 'to', 'inRange', 'outRange', 'curve', 'invert', 'smoothing', 'enabled'];
const CURVES = ['linear', 'exp', 'log', 'smooth'];
const READABLE: readonly string[] = [...SIGNALS, ...DERIVED];

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isRange = (x: unknown) => Array.isArray(x) && x.length === 2 && x.every((v) => typeof v === 'number' && v >= 0 && v <= 1);

function onlyKeys(where: string, x: Record<string, unknown>, allowed: string[]) {
  for (const key of Object.keys(x)) if (!allowed.includes(key)) throw new Error(`${where}: unknown field "${key}"`);
}

function checkFile(where: string, file: unknown) {
  if (typeof file !== 'string' || file.length === 0) throw new Error(`${where}: file must be a path`);
  if (file.startsWith('/') || normalize(file).startsWith('..') || file.includes('\\')) throw new Error(`${where}: "${file}" must be relative to pack.json`);
}

function checkLayer(x: unknown, i: number): PackLayer {
  const where = `layers[${i}]`;
  if (!isRecord(x)) throw new Error(`${where}: must be an object`);
  onlyKeys(where, x, LAYER_KEYS);
  if (typeof x.id !== 'string' || x.id === '') throw new Error(`${where}.id must be a string`);
  if (typeof x.label !== 'string' || x.label === '') throw new Error(`${where}.label must be a string`);
  checkFile(where, x.file);
  for (const key of ['loopStart', 'loopEnd', 'gainDb']) {
    if (x[key] !== undefined && (typeof x[key] !== 'number' || !Number.isFinite(x[key]))) throw new Error(`${where}.${key} must be a number`);
  }
  return x as unknown as PackLayer;
}

function checkMapping(x: unknown, i: number, layerIds: string[]): Mapping {
  const where = `defaultMappings[${i}]`;
  if (!isRecord(x)) throw new Error(`${where}: must be an object`);
  onlyKeys(where, x, MAPPING_KEYS);
  if (typeof x.from !== 'string' || !READABLE.includes(x.from)) throw new Error(`${where}.from: "${String(x.from)}" is not a signal`);
  if (typeof x.to !== 'string' || !layerIds.includes(x.to)) throw new Error(`${where}.to: "${String(x.to)}" is not a layer id`);
  for (const key of ['inRange', 'outRange']) if (x[key] !== undefined && !isRange(x[key])) throw new Error(`${where}.${key} must be [a, b] within 0-1`);
  if (x.curve !== undefined && !CURVES.includes(x.curve as string)) throw new Error(`${where}.curve: "${String(x.curve)}" is not a curve`);
  if (x.smoothing !== undefined && (typeof x.smoothing !== 'number' || x.smoothing < 0)) throw new Error(`${where}.smoothing must be seconds`);
  for (const key of ['invert', 'enabled']) if (x[key] !== undefined && typeof x[key] !== 'boolean') throw new Error(`${where}.${key} must be true or false`);
  return x as unknown as Mapping;
}

function checkManifest(x: unknown): PackManifest {
  if (!isRecord(x)) throw new Error('pack.json must hold an object');
  onlyKeys('pack.json', x, MANIFEST_KEYS);
  if (x.format !== 'blueprint-sound/pack') throw new Error('format must be "blueprint-sound/pack"');
  if (x.version !== 1) throw new Error('version must be 1');
  for (const key of ['id', 'name', 'key', 'license']) if (typeof x[key] !== 'string' || x[key] === '') throw new Error(`${key} must be a string`);
  for (const key of ['tuning', 'sampleRate']) if (typeof x[key] !== 'number' || !((x[key] as number) > 0)) throw new Error(`${key} must be a positive number`);
  if (!Array.isArray(x.layers) || x.layers.length === 0) throw new Error('layers must be a list');
  const layers = x.layers.map(checkLayer);
  const ids = layers.map((l) => l.id);
  if (new Set(ids).size !== ids.length) throw new Error('layer ids must be unique');
  if (x.oneshots !== undefined) {
    if (!isRecord(x.oneshots)) throw new Error('oneshots must be an object');
    for (const [event, files] of Object.entries(x.oneshots)) {
      if (!(EVENTS as readonly string[]).includes(event)) throw new Error(`oneshots: "${event}" is not an event`);
      if (!Array.isArray(files) || files.length === 0) throw new Error(`oneshots.${event} must be a list of files`);
      files.forEach((f, i) => checkFile(`oneshots.${event}[${i}]`, f));
    }
  }
  if (!Array.isArray(x.defaultMappings)) throw new Error('defaultMappings must be a list');
  x.defaultMappings.forEach((m, i) => checkMapping(m, i, ids));
  return x as unknown as PackManifest;
}

// ---------------------------------------------------------------------------
// WAV reading and measurements
// ---------------------------------------------------------------------------

interface Wav {
  bytes: number;
  format: number;
  channels: number;
  sampleRate: number;
  byteRate: number;
  blockAlign: number;
  bits: number;
  riffSize: number;
  dataSize: number;
  /** Samples as floats, full scale = 1. */
  x: Float64Array;
  /** Samples as stored. */
  ints: Int16Array;
}

function readWav(path: string): Wav {
  const b = readFileSync(path);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${path}: not a RIFF/WAVE file`);
  let fmt: Omit<Wav, 'bytes' | 'riffSize' | 'dataSize' | 'x' | 'ints'> | undefined;
  let data: Buffer | undefined;
  let off = 12;
  while (off + 8 <= b.length) {
    const id = b.toString('ascii', off, off + 4);
    const size = b.readUInt32LE(off + 4);
    if (id === 'fmt ') {
      fmt = {
        format: b.readUInt16LE(off + 8),
        channels: b.readUInt16LE(off + 10),
        sampleRate: b.readUInt32LE(off + 12),
        byteRate: b.readUInt32LE(off + 16),
        blockAlign: b.readUInt16LE(off + 20),
        bits: b.readUInt16LE(off + 22),
      };
    } else if (id === 'data') {
      data = b.subarray(off + 8, off + 8 + size);
    }
    off += 8 + size + (size % 2);
  }
  if (!fmt || !data) throw new Error(`${path}: missing fmt or data chunk`);
  const ints = new Int16Array(data.length / 2);
  for (let i = 0; i < ints.length; i++) ints[i] = data.readInt16LE(i * 2);
  const x = Float64Array.from(ints, (v) => v / 32768);
  return { ...fmt, bytes: b.length, riffSize: b.readUInt32LE(4), dataSize: data.length, x, ints };
}

const db = (gain: number) => 20 * Math.log10(gain);

function peak(x: Float64Array) {
  let p = 0;
  for (const v of x) p = Math.max(p, Math.abs(v));
  return p;
}

function percentile(values: Float64Array, q: number) {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
}

/** K-weighting (ITU-R BS.1770-4) for any sample rate. */
function kWeight(x: Float64Array, sr: number, periodic: boolean) {
  const stages: { b: number[]; a: number[] }[] = [];
  {
    const K = Math.tan((Math.PI * 1681.974450955533) / sr);
    const Q = 0.7071752369554196;
    const Vh = 10 ** (3.999843853973347 / 20);
    const Vb = Vh ** 0.4996667741545416;
    const a0 = 1 + K / Q + K * K;
    stages.push({
      b: [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0],
      a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0],
    });
  }
  {
    const K = Math.tan((Math.PI * 38.13547087602444) / sr);
    const Q = 0.5003270373238773;
    const a0 = 1 + K / Q + K * K;
    stages.push({ b: [1, -2, 1], a: [(2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0] });
  }
  let y = x;
  for (const { b, a } of stages) {
    const input = y;
    const out = new Float64Array(input.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let pass = 0; pass < (periodic ? 2 : 1); pass++) {
      for (let n = 0; n < input.length; n++) {
        const v = b[0]! * input[n]! + b[1]! * x1 + b[2]! * x2 - a[0]! * y1 - a[1]! * y2;
        x2 = x1;
        x1 = input[n]!;
        y2 = y1;
        y1 = v;
        out[n] = v;
      }
    }
    y = out;
  }
  return y;
}

/** 400 ms block powers every 100 ms, in LUFS. */
function blockLoudness(x: Float64Array, sr: number, periodic: boolean) {
  const y = kWeight(x, sr, periodic);
  const size = Math.round(0.4 * sr);
  const step = Math.round(0.1 * sr);
  const last = periodic ? y.length - step : y.length - size;
  const powers: number[] = [];
  for (let start = 0; start <= last; start += step) {
    let s = 0;
    for (let i = 0; i < size; i++) s += y[(start + i) % y.length]! ** 2;
    powers.push(s / size);
  }
  return powers;
}

const lufsOf = (power: number) => -0.691 + 10 * Math.log10(power);

/** Gated integrated loudness of a loop (wrapping around). */
function integratedLufs(x: Float64Array, sr: number) {
  const powers = blockLoudness(x, sr, true).filter((p) => lufsOf(p) > -70);
  const gate = lufsOf(powers.reduce((s, p) => s + p, 0) / powers.length) - 10;
  const kept = powers.filter((p) => lufsOf(p) > gate);
  return lufsOf(kept.reduce((s, p) => s + p, 0) / kept.length);
}

// ---------------------------------------------------------------------------
// The tests
// ---------------------------------------------------------------------------

const manifestJson: unknown = JSON.parse(readFileSync(join(PACK, 'pack.json'), 'utf8'));

describe('starter drone pack: pack.json', () => {
  it('matches the PackManifest contract', () => {
    expect(() => checkManifest(manifestJson)).not.toThrow();
  });

  it('the validator used here rejects bad manifests', () => {
    const good = manifestJson as Record<string, unknown>;
    expect(() => checkManifest({ ...good, format: 'pack' })).toThrow(/format/);
    expect(() => checkManifest({ ...good, layers: [{ id: 'sub', label: 'Sub', file: '../x.wav' }] })).toThrow(/relative/);
    expect(() => checkManifest({ ...good, oneshots: { 'eda.bust': ['a.wav'] } })).toThrow(/not an event/);
    expect(() => checkManifest({ ...good, defaultMappings: [{ from: 'theta', to: 'drums' }] })).toThrow(/layer id/);
    expect(() => checkManifest({ ...good, colour: 'blue' })).toThrow(/unknown field/);
  });

  it('describes the starter pack from the brief', () => {
    const m = checkManifest(manifestJson);
    expect(m.id).toBe('drone-starter');
    expect(m.key).toBe('D');
    expect(m.tuning).toBe(440);
    expect(m.license).toBe('CC0-1.0');
    expect([32000, 44100]).toContain(m.sampleRate);
    expect(m.layers.map((l) => l.id)).toEqual(['sub', 'body', 'air', 'tension']);
    expect(m.oneshots?.['eda.burst']?.length).toBeGreaterThanOrEqual(2);
    expect(m.oneshots?.['eda.burst']?.length).toBeLessThanOrEqual(3);
  });

  it('has the default mappings from the brief', () => {
    const m = checkManifest(manifestJson);
    const brief = m.defaultMappings.map(({ from, to, inRange, curve }) => ({ from, to, inRange, curve: curve ?? 'linear' }));
    expect(brief).toEqual([
      { from: 'theta', to: 'sub', inRange: [0, 0.9], curve: 'linear' },
      { from: 'calm', to: 'body', inRange: [0.2, 1], curve: 'linear' },
      { from: 'coherence', to: 'air', inRange: [0.5, 1], curve: 'exp' },
      { from: 'beta', to: 'tension', inRange: [0.3, 1], curve: 'linear' },
    ]);
  });

  it('LICENSE.txt dedicates the pack to the public domain (CC0 1.0) and names the generator', () => {
    const text = readFileSync(join(PACK, 'LICENSE.txt'), 'utf8');
    expect(text).toContain('CC0 1.0 Universal');
    expect(text).toContain('generate.mjs');
    expect(text).toContain('Statement of Purpose');
  });
});

describe('starter drone pack: files', () => {
  const m = checkManifest(manifestJson);
  const layerFiles = m.layers.map((l) => l.file);
  const shotFiles = m.oneshots?.['eda.burst'] ?? [];
  const wavs = new Map([...layerFiles, ...shotFiles].map((f) => [f, readWav(join(PACK, f))]));
  const wav = (file: string) => {
    const w = wavs.get(file);
    if (!w) throw new Error(`no ${file}`);
    return w;
  };

  it('every file in pack.json exists', () => {
    for (const file of [...layerFiles, ...shotFiles]) expect(existsSync(join(PACK, file)), file).toBe(true);
  });

  it('every file is a plain 16-bit mono PCM WAV at the pack sample rate', () => {
    for (const [file, w] of wavs) {
      expect(w.format, file).toBe(1);
      expect(w.channels, file).toBe(1);
      expect(w.bits, file).toBe(16);
      expect(w.sampleRate, file).toBe(m.sampleRate);
      expect(w.blockAlign, file).toBe(2);
      expect(w.byteRate, file).toBe(m.sampleRate * 2);
      expect(w.riffSize, file).toBe(w.bytes - 8);
      expect(w.dataSize, file).toBe(w.x.length * 2);
    }
  });

  it('the whole pack is at most 6 MB', () => {
    const files = ['pack.json', 'LICENSE.txt', ...layerFiles, ...shotFiles];
    const total = files.reduce((sum, f) => sum + statSync(join(PACK, f)).size, 0);
    expect(total).toBeLessThanOrEqual(MAX_PACK_BYTES);
  });

  describe.each(m.layers.map((l) => [l.id, l] as const))('layer %s', (_id, layer) => {
    const w = wav(layer.file);
    const sr = w.sampleRate;
    const start = Math.round((layer.loopStart ?? 0) * sr);
    const end = Math.round((layer.loopEnd ?? w.x.length / sr) * sr);
    const loop = w.x.subarray(start, end);

    it('loops for 16 to 24 s, with loop points on whole samples inside the file', () => {
      expect(Math.abs((layer.loopStart ?? 0) * sr - start)).toBeLessThan(1e-6);
      expect(Math.abs((layer.loopEnd ?? 0) * sr - end)).toBeLessThan(1e-6);
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeLessThanOrEqual(w.x.length);
      expect((end - start) / sr).toBeGreaterThanOrEqual(16);
      expect((end - start) / sr).toBeLessThanOrEqual(24);
    });

    it('the sound around the loop points is the loop itself', () => {
      // Before loopStart: the end of the loop. After loopEnd: its start.
      let different = 0;
      for (let i = 0; i < start; i++) if (w.ints[i] !== w.ints[end - start + i]) different++;
      for (let i = end; i < w.x.length; i++) if (w.ints[i] !== w.ints[start + i - end]) different++;
      expect(different).toBe(0);
    });

    it('the loop seam has no click: the jump and the slope match the rest of the file', () => {
      const N = loop.length;
      const at = (i: number) => loop[(i + N) % N]!;
      const jumps = new Float64Array(N - 1);
      const bends = new Float64Array(N - 2);
      for (let i = 0; i < N - 1; i++) jumps[i] = Math.abs(at(i + 1) - at(i));
      for (let i = 1; i < N - 1; i++) bends[i - 1] = Math.abs(at(i + 1) - 2 * at(i) + at(i - 1));
      const seamJump = Math.abs(at(0) - at(N - 1));
      const slopeIn = at(N - 1) - at(N - 2);
      const slopeOut = at(1) - at(0);
      const seamBend = Math.max(Math.abs(at(0) - 2 * at(N - 1) + at(N - 2)), Math.abs(at(1) - 2 * at(0) + at(N - 1)));
      // |last - first| is no bigger than 99.9 % of the steps inside the loop.
      expect(seamJump).toBeLessThanOrEqual(percentile(jumps, 0.999));
      // The slopes on both sides of the seam match as well as anywhere else.
      expect(seamBend).toBeLessThanOrEqual(percentile(bends, 0.999));
      expect(Math.abs(slopeOut - slopeIn)).toBeLessThanOrEqual(percentile(bends, 0.999));
    });

    it('the seam has no burst of high-frequency energy (2 ms windows)', () => {
      const N = loop.length;
      const W = Math.round(0.002 * sr);
      const at = (i: number) => loop[(i + N) % N]!;
      const energy = (from: number) => {
        let s = 0;
        for (let i = from; i < from + W; i++) s += (at(i + 1) - 2 * at(i) + at(i - 1)) ** 2;
        return s;
      };
      const windows = new Float64Array(Math.floor(N / W) - 2);
      for (let j = 0; j < windows.length; j++) windows[j] = energy((j + 1) * W);
      expect(energy(-Math.floor(W / 2))).toBeLessThanOrEqual(percentile(windows, 0.999));
    });

    it('is about -20 LUFS with peaks under -1 dBFS', () => {
      expect(integratedLufs(loop, sr)).toBeGreaterThan(-21);
      expect(integratedLufs(loop, sr)).toBeLessThan(-19);
      expect(db(peak(w.x))).toBeLessThanOrEqual(-1);
    });
  });

  describe.each(shotFiles.map((f) => [f] as const))('one-shot %s', (file) => {
    const w = wav(file);

    it('starts and ends at silence', () => {
      expect(Math.abs(w.ints[0]!)).toBeLessThanOrEqual(1);
      expect(Math.abs(w.ints[w.ints.length - 1]!)).toBeLessThanOrEqual(1);
      const tail = w.x.subarray(w.x.length - Math.round(0.01 * w.sampleRate));
      expect(db(peak(tail) + 1e-9)).toBeLessThan(-60);
    });

    it('lasts 1 to 5 s, peaks under -1 dBFS and stands a little above one layer', () => {
      expect(w.x.length / w.sampleRate).toBeGreaterThanOrEqual(1);
      expect(w.x.length / w.sampleRate).toBeLessThanOrEqual(5);
      expect(db(peak(w.x))).toBeLessThanOrEqual(-1);
      const loudest = lufsOf(Math.max(...blockLoudness(w.x, w.sampleRate, false)));
      expect(loudest).toBeGreaterThan(-20);
      expect(loudest).toBeLessThan(-14);
    });
  });
});

describe('starter drone pack: generate.mjs', () => {
  let out = '';
  beforeAll(() => {
    out = mkdtempSync(join(tmpdir(), 'drone-starter-'));
    execFileSync(process.execPath, [join(PACK, 'generate.mjs'), '--out', out, '--quiet'], { stdio: 'inherit' });
  }, 120_000);
  afterAll(() => {
    if (out) rmSync(out, { recursive: true, force: true });
  });

  it('is deterministic: it rewrites the committed pack.json and sounds', () => {
    expect(readFileSync(join(out, 'pack.json'), 'utf8')).toBe(readFileSync(join(PACK, 'pack.json'), 'utf8'));
    const m = checkManifest(manifestJson);
    for (const file of [...m.layers.map((l) => l.file), ...(m.oneshots?.['eda.burst'] ?? [])]) {
      const fresh = readWav(join(out, file));
      const committed = readWav(join(PACK, file));
      expect(fresh.bytes, file).toBe(committed.bytes);
      // Allow one step of rounding, in case another Node version computes a sine a hair differently.
      let worst = 0;
      for (let i = 0; i < fresh.ints.length; i++) worst = Math.max(worst, Math.abs(fresh.ints[i]! - committed.ints[i]!));
      expect(worst, file).toBeLessThanOrEqual(1);
    }
  });
});
