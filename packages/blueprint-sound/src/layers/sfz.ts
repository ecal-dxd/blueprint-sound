/**
 * Read SFZ instruments: a text file (.sfz) that lists regions, each a sound
 * file with the notes and velocities it plays, next to a folder of samples.
 * This reads the common opcodes: sample, key ranges, pitch_keycenter, tuning,
 * volume, pan, loops, the amplitude envelope, offsets and random choice
 * (lorand/hirand), with <control>, <global>, <master> and <group> defaults,
 * #define and #include. Release triggers, round robins (seq_*) and filters are left out.
 */
import { decodeSound, type SampleSet, type SampleZone } from './samples.js';
import { parseNote } from './scale.js';

export type Opcodes = Record<string, string>;

export interface SfzRegion {
  /** Every opcode that applies to the region, after its headers' defaults. */
  opcodes: Opcodes;
  /** The sample's path inside the folder of files, with '/' between folders. */
  sample: string;
}

export interface SfzInstrument {
  name: string;
  /** Path of the .sfz file among the files. */
  path: string;
  regions: SfzRegion[];
}

type Header = 'control' | 'global' | 'master' | 'group' | 'region';
const LEVELS: Header[] = ['control', 'global', 'master', 'group', 'region'];

/** Join folder parts, resolving '.' and '..'. */
export function joinPath(...parts: string[]): string {
  const out: string[] = [];
  for (const part of parts.join('/').replace(/\\/g, '/').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

export function folderOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ');
}

/** "c4" → 60, "60" → 60. */
export function sfzNote(value: string | undefined): number | null {
  if (value === undefined) return null;
  const n = Number(value);
  if (value.trim() !== '' && Number.isFinite(n)) return Math.round(n);
  return parseNote(value);
}

/**
 * Parse SFZ text into regions. `read` returns the text of an #include'd file
 * (a path relative to the .sfz file), or null when it is missing.
 */
export function parseSfz(text: string, path = 'instrument.sfz', read: (path: string) => string | null = () => null): SfzInstrument {
  const defines = new Map<string, string>();
  const seen = new Set<string>();

  function expand(source: string, from: string): string {
    if (seen.has(from)) return '';
    seen.add(from);
    return stripComments(source).replace(/#include\s+"([^"]+)"/g, (_m, file: string) => {
      const included = read(joinPath(folderOf(path), file));
      return included === null ? '' : expand(included, file);
    });
  }

  let body = expand(text, path);
  body = body.replace(/#define\s+(\$\w+)\s+(\S+)/g, (_m, name: string, value: string) => {
    defines.set(name, value);
    return ' ';
  });
  if (defines.size) {
    const names = [...defines.keys()].sort((a, b) => b.length - a.length);
    for (const name of names) body = body.split(name).join(defines.get(name)!);
  }

  const levels: Record<Header, Opcodes> = { control: {}, global: {}, master: {}, group: {}, region: {} };
  const regions: SfzRegion[] = [];
  let current: Header | null = null;

  const flush = () => {
    if (current !== 'region') return;
    const opcodes = { ...levels.global, ...levels.master, ...levels.group, ...levels.region };
    if (opcodes.sample) {
      const defaultPath = levels.control.default_path ?? '';
      const sample = joinPath(folderOf(path), defaultPath, opcodes.sample);
      regions.push({ opcodes, sample });
    }
  };

  // Tokens: <header> or name=value. Values run until the next name= or <, so
  // sample paths may hold spaces.
  const token = /<(\w+)>|([A-Za-z0-9_$]+)=([\s\S]*?)(?=\s+[A-Za-z0-9_$]+=|\s*<|\s*$)/g;
  let m: RegExpExecArray | null;
  while ((m = token.exec(body))) {
    if (m[1]) {
      flush();
      const header = m[1].toLowerCase() as Header;
      if (!LEVELS.includes(header)) {
        current = null; // <curve>, <effect>, <midi>...: not read
        continue;
      }
      current = header;
      // A new header clears itself and every level below it.
      for (const level of LEVELS.slice(LEVELS.indexOf(header))) levels[level] = {};
      if (header === 'control') levels.control = {};
    } else if (current && m[2]) {
      levels[current][m[2].toLowerCase()] = m[3]!.trim();
    }
  }
  flush();
  const name = path.replace(/^.*\//, '').replace(/\.sfz$/i, '');
  return { name, path, regions };
}

