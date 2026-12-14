/**
 * The sounds a student adds: loose sound files, packs (a folder or .zip with
 * pack.json), SoundFonts and SFZ instruments, plus the built-in tones. The
 * library lists them as choices for layers and turns a layer's sound into a
 * Sample set.
 */
import type { EventMapping, EventName, LoadedPackRef, Mapping, PackManifest } from '../contracts.js';
import { parsePack } from '../packs/parse.js';
import { loadPack, packFileUrl } from '../packs/load.js';
import type { Layer, LayerSound } from './layers.js';
import { baseName, decodeSound, extensionOf, isAudioFile, multiSoundSet, type SampleSet, singleSoundSet } from './samples.js';
import { noteFromFileName } from './scale.js';
import { parseSoundFont, type SoundFont } from './sf2.js';
import { folderOf, joinPath, parseSfz, sfzSampleSet, type SfzInstrument } from './sfz.js';
import { SUSTAINED_TONES, TONE_LABELS, TONES } from './tones.js';
import { builtInSampleSet, recipeOf } from './made-tones.js';
import { isJunkPath, readZip } from './zip.js';

export type SoundKind = 'tone' | 'file' | 'soundfont' | 'sfz';

/** One sound a layer can play, as a menu shows it. */
export interface SoundChoice {
  sound: LayerSound;
  name: string;
  kind: SoundKind;
  /** Where it comes from: "Built-in tones", a pack's name, a file name. */
  group: string;
  /** How it plays best: hold (it loops or sustains) or once (a hit). */
  suits?: 'hold' | 'once';
  /** The SoundFont's presets, for kind 'soundfont' (the choice is its first preset). */
  presets?: string[];
  /** It comes with the toolkit (not saved in a Scene's .zip). */
  builtIn?: boolean;
}

/** A layer and the mapping that drives it, ready to add: what a pack suggests. */
export interface LayerSuggestion {
  layer: Omit<Layer, 'id'>;
  kind: 'signal' | 'event';
  mapping: Omit<Mapping, 'to'> | Omit<EventMapping, 'to'>;
}

export interface AddResult {
  /** Files now in the library (sound files, SoundFonts, SFZ, pack.json). */
  added: string[];
  /** Packs found (pack.json). */
  packs: PackManifest[];
  /** Scene files found (a Scene saved as .zip, or a .scene.json), with their text. */
  scenes: { path: string; text: string }[];
  /** Files left out, with why. */
  skipped: { path: string; reason: string }[];
}

interface PackEntry {
  manifest: PackManifest;
  /** Folder of pack.json inside the library ('' at the top). */
  folder: string;
  builtIn: boolean;
}

const SOUNDFONT = ['sf2', 'sf3'];

/** The folder of a Scene saved as .zip that holds its sounds. */
export const SOUNDS_FOLDER = 'sounds/';

/**
 * The sounds of a Scene saved as .zip: the sounds/ folder next to its
 * .scene.json, with that prefix taken off so the layers' paths match.
 */
export function soundsOfSceneZip(scenePath: string, files: ReadonlyMap<string, Blob>): Map<string, Blob> {
  const folder = scenePath.includes('/') ? scenePath.slice(0, scenePath.lastIndexOf('/') + 1) : '';
  const prefix = folder + SOUNDS_FOLDER;
  const out = new Map<string, Blob>();
  for (const [path, blob] of files) if (path.startsWith(prefix)) out.set(path.slice(prefix.length), blob);
  return out;
}

/** Files a student drops are often in a folder the zip or the browser added: keep paths short and with '/'. */
function clean(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '');
}

export class SoundLibrary {
  /** Added files by path. */
  readonly files = new Map<string, Blob>();
  /** Files of built-in packs, by path, and the URL they load from. */
  private readonly remote = new Map<string, string>();
  private readonly packs = new Map<string, PackEntry>();
  private readonly soundfonts = new Map<string, SoundFont>();
  private readonly sfz = new Map<string, SfzInstrument>();
  private readonly sets = new WeakMap<BaseAudioContext, Map<string, Promise<SampleSet>>>();
  private readonly listeners = new Set<() => void>();

