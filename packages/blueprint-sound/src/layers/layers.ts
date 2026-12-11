/**
 * The Layers instrument: a stack of sound layers, each driven by one mapping.
 *
 * - A `hold` layer plays all the time and its input (named after the layer)
 *   sets its volume: a signal drives it. Its sound loops.
 * - A `once` layer plays on its trigger (named after the layer): an event
 *   drives it. Pitched sounds can play the same note, walk up or down the
 *   Scene's scale, or pick a random note of it.
 *
 * Each layer's sound is a Sample set: one of your sound files, a SoundFont
 * preset, an SFZ instrument, or a built-in tone. Signal lost fades a hold
 * layer out over about 2 seconds and back in when the signal returns.
 *
 * Graph: per layer, voices → trim (gainDb) → level (hold: equal-power) → lost → mix → output.
 */
import type { Instrument, InstrumentId, InstrumentInput, InstrumentTrigger } from '../contracts.js';
import { FILE_ROOT, type SampleSet } from './samples.js';
import { type ScaleName, scaleNotes, snapToScale, stepInScale } from './scale.js';
import { isTone, type ToneName } from './tones.js';
import { playNote, type Voice } from './voice.js';

/**
 * The Layers instrument's id. It is not in `InstrumentId` yet (see the
 * contract change request in the pull request): until it is, it is cast here.
 */
export const LAYERS_ID = 'layers' as unknown as InstrumentId;

/** Where a layer's sound comes from. Paths are those of the files you added (or of a Scene's sounds/ folder). */
export type LayerSound =
  /** A built-in tone. */
  | { tone: ToneName }
  /** A sound file (WAV, MP3…), an SFZ instrument (.sfz), or a SoundFont (.sf2/.sf3) with the name of one of its presets. */
  | { file: string; preset?: string };

export type Melody = 'same' | 'up' | 'down' | 'random';
export const MELODIES: readonly Melody[] = ['same', 'up', 'down', 'random'];

/** One layer of a Layers Scene. */
export interface Layer {
  /** The name of its input (hold) or trigger (once). Short, lower case, no spaces. */
  id: string;
  /** Shown to students: "Rain", "Piano". */
  name: string;
  sound: LayerSound;
  /** `hold`: plays all the time, its input sets the volume. `once`: plays on its trigger. */
  play: 'hold' | 'once';
  /** The note it plays (MIDI, 62 is D4). Default: the sound as recorded (sound files), else 62. */
  note?: number;
  /** Once layers: which note each trigger plays. Default 'same'. */
  melody?: Melody;
  /** Once layers: seconds before the note is let go. Default: the whole sound (4 s for sounds that loop). */
  length?: number;
  /** Trim in dB. Default 0. */
  gainDb?: number;
}

export interface LayersSettings {
  /** The key for melodies, e.g. "D". Default "D". */
  key?: string;
  /** Default 'pentatonic'. */
  scale?: ScaleName;
}

export interface LayersOptions extends LayersSettings {
  layers: Layer[];
  /** Finds the Sample set of a layer's sound (a SoundLibrary's resolve()). */
  resolve: (sound: LayerSound) => Promise<SampleSet>;
}

export interface LayersInstrument extends Instrument {
  readonly layers: readonly Layer[];
  /** Layers whose sound could not load, with the reason. */
  readonly problems: ReadonlyMap<string, string>;
  /**
   * Replace the layers. Unchanged layers keep playing, new ones start,
   * removed ones fade out. Inputs and triggers change: run the Scene again after.
   */
  setLayers(layers: Layer[]): Promise<void>;
  setSettings(settings: LayersSettings): void;
}

