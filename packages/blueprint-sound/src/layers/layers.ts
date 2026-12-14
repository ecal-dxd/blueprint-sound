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
 * Modulation: every layer also has four inputs a signal can drive, named
 * after it: "rain.pitch" (0.5 = as played, 0 an octave down, 1 an octave up),
 * "rain.brightness" (a low-pass filter, 1 = open), "rain.pan" (0 left, 0.5
 * centre, 1 right) and "rain.space" (reverb, 0 = dry). Signal lost lets them
 * drift back to their default over about 2 seconds.
 *
 * Graph: per layer, voices → trim (gainDb) → brightness (low-pass) → pan →
 * level (hold: equal-power) → lost → dry → mix → output, and lost → space
 * send → one shared reverb → output. Pitch is a constant added to every
 * voice's detune. A mono sound gets +3 dB before the panner, which takes
 * 3 dB off a centred mono sound: so a layer sounds as loud as without one.
 */
import type {
  Instrument,
  InstrumentId,
  InstrumentInput,
  InstrumentTrigger,
  Layer,
  LayerSound,
  Melody,
  ScaleName,
  Scene,
} from '../contracts.js';
import { FILE_ROOT, type SampleSet } from './samples.js';
import { scaleNotes, snapToScale, stepInScale } from './scale.js';
import { isTone } from './tones.js';
import { closestTone, parseToneRecipe, recipeKey, recipeOf, type MadeToneSound } from './made-tones.js';
import { playNote, type Voice } from './voice.js';

// The Scene file's types live in contracts.ts; they are re-exported here for older imports.
export type { Layer, LayerSound, Melody };

/** The Layers instrument's id. */
export const LAYERS_ID = 'layers' satisfies InstrumentId;

export const MELODIES: readonly Melody[] = ['same', 'up', 'down', 'random'];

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
   * removed ones fade out. Inputs and triggers change. A Scene runner does
   * this itself from the Scene's `layers` (applyScene).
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
/** A layer that starts again (its sound or note changed) while it plays comes in this fast, whatever its fade-in. */
const RESTART_ATTACK = 0.06;

/** What a signal can change in a layer, besides its volume. */
export type LayerParam = 'pitch' | 'brightness' | 'pan' | 'space';
export const LAYER_PARAMS: readonly LayerParam[] = ['pitch', 'brightness', 'pan', 'space'];
export const LAYER_PARAM_LABELS: Record<LayerParam, string> = { pitch: 'Pitch', brightness: 'Brightness', pan: 'Pan', space: 'Space' };
/** Where each input rests when no mapping drives it. */
export const LAYER_PARAM_DEFAULTS: Record<LayerParam, number> = { pitch: 0.5, brightness: 1, pan: 0.5, space: 0 };
const PARAM_HINTS: Record<LayerParam, string> = {
  pitch: '0.5 plays as is, 0 an octave lower, 1 an octave higher.',
  brightness: '1 is open, lower values muffle it (a low-pass filter).',
  pan: '0 is left, 0.5 the centre, 1 right.',
  space: '0 is dry, 1 is far away in a large room (reverb).',
};
/** Pitch input: semitones at 0 and 1. */
const PITCH_SPAN = 12;
const BRIGHT_LOW = 180;
const BRIGHT_HIGH = 20000;
/** Butterworth: no bump at the cutoff (Web Audio's low-pass Q is in dB). */
const FILTER_Q_DB = -3.01;
const PARAM_TAU = 0.08;
const REVERB_SECONDS = 2.4;

/** The input name of a layer's parameter: "rain.pitch". */
export const paramInput = (layerId: string, param: LayerParam) => `${layerId}.${param}`;

/** Split an input name into its layer and parameter, or null for a volume input. */
export function parseParamInput(input: string): { layer: string; param: LayerParam } | null {
  const dot = input.lastIndexOf('.');
  if (dot < 1) return null;
  const param = input.slice(dot + 1) as LayerParam;
  return LAYER_PARAMS.includes(param) ? { layer: input.slice(0, dot), param } : null;
}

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

/** A layer in a fixed form, so two lists compare equal whatever their key order. */
const layerKey = (l: Layer) =>
  JSON.stringify([l.id, l.name || l.id, soundKey(l.sound), l.play, l.note ?? null, l.melody ?? null, l.length ?? null, l.gainDb ?? null]);
