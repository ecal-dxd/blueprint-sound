// The Simple view's Layers mode: each mapping the student creates adds its
// own sound layer (one of their sounds, a pack's sound, a SoundFont preset,
// an SFZ instrument or a built-in tone). A signal holds the sound and sets its
// volume; an event plays it once.
//
// The Scene is a normal Scene whose instrument is "layers", with the list of
// layers. Each item (mapping) drives exactly one layer: its `to` is the layer id.
//
// A layer can also have modulations: signal mappings to "<layer>.pitch",
// "<layer>.brightness", "<layer>.pan" or "<layer>.space". They are items too,
// but the page shows them inside their layer's line, not as lines.
import type { EventMapping, EventName, InstrumentId, Mapping, ReadableName, Scene } from 'blueprint-sound';
import type { Item, Kind, SceneBase, Tuning } from './items.js';
import { createBackground, crossTuning, itemId } from './items.js';
import { OUTSIDE_OFF } from './outside.js';
import {
  KEYS,
  LAYERS_ID,
  layerId,
  noteName,
  paramInput,
  parseParamInput,
  recipeKey,
  recipeOf,
  scaleNotes,
  type Layer,
  type LayerParam,
  type LayerSound,
  type LayerSuggestion,
  type Melody,
  type ScaleName,
  type SoundChoice,
  type SoundLibrary,
} from './layers-kit.js';

export type LayersBase = SceneBase & { layers: Layer[]; key?: string; scale?: ScaleName };

export const LAYERS_LABEL = 'Layers';

/** True for a Layers Scene (or its base). */
export function isLayers(scene: { instrument: unknown } | null | undefined): boolean {
  return !!scene && (scene.instrument as string) === (LAYERS_ID as string);
}

/** An empty Layers Scene. */
export function newLayersScene(name: string): Scene {
  return { format: 'blueprint-sound/scene', version: 1, name, instrument: LAYERS_ID, mappings: [], events: [], layers: [], key: 'D', scale: 'pentatonic' } as Scene;
}

export function layersOf(base: SceneBase | null): Layer[] {
  return ((base as LayersBase | null)?.layers ?? []) as Layer[];
}

export const MELODY_LABELS: Record<Melody, string> = {
  same: 'Same note',
  up: 'Up the scale',
  down: 'Down the scale',
  random: 'Random in scale',
};

/** Built-in suggestions with tones, so a new Layers Scene is never a blank page. */
export const TONE_SUGGESTIONS: LayerSuggestion[] = [
  { kind: 'signal', mapping: { from: 'calm', inRange: [0.2, 1], smoothing: 1 }, layer: { name: 'Warm pad', sound: { tone: 'pad' }, play: 'hold' } },
  { kind: 'event', mapping: { from: 'heartbeat' }, layer: { name: 'Soft thump', sound: { tone: 'thump' }, play: 'once' } },
  { kind: 'event', mapping: { from: 'breath.in' }, layer: { name: 'Bell', sound: { tone: 'bell' }, play: 'once', melody: 'up' } },
  { kind: 'signal', mapping: { from: 'breath', smoothing: 0.3 }, layer: { name: 'Airy breath', sound: { tone: 'air' }, play: 'hold' } },
];

export function soundKey(sound: LayerSound): string {
  if (!('tone' in sound)) return `file:${sound.file}${sound.preset ? `#${sound.preset}` : ''}`;
  // A tone the student made is its recipe (its `tone` is only the closest built-in one).
  const recipe = recipeOf(sound);
  return recipe ? `made:${recipeKey(recipe)}` : `tone:${sound.tone}`;
}

/** Same sound file (a SoundFont counts as one whatever its preset), or the same tone. */
export function sameSource(a: LayerSound, b: LayerSound): boolean {
  if ('tone' in a || 'tone' in b) return soundKey(a) === soundKey(b);
  return a.file === b.file;
}

/**
 * The sounds a student can choose for a new layer: the built-in tones and the
 * sounds they added. The starter pack still loads, so a Scene made with it
 * plays, but it is not offered any more.
 */
export function pickableChoices(library: SoundLibrary): SoundChoice[] {
  return library.choices().filter((c) => c.kind === 'tone' || !c.builtIn);
}

/** The suggestions not made yet: the same body part with the same sound. Only for sounds a student can choose. */
export function layerSuggestions(items: readonly Item[], layers: readonly Layer[], library: SoundLibrary): LayerSuggestion[] {
  const hidden = new Set(library.choices().filter((c) => c.builtIn && c.kind !== 'tone').map((c) => soundKey(c.sound)));
  const all = [...library.suggestions().filter((s) => !hidden.has(soundKey(s.layer.sound))), ...TONE_SUGGESTIONS];
  return all.filter(
    (s) =>
      !items.some((i) => {
        const layer = layers.find((l) => l.id === i.mapping.to);
        return i.kind === s.kind && i.mapping.from === s.mapping.from && !!layer && sameSource(layer.sound, s.layer.sound);
      }),
  );
}

/**
 * Add a layer and the mapping that drives it. The mapping plays straight
 * away, like every new mapping in the Simple view.
 */
