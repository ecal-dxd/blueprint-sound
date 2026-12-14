// The Simple view's model. The student creates mappings one by one; each new
// one plays straight away. A mapping can be muted (kept, but silent) or removed.
//
// It is stored as a normal Scene: a muted mapping is saved with
// `enabled: false`, so the same file plays with loadScene() and play() in a
// student's own page, where that mapping stays off.
import type {
  Background,
  EventMapping,
  EventName,
  InstrumentDefinition,
  InstrumentId,
  Mapping,
  ReadableName,
  Scene,
} from 'blueprint-sound';
import { backgroundOf, crossOf, EVENTS, withBackground } from 'blueprint-sound';
import { crossWords } from './crossing.js';

/** Which part of the body a signal or an event comes from. The background shader draws one touch per family. */
export type Family = 'breath' | 'heart' | 'brain' | 'skin' | 'state';

export const FAMILIES: Family[] = ['breath', 'heart', 'brain', 'skin', 'state'];

export const FAMILY_LABELS: Record<Family, string> = {
  breath: 'Breath',
  heart: 'Heart',
  brain: 'Brain (EEG)',
  skin: 'Skin (EDA)',
  state: 'State',
};

export interface BodyChoice<N extends string = ReadableName | EventName> {
  name: N;
  /** Short and plain, used in mapping names: "Calm → Mood". */
  label: string;
  /** A few words on what it is. */
  hint: string;
  family: Family;
  /** Shown under "More" so the first list stays short. */
  more?: boolean;
}

/** Signals, in the order the Simple view lists them. */
export const BODY_SIGNALS: BodyChoice<ReadableName>[] = [
  { name: 'breath', label: 'Breath', hint: 'lungs empty to full', family: 'breath' },
  { name: 'breath.rate', label: 'Breathing speed', hint: 'breaths per minute', family: 'breath', more: true },
  { name: 'breath.phase', label: 'Breath cycle', hint: 'where you are inside one breath', family: 'breath', more: true },
  { name: 'bpm', label: 'Heart rate', hint: 'beats per minute', family: 'heart' },
  { name: 'coherence', label: 'Coherence', hint: 'heart and breath in step', family: 'heart' },
  { name: 'rmssd', label: 'Heart variability', hint: 'how much the beat changes', family: 'heart', more: true },
  { name: 'heart.phase', label: 'Heartbeat cycle', hint: 'where you are inside one beat', family: 'heart', more: true },
  { name: 'alpha', label: 'Alpha', hint: 'brain, relaxed', family: 'brain' },
  { name: 'theta', label: 'Theta', hint: 'brain, drowsy', family: 'brain' },
  { name: 'beta', label: 'Beta', hint: 'brain, busy thinking', family: 'brain' },
  { name: 'delta', label: 'Delta', hint: 'brain, deep sleep', family: 'brain', more: true },
  { name: 'smr', label: 'SMR', hint: 'brain, still and alert', family: 'brain', more: true },
  { name: 'gamma', label: 'Gamma', hint: 'brain, fastest band', family: 'brain', more: true },
  { name: 'eda.phasic', label: 'Skin bursts', hint: 'quick sweat responses', family: 'skin' },
  { name: 'eda.tonic', label: 'Skin level', hint: 'slow sweat level', family: 'skin', more: true },
  { name: 'calm', label: 'Calm', hint: 'how calm the body is', family: 'state' },
  { name: 'focus', label: 'Focus', hint: 'activation, not concentration', family: 'state' },
];

/** Events (moments), in the order the Simple view lists them. */
export const BODY_EVENTS: BodyChoice<EventName>[] = [
  { name: 'heartbeat', label: 'Heartbeat', hint: 'every beat', family: 'heart' },
  { name: 'breath.in', label: 'Breath in', hint: 'the inhale starts', family: 'breath' },
  { name: 'breath.out', label: 'Breath out', hint: 'the exhale starts', family: 'breath' },
  { name: 'eda.burst', label: 'Skin burst', hint: 'a sweat response starts', family: 'skin' },
  { name: 'state.change', label: 'State change', hint: 'the body changes state', family: 'state' },
  { name: 'stage.change', label: 'Stage change', hint: "SimData's stage changes", family: 'state', more: true },
  { name: 'artifact.on', label: 'Artifact starts', hint: 'a sensor glitch starts', family: 'state', more: true },
  { name: 'artifact.off', label: 'Artifact ends', hint: 'the glitch ends', family: 'state', more: true },
];

const BODY = new Map<string, BodyChoice>([...BODY_SIGNALS, ...BODY_EVENTS].map((c) => [c.name, c]));

export function bodyChoice(name: string): BodyChoice | undefined {
  return BODY.get(name);
}

export function familyOf(name: string): Family {
  return BODY.get(name)?.family ?? 'state';
}

/**
 * What a new mapping is set to, besides its body part and sound: a signal's
 * Contrast, or a crossing's level and direction (an event mapping whose
 * `from` is a signal fires each time that signal crosses its level).
 */