/** True when two layer lists play the same thing. */
export const sameLayers = (a: readonly Layer[], b: readonly Layer[]) => a.length === b.length && a.every((l, i) => layerKey(l) === layerKey(b[i]!));

const soundKey = (s: LayerSound) => {
  if (!('tone' in s)) return `file:${s.file}#${s.preset ?? ''}`;
  const recipe = recipeOf(s);
  return recipe ? `made:${recipeKey(recipe)}` : `tone:${s.tone}`;
};
/** What makes a layer need a new voice: its sound, how it plays and its note. */
const shapeKey = (l: Layer) => `${soundKey(l.sound)}|${l.play}|${l.note ?? ''}`;

interface ParamState {
  /** Last value a mapping sent (0–1). */
  value: number;
  isLost: boolean;
}

interface Running {
  layer: Layer;
  shape: string;
  set: SampleSet | null;
  trim: GainNode;
  filter: BiquadFilterNode;
  pan: StereoPannerNode | null;
  /** Cents added to every voice's detune (null where the browser has no ConstantSourceNode). */
  pitch: ConstantSourceNode | null;
  level: GainNode;
  lost: GainNode;
  dry: GainNode;
  send: GainNode;
  sendConnected: boolean;
  /** Gain that makes up for the panner's −3 dB on a mono sound. */
  comp: number;
  params: Record<LayerParam, ParamState>;
  held: Voice | null;
  notes: Voice[];
  step: number;
  last: number | null;
  isLost: boolean;
}

/**
 * The zones a hold layer plays. A tone made from a recipe always holds there
 * (its signal sets its volume). A layer that starts again while it plays (its
 * sound or note changed) comes in quickly instead of fading in again.
 */