/** Output trim: a few layers at full volume stay under the master limiter. */
export const OUTPUT_GAIN = 0.4;
const LEVEL_TAU = 0.15;
const LOST_TAU = 0.5;
const RETURN_TAU = 0.4;
/** At most this many notes per once layer (phones). */
const MAX_NOTES = 6;
/** Once layers whose sound loops are let go after this long by default. */
const LOOPED_LENGTH = 4;
const RANDOM_SPAN = 5;
const UP_STEPS = 8;

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
/** Equal-power fade: half way (0.5) is −3 dB. */
export const equalPower = (x: number) => Math.sin((clamp01(x) * Math.PI) / 2);

/** The note a layer plays when nothing moves it. */
export function layerNote(layer: Layer, set?: SampleSet | null): number {
  if (typeof layer.note === 'number' && Number.isFinite(layer.note)) return Math.min(127, Math.max(0, Math.round(layer.note)));
  if ('tone' in layer.sound) return layer.sound.tone === 'thump' ? 38 : 62;
  if (set?.source === 'file') return set.zones[0]?.root ?? FILE_ROOT;
  return 62;
}

const soundKey = (s: LayerSound) => ('tone' in s ? `tone:${s.tone}` : `file:${s.file}#${s.preset ?? ''}`);
/** What makes a layer need a new voice: its sound, how it plays and its note. */
const shapeKey = (l: Layer) => `${soundKey(l.sound)}|${l.play}|${l.note ?? ''}`;

interface Running {
  layer: Layer;
  shape: string;
  set: SampleSet | null;
  trim: GainNode;
  level: GainNode;
  lost: GainNode;
  held: Voice | null;
  notes: Voice[];
  step: number;
  last: number | null;
  isLost: boolean;
}