export type Tuning = Partial<Omit<Mapping, 'from' | 'to' | 'enabled'>> & Partial<Pick<EventMapping, 'level' | 'direction' | 'margin'>>;

/** The fields of a tuning an event mapping from `from` keeps: a crossing's level and direction. Nothing for a plain event. */
export function crossTuning(from: string, tuning: Tuning | undefined): Pick<EventMapping, 'level' | 'direction' | 'margin'> {
  const out: Pick<EventMapping, 'level' | 'direction' | 'margin'> = {};
  if ((EVENTS as readonly string[]).includes(from)) return out;
  if (tuning?.level !== undefined) out.level = tuning.level;
  if (tuning?.direction !== undefined) out.direction = tuning.direction;
  if (tuning?.margin !== undefined) out.margin = tuning.margin;
  return out;
}

/**
 * A mapping in the Simple view. `on` false = muted: kept in the Scene, silent.
 * A background is a sound that plays with no data (the Scene's `background`).
 */
export type Item =
  | { id: string; kind: 'signal'; mapping: Mapping; on: boolean }
  | { id: string; kind: 'event'; mapping: EventMapping; on: boolean }
  | { id: string; kind: 'background'; mapping: Background; on: boolean };

/** The kinds of mapping New mapping makes from the body (a background is made apart). */
export type Kind = 'signal' | 'event';

/** A mapping from the body: a signal or an event (not a background). */
export type MappingItem = Extract<Item, { kind: Kind }>;

export const isMappingItem = (item: Pick<Item, 'kind'>): item is MappingItem => item.kind !== 'background';

let uid = 0;
export function itemId(): string {
  return `item-${++uid}`;
}

/** The parts of a Scene that are not mappings: name, instrument, level, pack. */
export type SceneBase = Omit<Scene, 'mappings' | 'events'>;

export function newScene(instrument: InstrumentId, name: string, pack?: string): Scene {
  const scene: Scene = { format: 'blueprint-sound/scene', version: 1, name, instrument, mappings: [], events: [] };
  if (pack) scene.pack = pack;
  return scene;
}

export function baseOf(scene: Scene): SceneBase {
  // Background sounds are items too, so they are not part of the base.
  const { mappings: _m, events: _e, ...base } = withBackground(scene, []);
  return base;
}

/** A Scene's mappings as items: `enabled: false` means muted. */
export function itemsFromScene(scene: Scene): Item[] {
  const signals: Item[] = scene.mappings.map((m) => {
    const { enabled, ...mapping } = m;
    return { id: itemId(), kind: 'signal', mapping, on: enabled !== false };
  });
  const events: Item[] = scene.events.map((e) => {
    const { enabled, ...mapping } = e;
    return { id: itemId(), kind: 'event', mapping, on: enabled !== false };
  });
  const background: Item[] = backgroundOf(scene).map((b) => {
    const { enabled, ...mapping } = b;
    return { id: itemId(), kind: 'background', mapping, on: enabled !== false };
  });
  return [...signals, ...events, ...background];
}

/** The Scene the engine runs and the file saves: every item, the muted ones switched off. */
export function sceneFromItems(base: SceneBase, items: readonly Item[]): Scene {
  const mappings: Mapping[] = [];
  const events: EventMapping[] = [];
  const background: Background[] = [];
  for (const item of items) {
    if (item.kind === 'signal') mappings.push(item.on ? { ...item.mapping } : { ...item.mapping, enabled: false });
    else if (item.kind === 'event') events.push(item.on ? { ...item.mapping } : { ...item.mapping, enabled: false });
    else background.push(item.on ? { ...item.mapping } : { ...item.mapping, enabled: false });
  }
  return withBackground({ ...base, mappings, events }, background);
}

/** True when at least one mapping plays: an empty (or all muted) Scene is silent. */
export function hasSound(items: readonly Item[]): boolean {
  return items.some((i) => i.on);
}

/** The body families the Scene tracks now (muted mappings left out), for the background. */
export function trackedFamilies(items: readonly Item[]): Set<Family> {
  return new Set(items.filter((i) => i.on && isMappingItem(i)).map((i) => familyOf((i as MappingItem).mapping.from)));
}

export interface SoundLabels {
  /** Input and trigger names → their labels on the running instrument. */
  inputs: ReadonlyMap<string, string>;
  triggers: ReadonlyMap<string, string>;
}

/**
 * The name a student gave a mapping, if any. Saved as the mapping's `name`
 * (PR #20 adds it to the contract; until then the Scene reader keeps it as an
 * extra field, so it already survives Save and Upload).
 */
export function ownName(mapping: Item['mapping']): string | undefined {
  const name = (mapping as { name?: unknown }).name;
  return typeof name === 'string' && name.trim() ? name.trim() : undefined;
}

/** The mapping's name: the one a student gave it, or "Calm → Mood". */
export function itemName(item: Pick<Item, 'kind' | 'mapping'>, labels: SoundLabels): string {
  return ownName(item.mapping) ?? madeName(item, labels);
}

