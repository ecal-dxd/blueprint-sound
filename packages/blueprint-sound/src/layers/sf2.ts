/**
 * Read SoundFont files (.sf2, and .sf3 whose samples are compressed) and turn
 * one preset into a Sample set. No library: a SoundFont is a RIFF file with a
 * list of presets, instruments, zones and 16-bit samples (SoundFont 2.04 spec).
 *
 * What is read: key and velocity ranges, root key and tuning, loops, volume
 * envelope, attenuation and pan. Modulators, filters, LFOs and effects are not.
 */
import type { SampleSet, SampleZone } from './samples.js';
import { baseName } from './samples.js';

export interface SoundFontPreset {
  /** Position in the file, for sampleSet(). */
  index: number;
  name: string;
  bank: number;
  program: number;
}

export interface SoundFont {
  /** The SoundFont's own name (INAM), or the file name. */
  name: string;
  fileName: string;
  /** Presets, by bank then program. */
  presets: SoundFontPreset[];
  /** The Sample set of one preset: by index, name, or "bank:program". */
  sampleSet(ctx: BaseAudioContext, preset: number | string): Promise<SampleSet>;
}

interface Chunk {
  id: string;
  offset: number;
  size: number;
}

/** Generator numbers used here (SoundFont 2.04, section 8.1.2). */
const G = {
  startAddrsOffset: 0,
  endAddrsOffset: 1,
  startloopAddrsOffset: 2,
  endloopAddrsOffset: 3,
  startAddrsCoarseOffset: 4,
  endAddrsCoarseOffset: 12,
  pan: 17,
  holdVolEnv: 35,
  attackVolEnv: 34,
  decayVolEnv: 36,
  sustainVolEnv: 37,
  releaseVolEnv: 38,
  instrument: 41,
  keyRange: 43,
  velRange: 44,
  startloopAddrsCoarseOffset: 45,
  initialAttenuation: 48,
  endloopAddrsCoarseOffset: 50,
  coarseTune: 51,
  fineTune: 52,
  sampleID: 53,
  sampleModes: 54,
  scaleTuning: 56,
  overridingRootKey: 58,
} as const;

/** Generators a preset zone may not set (they are instrument-only), besides the ranges. */
const INSTRUMENT_ONLY = new Set([0, 1, 2, 3, 4, 12, 45, 46, 47, 50, 54, 57, 58]);

const DEFAULTS: Record<number, number> = {
  [G.attackVolEnv]: -12000,
  [G.holdVolEnv]: -12000,
  [G.decayVolEnv]: -12000,
  [G.releaseVolEnv]: -12000,
  [G.scaleTuning]: 100,
  [G.overridingRootKey]: -1,
};

type Gens = Map<number, number>;
type Range = [number, number];

interface Zone {
  gens: Gens;
  keys?: Range;
  vels?: Range;
}

interface SampleHeader {
  name: string;
  start: number;
  end: number;
  loopStart: number;
  loopEnd: number;
  rate: number;
  pitch: number;
  correction: number;
  type: number;
}

const tc = (timecents: number) => Math.pow(2, timecents / 1200);

function text(view: DataView, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) {
    const c = view.getUint8(offset + i);
    if (c === 0) break;
    s += String.fromCharCode(c);
  }
  return s.trim();
}

function chunks(view: DataView, start: number, end: number): Chunk[] {
  const out: Chunk[] = [];
  let p = start;
  while (p + 8 <= end) {
    const id = text(view, p, 4);
    const size = view.getUint32(p + 4, true);
    out.push({ id, offset: p + 8, size });
    p += 8 + size + (size & 1);
  }
  return out;
}

function list(view: DataView, all: Chunk[], type: string): Chunk[] {
  const c = all.find((x) => x.id === 'LIST' && text(view, x.offset, 4) === type);
  return c ? chunks(view, c.offset + 4, c.offset + c.size) : [];
}

function intersect(a: Range | undefined, b: Range | undefined): Range | null {
  const x: Range = a ?? [0, 127];
  const y: Range = b ?? [0, 127];
  const lo = Math.max(x[0], y[0]);
  const hi = Math.min(x[1], y[1]);
  return lo <= hi ? [lo, hi] : null;
}

/**
 * Read the zones of a "bag" list (presets or instruments): each owner's zones,
 * with its global zone (the first one when it has no instrument/sample) split off.
 */
function readZones(view: DataView, bag: Chunk, gen: Chunk, first: number, next: number, link: number): { global: Zone | null; zones: Zone[] } {
  const zones: Zone[] = [];
  for (let b = first; b < next; b++) {
    const genStart = view.getUint16(bag.offset + b * 4, true);
    const genEnd = view.getUint16(bag.offset + (b + 1) * 4, true);
    const zone: Zone = { gens: new Map() };
    for (let g = genStart; g < genEnd; g++) {
      const at = gen.offset + g * 4;
      if (at + 4 > gen.offset + gen.size) break;
      const op = view.getUint16(at, true);
      if (op === G.keyRange) zone.keys = [view.getUint8(at + 2), view.getUint8(at + 3)];
      else if (op === G.velRange) zone.vels = [view.getUint8(at + 2), view.getUint8(at + 3)];
      else if (op === G.instrument || op === G.sampleID || op === G.sampleModes) zone.gens.set(op, view.getUint16(at + 2, true));
      else zone.gens.set(op, view.getInt16(at + 2, true));
    }
    zones.push(zone);
  }
  let global: Zone | null = null;
  if (zones.length && !zones[0]!.gens.has(link)) global = zones.shift()!;
  return { global, zones: zones.filter((z) => z.gens.has(link)) };
}