/** Make a Layers instrument. It works with an OfflineAudioContext too. */
export async function createLayers(ctx: BaseAudioContext, options: LayersOptions): Promise<LayersInstrument> {
  const output = ctx.createGain();
  output.gain.value = OUTPUT_GAIN;
  const running = new Map<string, Running>();
  const problems = new Map<string, string>();
  let settings: LayersSettings = { key: options.key, scale: options.scale };
  let notes = scaleNotes(settings.key, settings.scale);
  let layers: Layer[] = [];
  let inputs: InstrumentInput[] = [];
  let triggers: InstrumentTrigger[] = [];
  let disposed = false;
  const at = (time?: number) => Math.max(ctx.currentTime, time ?? ctx.currentTime);

  function describe() {
    inputs = layers
      .filter((l) => l.play === 'hold')
      .map((l) => ({ name: l.id, label: l.name, default: 0, description: `Volume of ${l.name}.` }));
    triggers = layers.filter((l) => l.play === 'once').map((l) => ({ name: l.id, label: l.name, description: `Plays ${l.name}.` }));
  }

  function release(r: Running, fade = 0.05) {
    const t = ctx.currentTime;
    r.held?.stop(t);
    for (const v of r.notes) v.stop(t);
    r.lost.gain.cancelScheduledValues(t);
    r.lost.gain.setTargetAtTime(0, t, fade);
    setTimeout(() => {
      r.held?.kill();
      for (const v of r.notes) v.kill();
      for (const n of [r.trim, r.level, r.lost]) n.disconnect();
    }, (fade * 6 + 0.1) * 1000);
  }

  async function start(layer: Layer): Promise<Running> {
    const trim = ctx.createGain();
    trim.gain.value = Math.pow(10, (layer.gainDb ?? 0) / 20);
    const level = ctx.createGain();
    level.gain.value = layer.play === 'hold' ? 0 : 1;
    const lost = ctx.createGain();
    trim.connect(level).connect(lost).connect(output);
    const r: Running = { layer, shape: shapeKey(layer), set: null, trim, level, lost, held: null, notes: [], step: 0, last: null, isLost: false };
    try {
      r.set = await options.resolve(layer.sound);
      problems.delete(layer.id);
    } catch (error) {
      problems.set(layer.id, (error as Error).message);
    }
    if (r.set && layer.play === 'hold' && !disposed) {
      r.held = playNote(ctx, r.set, { note: layerNote(layer, r.set), time: ctx.currentTime, forceLoop: true }, trim);
    }
    return r;
  }

  function nextNote(r: Running): number {
    const base = layerNote(r.layer, r.set);
    const melody = r.layer.melody ?? 'same';
    if (melody === 'same') return base;
    const from = snapToScale(base, notes);
    if (melody === 'random') {
      let n = from;
      for (let tries = 0; tries < 4 && (n === r.last || tries === 0); tries++) {
        n = stepInScale(from, Math.floor(Math.random() * (2 * RANDOM_SPAN + 1)) - RANDOM_SPAN, notes);
      }
      return n;
    }
    const k = r.step % UP_STEPS;
    r.step++;
    return stepInScale(from, melody === 'up' ? k : -k, notes);
  }

  async function setLayers(next: Layer[]): Promise<void> {
    if (disposed) return;
    const seen = new Set<string>();
    const unique = next.filter((l) => !seen.has(l.id) && seen.add(l.id));
    const jobs: Promise<void>[] = [];
    for (const [id, r] of running) {
      const now = unique.find((l) => l.id === id);
      // A layer whose sound was missing tries again: the sound may have been added since.
      if (!now || shapeKey(now) !== r.shape || r.set === null) {
        running.delete(id);
        release(r);
      } else {
        r.layer = now;
        r.trim.gain.setTargetAtTime(Math.pow(10, (now.gainDb ?? 0) / 20), ctx.currentTime, 0.05);
      }
    }
    for (const layer of unique) {
      if (running.has(layer.id)) continue;
      jobs.push(
        start(layer).then((r) => {
          if (disposed || layers.find((l) => l.id === layer.id && shapeKey(l) === r.shape) === undefined || running.has(layer.id)) {
            release(r, 0.01);
            return;
          }
          running.set(layer.id, r);
        }),
      );
    }
    for (const id of [...problems.keys()]) if (!unique.some((l) => l.id === id)) problems.delete(id);
    layers = unique.map((l) => ({ ...l }));
    describe();
    await Promise.all(jobs);
  }

  const instrument: LayersInstrument = {
    id: LAYERS_ID,
    label: 'Layers',
    get inputs() {
      return inputs;
    },
    get triggers() {
      return triggers;
    },
    get layers() {
      return layers;
    },
    problems,
    output,

    set(input, value, time) {
      const r = running.get(input);
      if (disposed || !r || r.layer.play !== 'hold') return;
      r.level.gain.setTargetAtTime(equalPower(value), at(time), LEVEL_TAU);
    },

    trigger(name, time, strength = 1) {
      const r = running.get(name);
      if (disposed || !r || !r.set || r.layer.play !== 'once') return;
      const s = clamp01(strength);
      const note = nextNote(r);
      r.last = note;
      const looped = r.set.zones.some((z) => z.loop);
      const voice = playNote(
        ctx,
        r.set,
        {
          note,
          velocity: 1 + 126 * s,
          gain: 0.25 + 0.75 * s,
          time: at(time),
          length: r.layer.length ?? (looped ? LOOPED_LENGTH : undefined),
        },
        r.trim,
      );
      if (!voice) return;
      r.notes.push(voice);
      voice.onended = () => {
        r.notes = r.notes.filter((v) => v !== voice);
      };
      while (r.notes.length > MAX_NOTES) r.notes.shift()!.stop();
    },

    setLost(input, isLost, time) {
      const r = running.get(input);
      if (disposed || !r || r.isLost === isLost) return;
      r.isLost = isLost;
      r.lost.gain.setTargetAtTime(isLost ? 0 : 1, at(time), isLost ? LOST_TAU : RETURN_TAU);
    },

    setLayers,

    setSettings(s) {
      settings = { ...settings, ...s };
      notes = scaleNotes(settings.key, settings.scale);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const r of running.values()) {
        r.held?.kill();
        for (const v of r.notes) v.kill();
      }
      setTimeout(() => {
        for (const r of running.values()) for (const n of [r.trim, r.level, r.lost]) n.disconnect();
        running.clear();
        output.disconnect();
      }, 60);
    },
  };

  await setLayers(options.layers);
  return instrument;
}