/**
 * "Calm → Mood", "Breath out → Next chord": made from the body part and the
 * sound. A crossing says its level: "Calm over 70% → Bell".
 */
export function madeName(item: Pick<Item, 'kind' | 'mapping'>, labels: SoundLabels): string {
  const map = item.kind === 'event' ? labels.triggers : labels.inputs;
  const to = map.get(item.mapping.to) ?? item.mapping.to;
  return item.kind === 'background' ? `${BACKGROUND_LABEL}: ${to}` : `${bodyName(item)} → ${to}`;
}

/** What a background is called, in names and in New mapping. */
export const BACKGROUND_LABEL = 'Background';

/** The body side of a mapping's name: "Calm", "Heartbeat", "Calm over 70%". A background has none. */
export function bodyName(item: Pick<Item, 'kind' | 'mapping'>): string {
  if (!('from' in item.mapping)) return BACKGROUND_LABEL;
  const from = bodyChoice(item.mapping.from)?.label ?? item.mapping.from;
  const crossing = item.kind === 'event' && crossOf(item.mapping as EventMapping);
  return crossing ? `${from} ${crossWords(item.mapping as EventMapping)}` : from;
}

/** Two mappings are the same when they connect the same body part (and level) to the same sound part. */
export function samePair(a: Pick<Item, 'kind' | 'mapping'>, b: Pick<Item, 'kind' | 'mapping'>): boolean {
  if (a.kind !== b.kind || a.mapping.to !== b.mapping.to) return false;
  if (!('from' in a.mapping) || !('from' in b.mapping)) return true;
  if (a.mapping.from !== b.mapping.from) return false;
  if (a.kind !== 'event') return true;
  const x = a.mapping as EventMapping;
  const y = b.mapping as EventMapping;
  return x.level === y.level && (x.direction ?? 'up') === (y.direction ?? 'up');
}

export type Suggestion = Pick<MappingItem, 'kind' | 'mapping'>;

/**
 * Recommendations for this instrument: the mappings of its own default Scene,
 * in its order, without those the student already made.
 */
export function suggestions(defaultScene: Scene, items: readonly Item[]): Suggestion[] {
  const all: Suggestion[] = [
    ...defaultScene.mappings.map((m): Suggestion => {
      const { enabled: _e, ...mapping } = m;
      return { kind: 'signal', mapping };
    }),
    ...defaultScene.events.map((e): Suggestion => {
      const { enabled: _e, ...mapping } = e;
      return { kind: 'event', mapping };
    }),
  ];
  return all.filter((s) => !items.some((i) => samePair(i, s)));
}

/** Body parts to mark "Suggested" in the creator: they appear in a recommendation. */
export function suggestedBody(defaultScene: Scene, items: readonly Item[], kind: Kind): Set<string> {
  return new Set(suggestions(defaultScene, items).filter((s) => s.kind === kind).map((s) => s.mapping.from));
}

/**
 * Sound parts to mark "Suggested" once a body part is chosen: the instrument's
 * own pairing for it, or else the parts that nothing drives yet.
 */
export function suggestedSound(
  defaultScene: Scene,
  items: readonly Item[],
  kind: Kind,
  from: string,
  available: readonly string[],
): Set<string> {
  const paired = suggestions(defaultScene, items)
    .filter((s) => s.kind === kind && s.mapping.from === from)
    .map((s) => s.mapping.to)
    .filter((to) => available.includes(to));
  if (paired.length) return new Set(paired);
  // A background plays an input too, so it is not free for a new signal.
  const used = new Set(items.filter((i) => i.kind === kind || (kind === 'signal' && i.kind === 'background')).map((i) => i.mapping.to));
  return new Set(available.filter((to) => !used.has(to)));
}

/**
 * A new mapping, playing. A recommendation keeps the instrument's own range
 * and smoothing, so it sounds as its designer meant.
 */
export function createItem(kind: Kind, from: string, to: string, defaultScene?: Scene, tuning?: Tuning): Item {
  if (kind === 'signal') {
    const tuned = defaultScene?.mappings.find((m) => m.from === from && m.to === to);
    const { enabled: _e, ...rest } = tuned ?? { from: from as ReadableName, to };
    return { id: itemId(), kind, mapping: { ...rest, from: from as ReadableName, to }, on: true };
  }
  // A crossing keeps its level and direction.
  return { id: itemId(), kind: 'event', mapping: { from: from as EventName, ...crossTuning(from, tuning), to }, on: true };
}

/** A new background: the sound part `to`, at a volume, with no data. */
export function createBackground(to: string, volume: number, steps?: readonly string[] | null): Item {
  return { id: itemId(), kind: 'background', mapping: { to, volume, ...(steps && steps.length ? { steps: [...steps] } : {}) }, on: true };
}

/** The default Scene that recommendations come from. The Drone Pack's comes from its pack. */
export function recommendedScene(def: InstrumentDefinition, packScene: Scene | null): Scene {
  return packScene && packScene.mappings.length ? packScene : def.defaultScene;
}
