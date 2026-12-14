// Ticket T05: check scene files and write them back as readable JSON.
import { DERIVED, EVENTS, SIGNALS } from '../contracts.js';
import type { CrossDirection, Curve, EventMapping, EventName, InstrumentId, Mapping, Outside, ReadableName, ScaleName, Scene } from '../contracts.js';
import { CROSS_DIRECTIONS } from '../core/cross.js';
import { INSTRUMENT_IDS } from '../instruments/index.js';
import { parseLayers } from '../layers/layers.js';
import { SCALE_NAMES } from '../layers/scale.js';
import { CURVES, OUTSIDES } from './mapping.js';
import { checkSteps, parseBackground } from './background.js';

export const SCENE_FORMAT = 'blueprint-sound/scene';

const READABLE: readonly string[] = [...SIGNALS, ...DERIVED];

/** SimData's own field names, and other words students try, pointing to the toolkit's name. */
const ALIASES: Record<string, string> = {
  respiration: 'breath',
  breathing: 'breath',
  heart: 'bpm',
  hr: 'bpm',
  heartrate: 'bpm',
  heart_rate: 'bpm',
  calm_index: 'calm',
  focus_index: 'focus',
  tonic: 'eda.tonic',
  phasic: 'eda.phasic',
  eda: 'eda.tonic',
  beat: 'heartbeat',
  inhale: 'breath.in',
  exhale: 'breath.out',
};

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Optional fields: absent, undefined and null all mean "use the default". */
const given = (v: unknown): boolean => v !== undefined && v !== null;
const quote = (v: unknown): string => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v) ?? String(v));

function distance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const next = Math.min(row[j]! + 1, row[j - 1]! + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row[j]!;
      row[j] = next;
    }
  }
  return row[b.length]!;
}

/** The closest valid name, for "Did you mean …?", or null. */
function suggest(input: unknown, names: readonly string[]): string | null {
  if (typeof input !== 'string' || input === '') return null;
  const s = input.trim().toLowerCase();
  const alias = ALIASES[s];
  if (alias && names.includes(alias)) return alias;
  const exact = names.find((n) => n.toLowerCase() === s);
  if (exact) return exact;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const n of names) {
    const d = distance(s, n.toLowerCase());
    if (d < bestScore) {
      bestScore = d;
      best = n;
    }
  }
  if (best && bestScore <= Math.max(1, Math.floor(s.length / 3))) return best;
  return names.find((n) => n.startsWith(s) || s.startsWith(n)) ?? null;
}

/** "Mapping 3 reads 'hart', which is not a signal. Did you mean …? Signals are: …" */
function notOneOf(what: string, value: unknown, kind: string, names: readonly string[], missing: string): Error {
  const list = `${capitalise(kind.replace(/^an? /, ''))}s are: ${names.join(', ')}.`;
  if (!given(value) || value === '') return new Error(`${missing} ${list}`);
  const guess = suggest(value, names);
  const hint = guess ? ` Did you mean '${guess}'?` : '';
  return new Error(`${what} ${quote(value)}, which is not ${kind}.${hint} ${list}`);
}

const capitalise = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function checkRange(value: unknown, where: string, field: string): [number, number] {
  const ok =
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= 1);
  if (!ok) {
    throw new Error(`${where}: "${field}" must be two numbers between 0 and 1, like [0.2, 0.8]. It is ${quote(value)}.`);
  }
  return [value[0] as number, value[1] as number];
}

function checkBoolean(value: unknown, where: string, field: string): boolean {
  if (typeof value !== 'boolean') throw new Error(`${where}: "${field}" must be true or false. It is ${quote(value)}.`);
  return value;
}

function extras(raw: Obj, known: readonly string[]): Obj {
  const out: Obj = {};
  for (const key of Object.keys(raw)) if (!known.includes(key) && raw[key] !== undefined) out[key] = raw[key];
  return out;
}

function checkName(value: unknown, where: string): string {
  if (typeof value !== 'string') throw new Error(`${where}: "name" must be text, like "Rain on calm". It is ${quote(value)}.`);
  return value;
}