// ------------------------------------------------------------- checking

const LAYER_ID = /^[a-z][a-z0-9_-]*$/;
type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const show = (v: unknown) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v));

/** Check a list of layers from a file. Throws one Error that lists every problem. */
export function parseLayers(json: unknown): Layer[] {
  if (!Array.isArray(json)) throw new Error('"layers" must be a list, like [{ "id": "rain", "name": "Rain", "sound": { "file": "rain.wav" }, "play": "hold" }].');
  const problems: string[] = [];
  const seen = new Set<string>();
  const out: Layer[] = [];
  json.forEach((raw, i) => {
    const where = `Layer ${i + 1}`;
    if (!isObject(raw)) {
      problems.push(`${where} must be an object with "id", "sound" and "play".`);
      return;
    }
    const before = problems.length;
    const id = raw.id;
    if (typeof id !== 'string' || !LAYER_ID.test(id)) problems.push(`${where}: "id" must be a short lower-case name without spaces, like "rain" (found ${show(id)}).`);
    else if (seen.has(id)) problems.push(`${where}: the id '${id}' is used twice.`);
    const sound = raw.sound;
    let parsedSound: LayerSound | null = null;
    if (isObject(sound) && isTone(sound.tone)) parsedSound = { tone: sound.tone };
    else if (isObject(sound) && typeof sound.file === 'string' && sound.file.trim()) {
      parsedSound = { file: sound.file };
      if (typeof sound.preset === 'string' && sound.preset.trim()) parsedSound.preset = sound.preset;
    } else problems.push(`${where}: "sound" must be { "file": "rain.wav" }, { "file": "piano.sf2", "preset": "Piano" } or { "tone": "soft" } (found ${show(sound)}).`);
    if (raw.play !== 'hold' && raw.play !== 'once') problems.push(`${where}: "play" must be "hold" (a signal sets its volume) or "once" (an event plays it). Found ${show(raw.play)}.`);
    if (raw.note !== undefined && (typeof raw.note !== 'number' || !Number.isFinite(raw.note) || raw.note < 0 || raw.note > 127)) {
      problems.push(`${where}: "note" must be a MIDI note from 0 to 127 (62 is D4). Found ${show(raw.note)}.`);
    }
    if (raw.melody !== undefined && !(MELODIES as readonly unknown[]).includes(raw.melody)) problems.push(`${where}: "melody" must be one of ${MELODIES.join(', ')}.`);
    if (raw.length !== undefined && (typeof raw.length !== 'number' || !(raw.length > 0))) problems.push(`${where}: "length" must be a number of seconds above 0.`);
    if (raw.gainDb !== undefined && (typeof raw.gainDb !== 'number' || raw.gainDb < -60 || raw.gainDb > 24)) problems.push(`${where}: "gainDb" must be between -60 and 24.`);
    if (problems.length !== before || !parsedSound) return;
    seen.add(id as string);
    const layer: Layer = { id: id as string, name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : (id as string), sound: parsedSound, play: raw.play as Layer['play'] };
    if (typeof raw.note === 'number') layer.note = Math.round(raw.note);
    if (raw.melody !== undefined) layer.melody = raw.melody as Melody;
    if (typeof raw.length === 'number') layer.length = raw.length;
    if (typeof raw.gainDb === 'number') layer.gainDb = raw.gainDb;
    out.push(layer);
  });
  if (problems.length === 1) throw new Error(problems[0]);
  if (problems.length > 1) throw new Error(`The layers have ${problems.length} problems:\n- ${problems.join('\n- ')}`);
  return out;
}

/** A layer id that is not taken yet: "rain", "rain-2"… */
export function layerId(name: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  let base = name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  if (!/^[a-z]/.test(base)) base = `layer${base ? `-${base}` : ''}`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}