/** Parse a SoundFont. Throws an Error a student can act on. */
export function parseSoundFont(data: ArrayBuffer, fileName = 'soundfont.sf2'): SoundFont {
  const view = new DataView(data);
  if (data.byteLength < 12 || text(view, 0, 4) !== 'RIFF' || text(view, 8, 4) !== 'sfbk') {
    throw new Error(`"${fileName}" is not a SoundFont (.sf2) file.`);
  }
  const top = chunks(view, 12, Math.min(data.byteLength, 8 + view.getUint32(4, true)));
  const info = list(view, top, 'INFO');
  const sdta = list(view, top, 'sdta');
  const pdta = list(view, top, 'pdta');
  const get = (id: string) => pdta.find((c) => c.id === id);
  const phdr = get('phdr');
  const pbag = get('pbag');
  const pgen = get('pgen');
  const inst = get('inst');
  const ibag = get('ibag');
  const igen = get('igen');
  const shdr = get('shdr');
  const smpl = sdta.find((c) => c.id === 'smpl');
  if (!phdr || !pbag || !pgen || !inst || !ibag || !igen || !shdr || !smpl) {
    throw new Error(`"${fileName}" is damaged: some parts of the SoundFont are missing.`);
  }
  const presetBags = pbag;
  const presetGens = pgen;
  const sampleData = smpl;
  const inam = info.find((c) => c.id === 'INAM');
  const name = (inam && text(view, inam.offset, inam.size)) || baseName(fileName);

  // Sample headers
  const samples: SampleHeader[] = [];
  for (let i = 0; i + 1 < shdr.size / 46; i++) {
    const p = shdr.offset + i * 46;
    samples.push({
      name: text(view, p, 20),
      start: view.getUint32(p + 20, true),
      end: view.getUint32(p + 24, true),
      loopStart: view.getUint32(p + 28, true),
      loopEnd: view.getUint32(p + 32, true),
      rate: view.getUint32(p + 36, true),
      pitch: view.getUint8(p + 40),
      correction: view.getInt8(p + 41),
      type: view.getUint16(p + 44, true),
    });
  }

  // Instruments
  const instruments: { name: string; global: Zone | null; zones: Zone[] }[] = [];
  const instCount = inst.size / 22 - 1;
  for (let i = 0; i < instCount; i++) {
    const p = inst.offset + i * 22;
    const first = view.getUint16(p + 20, true);
    const next = view.getUint16(p + 22 + 20, true);
    instruments.push({ name: text(view, p, 20), ...readZones(view, ibag, igen, first, next, G.sampleID) });
  }

  // Presets
  const presetCount = phdr.size / 38 - 1;
  const presets: (SoundFontPreset & { first: number; next: number })[] = [];
  for (let i = 0; i < presetCount; i++) {
    const p = phdr.offset + i * 38;
    presets.push({
      index: i,
      name: text(view, p, 20) || `Preset ${i + 1}`,
      program: view.getUint16(p + 20, true),
      bank: view.getUint16(p + 22, true),
      first: view.getUint16(p + 24, true),
      next: view.getUint16(p + 38 + 24, true),
    });
  }
  if (!presets.length) throw new Error(`"${fileName}" has no presets: there is nothing to play.`);

  /** Each sample once per context, from its start/end and offsets. */
  const made = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer>>>();
  function buffer(ctx: BaseAudioContext, s: SampleHeader, start: number, end: number): Promise<AudioBuffer> {
    let cache = made.get(ctx);
    if (!cache) made.set(ctx, (cache = new Map()));
    const key = `${start}:${end}`;
    let p = cache.get(key);
    if (!p) {
      if (s.type & 0x10) {
        // SoundFont 3: an Ogg Vorbis file between start and end (in bytes).
        p = ctx.decodeAudioData(data.slice(sampleData.offset + start, sampleData.offset + end)).catch((error: unknown) => {
          throw new Error(
            `This browser cannot play the compressed samples of "${fileName}" (.sf3). Use an .sf2 SoundFont. (${(error as Error | undefined)?.message ?? 'decode error'})`,
          );
        });
      } else {
        const length = Math.max(1, end - start);
        const b = ctx.createBuffer(1, length, Math.min(192000, Math.max(8000, s.rate || 44100)));
        const out = b.getChannelData(0);
        const base = sampleData.offset + start * 2;
        const max = Math.min(length, Math.floor((sampleData.offset + sampleData.size - base) / 2));
        for (let i = 0; i < max; i++) out[i] = view.getInt16(base + i * 2, true) / 32768;
        p = Promise.resolve(b);
      }
      cache.set(key, p);
    }
    return p;
  }

  function find(preset: number | string): (typeof presets)[number] {
    if (typeof preset === 'number') {
      const p = presets[preset];
      if (p) return p;
    } else {
      const byName = presets.find((p) => p.name === preset) ?? presets.find((p) => p.name.toLowerCase() === preset.trim().toLowerCase());
      if (byName) return byName;
      const m = /^(\d+):(\d+)$/.exec(preset.trim());
      const byNumber = m && presets.find((p) => p.bank === Number(m[1]) && p.program === Number(m[2]));
      if (byNumber) return byNumber;
    }
    throw new Error(`"${fileName}" has no preset "${preset}". Its presets are: ${presets.slice(0, 12).map((p) => p.name).join(', ')}${presets.length > 12 ? '…' : ''}.`);
  }

  async function sampleSet(ctx: BaseAudioContext, which: number | string): Promise<SampleSet> {
    const preset = find(which);
    const { global: pGlobal, zones: pZones } = readZones(view, presetBags, presetGens, preset.first, preset.next, G.instrument);
    const jobs: Promise<SampleZone | null>[] = [];
    for (const pz of pZones) {
      const instrument = instruments[pz.gens.get(G.instrument)!];
      if (!instrument) continue;
      const pKeys = pz.keys ?? pGlobal?.keys;
      const pVels = pz.vels ?? pGlobal?.vels;
      const pGens: Gens = new Map([...(pGlobal?.gens ?? []), ...pz.gens]);
      for (const iz of instrument.zones) {
        const keys = intersect(iz.keys ?? instrument.global?.keys, pKeys);
        const vels = intersect(iz.vels ?? instrument.global?.vels, pVels);
        const s = samples[iz.gens.get(G.sampleID)!];
        if (!keys || !vels || !s || s.type & 0x8000) continue; // 0x8000: ROM samples are not in the file
        const gens: Gens = new Map([...(instrument.global?.gens ?? []), ...iz.gens]);
        const g = (op: number) => {
          const own = gens.get(op) ?? DEFAULTS[op] ?? 0;
          return INSTRUMENT_ONLY.has(op) ? own : own + (pGens.get(op) ?? 0);
        };
        jobs.push(zoneOf(ctx, s, g, keys, vels));
      }
    }
    const zones = (await Promise.all(jobs)).filter((z): z is SampleZone => z !== null);
    if (!zones.length) throw new Error(`The preset "${preset.name}" of "${fileName}" has no sounds this page can play.`);
    return { name: `${preset.name} (${fileName})`, source: 'sf2', zones };
  }

  async function zoneOf(ctx: BaseAudioContext, s: SampleHeader, g: (op: number) => number, keys: Range, vels: Range): Promise<SampleZone | null> {
    const compressed = (s.type & 0x10) !== 0;
    const start = s.start + g(G.startAddrsOffset) + 32768 * g(G.startAddrsCoarseOffset);
    const end = s.end + g(G.endAddrsOffset) + 32768 * g(G.endAddrsCoarseOffset);
    if (end <= start) return null;
    const b = await buffer(ctx, s, start, end);
    const zone: SampleZone = {
      buffer: b,
      keys,
      velocities: [Math.max(1, vels[0]), Math.max(1, vels[1])],
      root: g(G.overridingRootKey) >= 0 ? g(G.overridingRootKey) : s.pitch <= 127 ? s.pitch : 60,
      tune: g(G.coarseTune) * 100 + g(G.fineTune) + s.correction,
      keytrack: g(G.scaleTuning),
      // Many players (FluidSynth among them) use 0.4 of the attenuation the spec gives, as the original hardware did.
      gainDb: -0.04 * g(G.initialAttenuation),
      pan: Math.min(1, Math.max(-1, g(G.pan) / 500)),
      attack: tc(g(G.attackVolEnv)),
      hold: tc(g(G.holdVolEnv)),
      decay: tc(g(G.decayVolEnv)),
      sustain: Math.pow(10, -Math.max(0, g(G.sustainVolEnv)) / 200),
      release: Math.min(8, tc(g(G.releaseVolEnv))),
    };
    const mode = g(G.sampleModes) & 3;
    if (mode === 1 || mode === 3) {
      // Loop points: absolute in .sf2 (from the sample's start in the file); relative to the sample in .sf3.
      const origin = compressed ? 0 : start;
      const ls = s.loopStart + g(G.startloopAddrsOffset) + 32768 * g(G.startloopAddrsCoarseOffset) - origin;
      const le = s.loopEnd + g(G.endloopAddrsOffset) + 32768 * g(G.endloopAddrsCoarseOffset) - origin;
      const rate = b.sampleRate;
      if (le > ls && ls >= 0 && le / rate <= b.duration + 1e-6) zone.loop = [ls / rate, le / rate];
    }
    return zone;
  }

  const sorted = presets.map(({ first: _f, next: _n, ...p }) => p).sort((a, b) => a.bank - b.bank || a.program - b.program);
  return { name, fileName, presets: sorted, sampleSet };
}