const MAPPING_KEYS = ['name', 'from', 'to', 'inRange', 'outside', 'outRange', 'curve', 'invert', 'contrast', 'smoothing', 'enabled'] as const;
const EVENT_KEYS = ['name', 'from', 'level', 'direction', 'margin', 'to', 'enabled'] as const;
/** The fields only a crossing (an event mapping from a signal) has. */
const CROSS_KEYS = ['level', 'direction', 'margin'] as const;
const CROSS_EXAMPLE = '{ "from": "calm", "level": 0.7, "to": "bell" }';
const SCENE_KEYS = ['format', 'version', 'name', 'instrument', 'volume', 'pack', 'key', 'scale', 'layers', 'mappings', 'events'] as const;

function parseMapping(raw: unknown, index: number): Mapping {
  const where = `Mapping ${index + 1}`;
  if (!isObject(raw)) throw new Error(`${where} must be an object, like { "from": "breath", "to": "swell" }.`);
  if (typeof raw.from !== 'string' || !READABLE.includes(raw.from)) {
    throw notOneOf(`${where} reads`, raw.from, 'a signal', READABLE, `${where} has no "from": give the signal it reads.`);
  }
  if (typeof raw.to !== 'string' || raw.to.trim() === '') {
    throw new Error(`${where} has no "to": give the name of the instrument input it drives.`);
  }
  const m: Mapping = { from: raw.from as ReadableName, to: raw.to };
  if (given(raw.name)) m.name = checkName(raw.name, where);
  if (given(raw.inRange)) m.inRange = checkRange(raw.inRange, where, 'inRange');
  if (given(raw.outside)) {
    if (typeof raw.outside !== 'string' || !OUTSIDES.includes(raw.outside as Outside)) {
      throw notOneOf(`${where}: "outside" is`, raw.outside, 'an option', OUTSIDES, `${where} has an empty "outside".`);
    }
    m.outside = raw.outside as Outside;
  }
  if (given(raw.outRange)) m.outRange = checkRange(raw.outRange, where, 'outRange');
  if (given(raw.curve)) {
    if (typeof raw.curve !== 'string' || !CURVES.includes(raw.curve as Curve)) {
      throw notOneOf(`${where}: "curve" is`, raw.curve, 'a curve', CURVES, `${where} has an empty "curve".`);
    }
    m.curve = raw.curve as Curve;
  }
  if (given(raw.invert)) m.invert = checkBoolean(raw.invert, where, 'invert');
  if (given(raw.contrast)) {
    const c = raw.contrast;
    if (typeof c !== 'number' || !Number.isFinite(c) || c < 0 || c > 1) {
      throw new Error(`${where}: "contrast" must be a number from 0 (off) to 1 (changes ten times bigger). It is ${quote(c)}.`);
    }
    m.contrast = c;
  }
  if (given(raw.smoothing)) {
    const s = raw.smoothing;
    if (typeof s !== 'number' || !Number.isFinite(s) || s < 0) {
      throw new Error(`${where}: "smoothing" must be a number of seconds, 0 or more. It is ${quote(s)}.`);
    }
    m.smoothing = s;
  }
  if (given(raw.enabled)) m.enabled = checkBoolean(raw.enabled, where, 'enabled');
  // Playlist steps it plays in (see steps.ts): kept as an extra field until the contract has it.
  if (given(raw.steps)) checkSteps(raw.steps, where);
  return { ...m, ...extras(raw, MAPPING_KEYS) };
}