  /** Call back when sounds are added. Returns a function that stops it. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private changed() {
    for (const l of this.listeners) l();
  }

  /**
   * Add files: sound files, .zip files (opened), pack folders (pack.json),
   * SoundFonts (.sf2, .sf3), SFZ instruments (the .sfz and its samples).
   * Paths keep their folders ("MyPack/body.wav").
   */
  async add(files: Iterable<[string, Blob]> | Iterable<File>): Promise<AddResult> {
    const result: AddResult = { added: [], packs: [], scenes: [], skipped: [] };
    const queue: [string, Blob][] = [];
    for (const item of files as Iterable<[string, Blob] | File>) {
      if (Array.isArray(item)) queue.push([clean(item[0]), item[1]]);
      else queue.push([clean((item as File & { webkitRelativePath?: string }).webkitRelativePath || item.name), item]);
    }
    const texts: [string, Blob][] = [];
    while (queue.length) {
      const [path, blob] = queue.shift()!;
      if (isJunkPath(path)) continue;
      const ext = extensionOf(path);
      if (ext === 'zip') {
        try {
          const inside = await readZip(blob, `"${path}"`);
          const paths = [...inside.keys()];
          const scenePath = paths.find((p) => /\.scene\.json$/i.test(p));
          if (scenePath) {
            // A Scene saved with its sounds: the sounds keep the paths its layers use.
            result.scenes.push({ path: scenePath, text: await inside.get(scenePath)!.text() });
            for (const [p, b] of soundsOfSceneZip(scenePath, inside)) queue.push([p, b]);
            continue;
          }
          // A zip of loose files gets a folder named after it, so two zips do not mix.
          const top = new Set(paths.map((p) => p.split('/')[0]));
          const nested = paths.every((p) => p.includes('/')) && top.size === 1;
          const prefix = nested ? folderOf(path) : joinPath(folderOf(path), baseName(path));
          for (const [p, b] of inside) queue.push([joinPath(prefix, p), b]);
        } catch (error) {
          result.skipped.push({ path, reason: (error as Error).message });
        }
      } else if (ext === 'json' || ext === 'sfz' || ext === 'sfzh') {
        texts.push([path, blob]);
        this.files.set(path, blob);
      } else if (isAudioFile(path) || SOUNDFONT.includes(ext)) {
        this.files.set(path, blob);
        result.added.push(path);
      } else {
        result.skipped.push({ path, reason: 'not a sound file, a .zip, a SoundFont or an SFZ' });
      }
    }
    // SoundFonts: read their presets now, so a wrong file is reported at once.
    for (const path of result.added.filter((p) => SOUNDFONT.includes(extensionOf(p)))) {
      try {
        this.soundfonts.set(path, parseSoundFont(await this.files.get(path)!.arrayBuffer(), baseName(path) + '.' + extensionOf(path)));
      } catch (error) {
        this.files.delete(path);
        result.added.splice(result.added.indexOf(path), 1);
        result.skipped.push({ path, reason: (error as Error).message });
      }
    }
    const read = new Map<string, string>();
    for (const [path, blob] of texts) read.set(path.toLowerCase(), await blob.text());
    for (const [path] of texts) {
      const text = read.get(path.toLowerCase())!;
      const ext = extensionOf(path);
      if (ext === 'sfzh') continue; // only #include'd
      if (ext === 'sfz') {
        try {
          this.sfz.set(path, parseSfz(text, path, (p) => read.get(p.toLowerCase()) ?? null));
          result.added.push(path);
        } catch (error) {
          result.skipped.push({ path, reason: (error as Error).message });
        }
        continue;
      }
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        result.skipped.push({ path, reason: 'not valid JSON' });
        continue;
      }
      const format = (json as { format?: unknown } | null)?.format;
      if (format === 'blueprint-sound/pack') {
        try {
          const manifest = parsePack(json);
          this.packs.set(path, { manifest, folder: folderOf(path), builtIn: false });
          result.packs.push(manifest);
          result.added.push(path);
        } catch (error) {
          result.skipped.push({ path, reason: (error as Error).message });
        }
      } else if (format === 'blueprint-sound/scene') {
        this.files.delete(path);
        result.scenes.push({ path, text });
      } else {
        result.skipped.push({ path, reason: 'a JSON file that is neither a pack.json nor a Scene' });
      }
    }
    this.changed();
    return result;
  }

  /** Add a pack that lives on the web (the starter pack next to the player): its sounds become built-in choices. */
  async addPackUrl(url: string): Promise<PackManifest> {
    const pack: LoadedPackRef = await loadPack(url);
    const folder = pack.manifest.id;
    for (const l of pack.manifest.layers) this.remote.set(joinPath(folder, l.file), packFileUrl(pack, l.file));
    for (const list of Object.values(pack.manifest.oneshots ?? {})) for (const f of list ?? []) this.remote.set(joinPath(folder, f), packFileUrl(pack, f));
    this.packs.set(joinPath(folder, 'pack.json'), { manifest: pack.manifest, folder, builtIn: true });
    this.changed();
    return pack.manifest;
  }

  /** Every sound a layer can use, grouped: your sounds first, then packs, then built-in tones. */
  choices(): SoundChoice[] {
    const out: SoundChoice[] = [];
    const inPacks = new Set<string>();
    for (const { manifest, folder, builtIn } of this.packs.values()) {
      const group = builtIn ? `${manifest.name} (built in)` : manifest.name;
      for (const l of manifest.layers) {
        const file = joinPath(folder, l.file);
        inPacks.add(file);
        out.push({ sound: { file }, name: l.label, kind: 'file', group, suits: 'hold', builtIn });
      }
      for (const [event, files] of Object.entries(manifest.oneshots ?? {})) {
        for (const f of files ?? []) {
          const file = joinPath(folder, f);
          inPacks.add(file);
          out.push({ sound: { file }, name: `${baseName(f)} (${event})`, kind: 'file', group, suits: 'once', builtIn });
        }
      }
    }
    // SoundFonts and SFZ instruments
    for (const [path, sf] of this.soundfonts) {
      const presets = sf.presets.map((p) => p.name);
      out.push({ sound: { file: path, preset: presets[0] }, name: sf.name, kind: 'soundfont', group: path.replace(/^.*\//, ''), presets });
    }
    const sfzSamples = new Set<string>();
    for (const [path, inst] of this.sfz) {
      for (const r of inst.regions) sfzSamples.add(r.sample.toLowerCase());
      out.push({ sound: { file: path }, name: inst.name, kind: 'sfz', group: 'SFZ instruments' });
    }
    // Loose sound files (not part of a pack or an SFZ)
    for (const path of this.files.keys()) {
      if (!isAudioFile(path) || inPacks.has(path) || sfzSamples.has(path.toLowerCase())) continue;
      const folder = folderOf(path);
      out.push({ sound: { file: path }, name: baseName(path), kind: 'file', group: folder ? folder.replace(/^.*\//, '') : 'Your sounds' });
    }
    for (const tone of TONES) {
      out.push({
        sound: { tone },
        name: TONE_LABELS[tone],
        kind: 'tone',
        group: 'Built-in tones',
        suits: SUSTAINED_TONES.includes(tone) ? 'hold' : 'once',
        builtIn: true,
      });
    }
    return out;
  }

  /** The SoundFont read from a file, to list its presets. */
  soundFont(path: string): SoundFont | null {
    return this.soundfonts.get(path) ?? null;
  }

  /** Is this sound available now? Built-in tones always are; files must have been added. */
  has(sound: LayerSound): boolean {
    if ('tone' in sound) return true;
    return this.files.has(sound.file) || this.remote.has(sound.file);
  }

  /** The files a layer's sound needs, to save it with a Scene (built-in sounds left out). */
  filesOf(sound: LayerSound): Map<string, Blob> {
    const out = new Map<string, Blob>();
    if ('tone' in sound) return out;
    const own = this.files.get(sound.file);
    if (!own) return out;
    out.set(sound.file, own);
    const sfz = this.sfz.get(sound.file);
    if (sfz) {
      const byLoose = new Map([...this.files].map(([p, b]) => [p.toLowerCase(), [p, b] as const]));
      for (const r of sfz.regions) {
        const hit = byLoose.get(r.sample.toLowerCase());
        if (hit) out.set(hit[0], hit[1]);
      }
    }
    return out;
  }

  /** Suggested layers from the packs added (their default mappings and one-shots). */
  suggestions(): LayerSuggestion[] {
    const out: LayerSuggestion[] = [];
    for (const { manifest, folder } of this.packs.values()) {
      for (const m of manifest.defaultMappings) {
        const layer = manifest.layers.find((l) => l.id === m.to);
        if (!layer) continue;
        const { to: _to, enabled: _e, ...mapping } = m;
        out.push({ kind: 'signal', mapping, layer: { name: layer.label, sound: { file: joinPath(folder, layer.file) }, play: 'hold' } });
      }
      for (const [event, files] of Object.entries(manifest.oneshots ?? {})) {
        const first = files?.[0];
        if (!first) continue;
        out.push({
          kind: 'event',
          mapping: { from: event as EventName },
          layer: { name: baseName(first), sound: { file: joinPath(folder, first) }, play: 'once' },
        });
      }
    }
    return out;
  }

  /** The Sample set a layer's sound plays, made once per audio context. */
  resolve(ctx: BaseAudioContext, sound: LayerSound): Promise<SampleSet> {
    // Made tones keep their own short cache: a student trying a recipe makes many of them.
    if (recipeOf(sound)) {
      try {
        return Promise.resolve(builtInSampleSet(ctx, sound)!);
      } catch (error) {
        return Promise.reject(error as Error);
      }
    }
    let cache = this.sets.get(ctx);
    if (!cache) this.sets.set(ctx, (cache = new Map()));
    const key = 'tone' in sound ? `tone:${sound.tone}` : `file:${sound.file}#${sound.preset ?? ''}`;
    let p = cache.get(key);
    if (!p) {
      p = this.make(ctx, sound);
      cache.set(key, p);
      p.catch(() => cache!.delete(key));
    }
    return p;
  }

  private async make(ctx: BaseAudioContext, sound: LayerSound): Promise<SampleSet> {
    const builtIn = builtInSampleSet(ctx, sound);
    if (builtIn) return builtIn;
    if ('tone' in sound) throw new Error('Unknown tone.');
    const path = sound.file;
    const sf = this.soundfonts.get(path);
    if (sf) return sf.sampleSet(ctx, sound.preset ?? 0);
    const sfz = this.sfz.get(path);
    if (sfz) return sfzSampleSet(ctx, sfz, this.files);
    const blob = this.files.get(path) ?? (this.remote.has(path) ? await this.fetchRemote(path) : null);
    if (!blob) throw new Error(`The sound "${path}" is not here. Add it again (drop it on the page).`);
    if (SOUNDFONT.includes(extensionOf(path))) {
      const parsed = parseSoundFont(await blob.arrayBuffer(), path.replace(/^.*\//, ''));
      this.soundfonts.set(path, parsed);
      return parsed.sampleSet(ctx, sound.preset ?? 0);
    }
    const buffer = await decodeSound(ctx, blob, path);
    // Siblings named after notes ("kalimba C4.wav", "kalimba G4.wav") make one instrument together.
    const root = noteFromFileName(path);
    if (root !== null) {
      const stem = baseName(path).replace(/[\s_-]*[a-gA-G](?:#|b|s)?-?\d[\s_-]*$/, '');
      const siblings = [...this.files.keys()].filter(
        (p) => p !== path && folderOf(p) === folderOf(path) && isAudioFile(p) && noteFromFileName(p) !== null && baseName(p).startsWith(stem) && stem.length > 0,
      );
      if (siblings.length) {
        const others = await Promise.all(siblings.map(async (p) => ({ name: p, buffer: await decodeSound(ctx, this.files.get(p)!, p) })));
        return multiSoundSet([{ name: path, buffer }, ...others], stem.trim() || baseName(path));
      }
    }
    return singleSoundSet(buffer, path);
  }

  private async fetchRemote(path: string): Promise<Blob> {
    const url = this.remote.get(path)!;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Could not load the built-in sound "${path}" (HTTP ${response.status}).`);
    return response.blob();
  }
}