const num = (o: Opcodes, key: string, fallback: number): number => {
  const v = o[key];
  if (v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

/** The zone a region describes, once its sample is decoded. */
export function regionZone(region: SfzRegion, buffer: AudioBuffer, noteOffset = 0): SampleZone {
  const o = region.opcodes;
  const key = sfzNote(o.key);
  const lo = (sfzNote(o.lokey) ?? key ?? 0) + noteOffset;
  const hi = (sfzNote(o.hikey) ?? key ?? 127) + noteOffset;
  const root = (sfzNote(o.pitch_keycenter) ?? key ?? 60) + noteOffset;
  const rate = buffer.sampleRate;
  const offset = num(o, 'offset', 0);
  const zone: SampleZone = {
    buffer,
    keys: [Math.max(0, Math.min(lo, hi)), Math.min(127, Math.max(lo, hi))],
    velocities: [Math.max(1, num(o, 'lovel', 1)), Math.min(127, num(o, 'hivel', 127))],
    root,
    tune: num(o, 'tune', 0) + 100 * num(o, 'transpose', 0),
    keytrack: num(o, 'pitch_keytrack', 100),
    gainDb: num(o, 'volume', 0) + 20 * Math.log10(Math.max(0.0001, num(o, 'amplitude', 100) / 100)),
    pan: Math.min(1, Math.max(-1, num(o, 'pan', 0) / 100)),
    attack: num(o, 'ampeg_attack', 0.002),
    hold: num(o, 'ampeg_hold', 0),
    decay: num(o, 'ampeg_decay', 0),
    sustain: Math.min(1, Math.max(0, num(o, 'ampeg_sustain', 100) / 100)),
    release: num(o, 'ampeg_release', 0.05),
  };
  if (o.lorand !== undefined || o.hirand !== undefined) zone.random = [num(o, 'lorand', 0), num(o, 'hirand', 1)];
  const mode = o.loop_mode ?? o.loopmode;
  if (mode === 'loop_continuous' || mode === 'loop_sustain') {
    const start = num(o, 'loop_start', num(o, 'loopstart', 0));
    const end = num(o, 'loop_end', num(o, 'loopend', buffer.length - 1));
    if (end > start) zone.loop = [Math.max(0, start - offset) / rate, Math.min(buffer.length, end + 1 - offset) / rate];
  }
  return zone;
}

/** A buffer that starts `offset` frames later and ends at `end` (SFZ offset/end opcodes). */
function trimmed(ctx: BaseAudioContext, buffer: AudioBuffer, offset: number, end: number | undefined): AudioBuffer {
  const from = Math.min(buffer.length - 1, Math.max(0, Math.round(offset)));
  const to = Math.min(buffer.length, end === undefined ? buffer.length : Math.round(end) + 1);
  if (from === 0 && to === buffer.length) return buffer;
  const out = ctx.createBuffer(buffer.numberOfChannels, Math.max(1, to - from), buffer.sampleRate);
  for (let c = 0; c < buffer.numberOfChannels; c++) out.getChannelData(c).set(buffer.getChannelData(c).subarray(from, to));
  return out;
}

/** A key that ignores case and slashes, because SFZ files are often written on Windows. */
const looseKey = (path: string) => path.replace(/\\/g, '/').toLowerCase();

/**
 * Decode the samples of an SFZ instrument and make its Sample set. `files`
 * holds the sound files by path (the same paths the .sfz uses).
 */
export async function sfzSampleSet(ctx: BaseAudioContext, sfz: SfzInstrument, files: ReadonlyMap<string, Blob>): Promise<SampleSet> {
  const byLoose = new Map([...files].map(([p, b]) => [looseKey(p), { path: p, blob: b }]));
  const decoded = new Map<string, Promise<AudioBuffer>>();
  const missing = new Set<string>();
  const skipped = new Set<string>();
  const zones: SampleZone[] = [];
  const noteOffset = 0;
  await Promise.all(
    sfz.regions.map(async (region) => {
      const trigger = region.opcodes.trigger;
      if (trigger && trigger !== 'attack' && trigger !== 'first' && trigger !== 'legato') return; // release triggers: not played
      if (region.sample.startsWith('*') || region.opcodes.sample?.startsWith('*')) {
        skipped.add(region.opcodes.sample ?? region.sample);
        return;
      }
      const file = byLoose.get(looseKey(region.sample));
      if (!file) {
        missing.add(region.sample);
        return;
      }
      let p = decoded.get(file.path);
      if (!p) decoded.set(file.path, (p = decodeSound(ctx, file.blob, file.path)));
      const buffer = await p;
      const o = region.opcodes;
      const cut = trimmed(ctx, buffer, num(o, 'offset', 0), o.end === undefined ? undefined : num(o, 'end', buffer.length - 1));
      zones.push(regionZone(region, cut, noteOffset));
    }),
  );
  if (!zones.length) {
    const why = missing.size
      ? `Its sound files are missing: ${[...missing].slice(0, 3).join(', ')}${missing.size > 3 ? '…' : ''}. Add the whole folder (or a .zip of it), not only the .sfz file.`
      : 'It has no regions with a sample.';
    throw new Error(`"${sfz.path}" has nothing to play. ${why}`);
  }
  if (missing.size) console.warn(`blueprint-sound: "${sfz.path}" names ${missing.size} sound file(s) that were not added, e.g. ${[...missing][0]}.`);
  return { name: sfz.name, source: 'sfz', zones };
}