function parseEventMapping(raw: unknown, index: number): EventMapping {
  const where = `Event mapping ${index + 1}`;
  if (!isObject(raw)) throw new Error(`${where} must be an object, like { "from": "heartbeat", "to": "beat" }.`);
  const isEvent = typeof raw.from === 'string' && (EVENTS as readonly string[]).includes(raw.from);
  const isSignal = typeof raw.from === 'string' && READABLE.includes(raw.from);
  if (!isEvent && !isSignal) {
    const err = notOneOf(`${where} listens to`, raw.from, 'an event', EVENTS, `${where} has no "from": give the event it listens to.`);
    throw new Error(`${err.message} A signal works too, with the "level" it crosses: ${CROSS_EXAMPLE}.`);
  }
  if (typeof raw.to !== 'string' || raw.to.trim() === '') {
    throw new Error(`${where} has no "to": give the name of the instrument trigger it fires.`);
  }
  const m: EventMapping = { from: raw.from as EventName | ReadableName, to: raw.to };
  if (given(raw.name)) m.name = checkName(raw.name, where);
  if (isSignal) Object.assign(m, parseCross(raw, where));
  else {
    const extra = CROSS_KEYS.find((key) => given(raw[key]));
    if (extra) {
      throw new Error(`${where} listens to ${quote(raw.from)}, an event: "${extra}" only goes with a signal, like ${CROSS_EXAMPLE}.`);
    }
  }
  if (given(raw.enabled)) m.enabled = checkBoolean(raw.enabled, where, 'enabled');
  if (given(raw.steps)) checkSteps(raw.steps, where);
  return { ...m, ...extras(raw, EVENT_KEYS) };
}

/** A crossing: the level a signal crosses, which way, and the margin. */
function parseCross(raw: Obj, where: string): Pick<EventMapping, 'level' | 'direction' | 'margin'> {
  const signal = raw.from as string;
  const level = raw.level;
  if (!given(level)) {
    throw new Error(
      `${where} uses the signal ${quote(signal)}, so it needs a "level" from 0 to 1: the trigger fires when ${signal} crosses it, like ${CROSS_EXAMPLE}.`,
    );
  }
  if (typeof level !== 'number' || !Number.isFinite(level) || level < 0 || level > 1) {
    throw new Error(`${where}: "level" must be a number from 0 (the bottom of ${signal}'s range) to 1 (the top). It is ${quote(level)}.`);
  }
  const out: Pick<EventMapping, 'level' | 'direction' | 'margin'> = { level };
  if (given(raw.direction)) {
    if (typeof raw.direction !== 'string' || !CROSS_DIRECTIONS.includes(raw.direction as CrossDirection)) {
      throw notOneOf(`${where}: "direction" is`, raw.direction, 'a direction', CROSS_DIRECTIONS, `${where} has an empty "direction".`);
    }
    out.direction = raw.direction as CrossDirection;
  }
  if (given(raw.margin)) {
    const margin = raw.margin;
    if (typeof margin !== 'number' || !Number.isFinite(margin) || margin < 0 || margin >= 0.5) {
      throw new Error(`${where}: "margin" must be a number from 0 to just under 0.5, like 0.02. It is ${quote(margin)}.`);
    }
    out.margin = margin;
  }
  return out;
}

/**
 * Check unknown JSON (a loaded file, or its text) and return a valid Scene, or
 * throw an Error whose message a student can act on. Fields the toolkit does
 * not know are kept as they are, so they survive a load and save.
 */
