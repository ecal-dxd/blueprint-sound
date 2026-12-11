// The Simple view's Layers mode: each mapping the student creates adds its
// own sound layer (one of their sounds, a pack's sound, a SoundFont preset,
// an SFZ instrument or a built-in tone). A signal holds the sound and sets its
// volume; an event plays it once.
//
// The Scene is a normal Scene whose instrument is "layers", with the list of
// layers. Each item (mapping) drives exactly one layer: its `to` is the layer id.
import type { EventMapping, EventName, InstrumentId, Mapping, ReadableName, Scene } from 'blueprint-sound';
import type { Item, Kind, SceneBase } from './items.js';
import { itemId } from './items.js';
import { OUTSIDE_OFF } from './outside.js';
import {
  KEYS,
  LAYERS_ID,
  layerId,
  noteName,
  scaleNotes,
  type Layer,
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
  return 'tone' in sound ? `tone:${sound.tone}` : `file:${sound.file}${sound.preset ? `#${sound.preset}` : ''}`;
}

/** Same sound file (a SoundFont counts as one whatever its preset). */
export function sameSource(a: LayerSound, b: LayerSound): boolean {
  if ('tone' in a || 'tone' in b) return 'tone' in a && 'tone' in b && a.tone === b.tone;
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
  tuning: Partial<Omit<Mapping, 'from' | 'to'>> = {},
): { layers: Layer[]; item: Item } {
  const id = layerId(layer.name, layers.map((l) => l.id));
  const full: Layer = { ...layer, id, play: kind === 'signal' ? 'hold' : 'once' };
  if (full.play === 'hold') delete full.melody;
  const item: Item =
    kind === 'signal'
      ? // Its part of the signal is a window: outside it, the layer is silent.
        { id: itemId(), kind, mapping: { ...tuning, ...OUTSIDE_OFF, from: from as ReadableName, to: id }, on: true }
      : { id: itemId(), kind, mapping: { from: from as EventName, to: id } as EventMapping, on: true };
  return { layers: [...layers, full], item };
}

/** Drop the layers no mapping drives any more. */
export function prune(layers: readonly Layer[], items: readonly Item[]): Layer[] {
  return layers.filter((l) => items.some((i) => i.mapping.to === l.id));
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