function holding(set: SampleSet, layer: Layer, again: boolean): SampleSet {
  const recipe = recipeOf(layer.sound);
  if (!again && !(recipe && !recipe.holds)) return set;
  return {
    ...set,
    zones: set.zones.map((z) => {
      const zone = { ...z };
      if (again) zone.attack = Math.min(zone.attack ?? 0, RESTART_ATTACK);
      if (recipe) {
        zone.sustain = 1;
        delete zone.decay;
      }
      return zone;
    }),
  };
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
  const nyquist = ctx.sampleRate / 2;

  // One reverb for every layer, made the first time a layer asks for space.
  let reverb: ConvolverNode | null = null;
  function reverbInput(): AudioNode | null {
    if (reverb || typeof ctx.createConvolver !== 'function') return reverb;
    reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx, REVERB_SECONDS);
    reverb.connect(output);
    return reverb;
  }

  function describe() {
    inputs = [];
    for (const l of layers) {
      if (l.play === 'hold') inputs.push({ name: l.id, label: l.name, default: 0, description: `Volume of ${l.name}.` });
      for (const p of LAYER_PARAMS) {
        inputs.push({
          name: paramInput(l.id, p),
          label: `${l.name} · ${LAYER_PARAM_LABELS[p].toLowerCase()}`,
          default: LAYER_PARAM_DEFAULTS[p],
          description: `${LAYER_PARAM_LABELS[p]} of ${l.name}: ${PARAM_HINTS[p]}`,
        });
      }
    }
    triggers = layers.filter((l) => l.play === 'once').map((l) => ({ name: l.id, label: l.name, description: `Plays ${l.name}.` }));
  }

  /** Move one parameter of a layer to a 0–1 value. */
  function applyParam(r: Running, param: LayerParam, value: number, time: number, tau = PARAM_TAU) {
    const v = clamp01(value);
    if (param === 'pitch') {
      r.pitch?.offset.setTargetAtTime((v - 0.5) * 2 * PITCH_SPAN * 100, time, tau);
    } else if (param === 'brightness') {
      const hz = Math.min(nyquist * 0.95, BRIGHT_LOW * Math.pow(BRIGHT_HIGH / BRIGHT_LOW, v));
      r.filter.frequency.setTargetAtTime(hz, time, tau);
    } else if (param === 'pan') {
      r.pan?.pan.setTargetAtTime(v * 2 - 1, time, tau);
    } else {
      if (v > 0) {
        const input = reverbInput();
        if (input && !r.sendConnected) {
          r.send.connect(input);
          r.sendConnected = true;
        }
      }
      // Far away: more of the room, a little less of the sound itself.
      r.send.gain.setTargetAtTime(equalPower(v), time, tau);
      r.dry.gain.setTargetAtTime(1 - 0.5 * v, time, tau);
    }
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
      unplug(r);
    }, (fade * 6 + 0.1) * 1000);
  }

  function unplug(r: Running) {
    for (const n of [r.trim, r.filter, r.pan, r.level, r.lost, r.dry, r.send]) n?.disconnect();
    if (r.pitch) {
      try {
        r.pitch.stop();
      } catch {
        /* not started */
      }
      r.pitch.disconnect();
    }
  }

  /** A layer started again keeps its parameters and, for a hold layer, the volume its signal gave it. */
  type Carried = { params: Record<LayerParam, ParamState>; level: number; isLost: boolean };

  async function start(layer: Layer, again?: Carried): Promise<Running> {
    const carried = again?.params;
    const trim = ctx.createGain();
    trim.gain.value = Math.pow(10, (layer.gainDb ?? 0) / 20);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = FILTER_Q_DB;
    filter.frequency.value = Math.min(nyquist * 0.95, BRIGHT_HIGH);
    const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    let pitch: ConstantSourceNode | null = null;
    if (typeof ctx.createConstantSource === 'function') {
      pitch = ctx.createConstantSource();
      pitch.offset.value = 0;
      pitch.start();
    }
    const level = ctx.createGain();
    // A hold layer starts silent until its signal sets it, or where it was if it plays again.
    level.gain.value = layer.play === 'hold' ? (again?.level ?? 0) : 1;
    const lost = ctx.createGain();
    if (again?.isLost) lost.gain.value = 0;
    const dry = ctx.createGain();
    const send = ctx.createGain();
    send.gain.value = 0;
    trim.connect(filter);
    (pan ? filter.connect(pan) : filter).connect(level).connect(lost).connect(dry).connect(output);
    lost.connect(send);
    const params = carried ?? {
      pitch: { value: LAYER_PARAM_DEFAULTS.pitch, isLost: false },
      brightness: { value: LAYER_PARAM_DEFAULTS.brightness, isLost: false },
      pan: { value: LAYER_PARAM_DEFAULTS.pan, isLost: false },
      space: { value: LAYER_PARAM_DEFAULTS.space, isLost: false },
    };
    const r: Running = {
      layer,
      shape: shapeKey(layer),
      set: null,
      trim,
      filter,
      pan,
      pitch,
      level,
      lost,
      dry,
      send,
      sendConnected: false,
      comp: 1,
      params,
      held: null,
      notes: [],
      step: 0,
      last: null,
      isLost: again?.isLost ?? false,
    };
    // A layer started again (new sound) keeps where its parameters were.
    for (const p of LAYER_PARAMS) {
      const s = params[p];
      if (s.value !== LAYER_PARAM_DEFAULTS[p] || s.isLost) applyParam(r, p, s.isLost ? LAYER_PARAM_DEFAULTS[p] : s.value, ctx.currentTime, 0.01);
    }
    try {
      r.set = await options.resolve(layer.sound);
      problems.delete(layer.id);
      if (pan && r.set.zones.every((z) => z.buffer.numberOfChannels === 1)) {
        r.comp = Math.SQRT2;
        trim.gain.value = r.comp * Math.pow(10, (layer.gainDb ?? 0) / 20);
      }
    } catch (error) {
      problems.set(layer.id, (error as Error).message);
    }
    if (r.set && layer.play === 'hold' && !disposed) {
      r.held = playNote(ctx, holding(r.set, layer, !!again), { note: layerNote(layer, r.set), time: ctx.currentTime, forceLoop: true, detune: pitch ?? undefined }, trim);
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
    const carried = new Map<string, Carried>();
    for (const [id, r] of running) {
      const now = unique.find((l) => l.id === id);
      // A layer whose sound was missing tries again: the sound may have been added since.
      if (!now || shapeKey(now) !== r.shape || r.set === null) {
        running.delete(id);
        release(r);
        if (now) carried.set(id, { params: r.params, level: r.level.gain.value, isLost: r.isLost });
      } else {
        r.layer = now;
        r.trim.gain.setTargetAtTime(r.comp * Math.pow(10, (now.gainDb ?? 0) / 20), ctx.currentTime, 0.05);
      }
    }
    for (const layer of unique) {
      if (running.has(layer.id)) continue;
      jobs.push(
        start(layer, carried.get(layer.id)).then((r) => {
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
      if (disposed) return;
      const param = parseParamInput(input);
      if (param) {
        const r = running.get(param.layer);
        if (!r) return;
        const state = r.params[param.param];
        state.value = clamp01(value);
        // While its signal is lost, the parameter rests at its default; the value waits.
        if (!state.isLost) applyParam(r, param.param, state.value, at(time));
        return;
      }
      const r = running.get(input);
      if (!r || r.layer.play !== 'hold') return;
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
          detune: r.pitch ?? undefined,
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
      if (disposed) return;
      const param = parseParamInput(input);
      if (param) {
        const r = running.get(param.layer);
        const state = r?.params[param.param];
        if (!r || !state || state.isLost === isLost) return;
        state.isLost = isLost;
        const target = isLost ? LAYER_PARAM_DEFAULTS[param.param] : state.value;
        applyParam(r, param.param, target, at(time), isLost ? LOST_TAU : RETURN_TAU);
        return;
      }
      const r = running.get(input);
      if (!r || r.isLost === isLost) return;
      r.isLost = isLost;
      r.lost.gain.setTargetAtTime(isLost ? 0 : 1, at(time), isLost ? LOST_TAU : RETURN_TAU);
    },

    setLayers,

    setSettings(s) {
      settings = { ...settings, ...s };
      notes = scaleNotes(settings.key, settings.scale);
    },

    applyScene(scene: Scene) {
      if (disposed) return;
      instrument.setSettings({ key: scene.key, scale: scene.scale });
      const next = scene.layers ?? [];
      if (sameLayers(next, layers)) return;
      return setLayers(next);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      for (const r of running.values()) {
        r.held?.kill();
        for (const v of r.notes) v.kill();
      }
      setTimeout(() => {
        for (const r of running.values()) unplug(r);
        running.clear();
        reverb?.disconnect();
        output.disconnect();
      }, 60);
    },
  };

  await setLayers(options.layers);
  return instrument;
}

/** A soft room: two channels of noise that fade out, a little darker as they go. */
function impulse(ctx: BaseAudioContext, seconds: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.max(1, Math.round(seconds * rate));
  const buffer = ctx.createBuffer(2, length, rate);
  for (let c = 0; c < 2; c++) {
    const data = buffer.getChannelData(c);
    let seed = 0x9e3779b9 ^ (c * 0x85ebca6b);
    let low = 0;
    for (let i = 0; i < length; i++) {
      // xorshift: the same room every time, no Math.random().
      seed ^= seed << 13;
      seed ^= seed >>> 17;
      seed ^= seed << 5;
      const noise = ((seed >>> 0) / 0xffffffff) * 2 - 1;
      const t = i / length;
      // Later parts are darker: a one-pole low-pass that closes over time.
      const k = 0.6 - 0.5 * t;
      low += k * (noise - low);
      data[i] = low * Math.pow(1 - t, 2.5) * 0.35;
    }
  }
  return buffer;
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
    if (isObject(sound) && sound.recipe !== undefined && (sound.tone === undefined || isTone(sound.tone))) {
      // A tone the student made: its recipe, and the closest built-in tone (filled in when missing).
      try {
        const recipe = parseToneRecipe(sound.recipe);
        const made: MadeToneSound = { tone: isTone(sound.tone) ? sound.tone : closestTone(recipe), recipe };
        parsedSound = made;
      } catch (error) {
        problems.push(`${where}: ${(error as Error).message}`);
      }
    } else if (isObject(sound) && isTone(sound.tone)) parsedSound = { tone: sound.tone };
    else if (isObject(sound) && typeof sound.file === 'string' && sound.file.trim()) {
      parsedSound = { file: sound.file };
      if (typeof sound.preset === 'string' && sound.preset.trim()) parsedSound.preset = sound.preset;
    } else problems.push(`${where}: "sound" must be { "file": "rain.wav" }, { "file": "piano.sf2", "preset": "Piano" }, { "tone": "soft" } or { "recipe": { "character": "round" } } (found ${show(sound)}).`);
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
    .replace(/[\u0300-\u036f]/g, '') // accents, after NFD (escaped: the CDN script must stay ASCII)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  if (!/^[a-z]/.test(base)) base = `layer${base ? `-${base}` : ''}`;
  let id = base;
  for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
  return id;
}