export function parseScene(json: unknown): Scene {
  let raw = json;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (err) {
      throw new Error(`This scene is not valid JSON: ${(err as Error).message}`);
    }
  }
  if (!isObject(raw)) {
    throw new Error(`A scene must be a JSON object that starts like { "format": "${SCENE_FORMAT}", "version": 1, ... }.`);
  }
  if (raw.format !== SCENE_FORMAT) {
    if (raw.format === 'blueprint-sound/pack') throw new Error('This is a pack manifest (pack.json), not a scene.');
    throw new Error(`This is not a blueprint-sound scene: "format" must be "${SCENE_FORMAT}".`);
  }
  if (raw.version !== 1) {
    if (typeof raw.version === 'number' && raw.version > 1) {
      throw new Error(`This scene is version ${raw.version}, saved by a newer blueprint-sound. Update blueprint-sound to load it.`);
    }
    throw new Error(`"version" must be 1. It is ${quote(raw.version)}.`);
  }
  if (given(raw.name) && typeof raw.name !== 'string') throw new Error(`"name" must be text. It is ${quote(raw.name)}.`);
  const ids: readonly string[] = INSTRUMENT_IDS;
  if (typeof raw.instrument !== 'string' || !ids.includes(raw.instrument)) {
    throw notOneOf('"instrument" is', raw.instrument, 'an instrument', ids, 'This scene has no "instrument".');
  }
  if (given(raw.mappings) && !Array.isArray(raw.mappings)) {
    throw new Error('"mappings" must be a list: [ { "from": "breath", "to": "swell" }, ... ].');
  }
  if (given(raw.events) && !Array.isArray(raw.events)) {
    throw new Error('"events" must be a list: [ { "from": "heartbeat", "to": "beat" }, ... ].');
  }

  const scene: Scene = {
    format: SCENE_FORMAT,
    version: 1,
    name: typeof raw.name === 'string' ? raw.name : 'Untitled',
    instrument: raw.instrument as InstrumentId,
    mappings: [],
    events: [],
  };
  if (given(raw.volume)) {
    const v = raw.volume;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
      throw new Error(`"volume" must be a number between 0 and 1. It is ${quote(v)}.`);
    }
    scene.volume = v;
  }
  if (given(raw.pack)) {
    if (typeof raw.pack !== 'string') throw new Error(`"pack" must be text (a pack id). It is ${quote(raw.pack)}.`);
    scene.pack = raw.pack;
  }
  // Layers Scenes: the layers each mapping drives, and the key and scale melodies use.
  if (given(raw.key)) {
    if (typeof raw.key !== 'string') throw new Error(`"key" must be a note name, like "D". It is ${quote(raw.key)}.`);
    scene.key = raw.key;
  }
  if (given(raw.scale)) {
    if (typeof raw.scale !== 'string' || !(SCALE_NAMES as readonly string[]).includes(raw.scale)) {
      throw notOneOf('"scale" is', raw.scale, 'a scale', SCALE_NAMES, 'This scene has an empty "scale".');
    }
    scene.scale = raw.scale as ScaleName;
  }
  if (given(raw.layers)) scene.layers = parseLayers(raw.layers);
  else if (scene.instrument === 'layers') scene.layers = [];
  scene.mappings = ((raw.mappings as unknown[] | undefined) ?? []).map(parseMapping);
  scene.events = ((raw.events as unknown[] | undefined) ?? []).map(parseEventMapping);
  // Background sounds (see background.ts): an extra field until the contract has it.
  const background = given(raw.background) ? parseBackground(raw.background) : undefined;
  return ordered({ ...raw, ...scene, ...(background ? { background } : {}) } as Scene);
}

/** Known fields first, in a fixed order, then any others: files read the same every time. */
function ordered(scene: Scene): Scene {
  const s = scene as unknown as Obj;
  const out: Obj = {};
  for (const key of SCENE_KEYS) if (s[key] !== undefined) out[key] = s[key];
  Object.assign(out, extras(s, SCENE_KEYS));
  out.mappings = (scene.mappings ?? []).map((m) => orderKeys(m as unknown as Obj, MAPPING_KEYS));
  out.events = (scene.events ?? []).map((e) => orderKeys(e as unknown as Obj, EVENT_KEYS));
  return out as unknown as Scene;
}

function orderKeys(o: Obj, keys: readonly string[]): Obj {
  const out: Obj = {};
  for (const key of keys) if (o[key] !== undefined) out[key] = o[key];
  return Object.assign(out, extras(o, keys));
}

/** Pretty JSON for a .scene.json file: 2 spaces, ranges kept on one line, ends with a newline. */
export function sceneToJSON(scene: Scene): string {
  const text = JSON.stringify(ordered(scene), null, 2);
  return text.replace(/\[\s*(-?[\d.eE+-]+),\s*(-?[\d.eE+-]+)\s*\]/g, '[$1, $2]') + '\n';
}