export function addLayer(
  layers: readonly Layer[],
  kind: Kind,
  from: string,
  layer: Omit<Layer, 'id'>,
  tuning: Tuning = {},
): { layers: Layer[]; item: Item } {
  const id = layerId(layer.name, layers.map((l) => l.id));
  const full: Layer = { ...layer, id, play: kind === 'signal' ? 'hold' : 'once' };
  if (full.play === 'hold') delete full.melody;
  let item: Item;
  if (kind === 'signal') {
    // Its part of the signal is a window: outside it, the layer is silent.
    const { level: _l, direction: _d, margin: _m, ...signal } = tuning;
    item = { id: itemId(), kind, mapping: { ...signal, ...OUTSIDE_OFF, from: from as ReadableName, to: id }, on: true };
  } else {
    // An event, or a crossing: a signal with the level it crosses.
    item = { id: itemId(), kind, mapping: { from: from as EventName, ...crossTuning(from, tuning), to: id } as EventMapping, on: true };
  }
  return { layers: [...layers, full], item };
}

/** A background: a layer that holds its sound, and the item that plays it at a volume, with no data. */
export function addBackgroundLayer(
  layers: readonly Layer[],
  layer: Omit<Layer, 'id'>,
  volume: number,
  steps?: readonly string[] | null,
): { layers: Layer[]; item: Item } {
  const id = layerId(layer.name, layers.map((l) => l.id));
  const full: Layer = { ...layer, id, play: 'hold' };
  delete full.melody;
  return { layers: [...layers, full], item: createBackground(id, volume, steps) };
}

/** Drop the layers no mapping drives any more (modulations alone do not keep a layer). */
export function prune(layers: readonly Layer[], items: readonly Item[]): Layer[] {
  return layers.filter((l) => items.some((i) => i.mapping.to === l.id));
}

// ------------------------------------------------------------- modulation

/** The layer and parameter a modulation changes, or null for a layer's own mapping. */
export function modulationOf(item: Pick<Item, 'kind' | 'mapping'>): { layer: string; param: LayerParam } | null {
  return item.kind === 'signal' ? parseParamInput(item.mapping.to) : null;
}

export const isModulation = (item: Pick<Item, 'kind' | 'mapping'>) => modulationOf(item) !== null;

/** A layer's modulations, in the order of LAYER_PARAMS. */
export function modulationsOf(items: readonly Item[], layer: string): Item[] {
  return items.filter((i) => modulationOf(i)?.layer === layer);
}

/** Drop modulations whose layer is gone. */
export function pruneModulations(items: readonly Item[], layers: readonly Layer[]): Item[] {
  return items.filter((i) => {
    const mod = modulationOf(i);
    return !mod || layers.some((l) => l.id === mod.layer);
  });
}

/** How far a new modulation moves its parameter (see amountRange). */
export const AMOUNT_DEFAULTS: Record<LayerParam, number> = { pitch: 5 / 12, brightness: 0.7, pan: 0.8, space: 0.6 };

/**
 * The part of a parameter's 0–1 input a modulation moves through, from one
 * "Amount" (0–1). As the signal rises: pitch goes up from as played (amount 1
 * is an octave), brightness opens up to fully open, pan sweeps left to right
 * around the centre, space goes from dry to wet.
 */
export function amountRange(param: LayerParam, amount: number): [number, number] {
  const a = Math.min(1, Math.max(0, amount));
  const r = (x: number) => Math.round(x * 1000) / 1000;
  if (param === 'pitch') return [0.5, r(0.5 + a / 2)];
  if (param === 'brightness') return [r(1 - a), 1];
  if (param === 'pan') return [r(0.5 - a / 2), r(0.5 + a / 2)];
  return [0, r(a)];
}

/** The "Amount" of a modulation, from its outRange (amountRange's inverse). */
export function amountOf(param: LayerParam, outRange: [number, number] | undefined): number {
  const [lo, hi] = outRange ?? [0, 1];
  const a = param === 'pitch' ? (hi - 0.5) * 2 : param === 'brightness' ? 1 - lo : param === 'pan' ? hi - lo : hi;
  return Math.min(1, Math.max(0, a));
}

/** What an amount means, in a few words: "+5 semitones", "70%". */
export function amountText(param: LayerParam, amount: number): string {
  if (param === 'pitch') {
    const st = Math.round(amount * 12);
    return st === 0 ? 'Off' : `+${st} semitone${st > 1 ? 's' : ''}`;
  }
  return amount <= 0 ? 'Off' : `${Math.round(amount * 100)}%`;
}

/** A new modulation of a layer, driven by `from`, with the parent's part and smoothing. */
export function newModulation(layer: string, param: LayerParam, from: ReadableName, parent?: Mapping): Item {
  const mapping: Mapping = { from, to: paramInput(layer, param), outRange: amountRange(param, AMOUNT_DEFAULTS[param]) };
  if (parent?.from === from && parent.inRange) mapping.inRange = parent.inRange;
  mapping.smoothing = parent?.from === from && parent.smoothing !== undefined ? parent.smoothing : 0.5;
  return { id: itemId(), kind: 'signal', mapping, on: true };
}

/** A layer's name from the sound chosen: "Rain", "Grand Piano", "Bell". */
export function layerName(choice: SoundChoice, preset?: string): string {
  if (choice.kind === 'soundfont') return preset ?? choice.presets?.[0] ?? choice.name;
  return choice.name.replace(/\s*\((?:[a-z.]+)\)$/i, '');
}

/** Notes a layer can be set to, for a menu: two octaves under to two over D4, scale notes first. */
export function noteOptions(key: string | undefined, scale: ScaleName | undefined): { value: number; label: string; inScale: boolean }[] {
  const inScale = new Set(scaleNotes(key, scale));
  const out = [];
  for (let n = 86; n >= 26; n--) out.push({ value: n, label: noteName(n), inScale: inScale.has(n) });
  return out;
}

export { KEYS };
export type { InstrumentId };
