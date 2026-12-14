// Background: a sound that plays on its own, with no data. A Scene lists
// them next to its mappings and events:
//
//   "background": [
//     { "to": "rain", "volume": 0.6 },
//     { "to": "choir", "volume": 0.4, "steps": ["Recovery"], "name": "Choir" }
//   ]
//
// `to` is an instrument input (in a Layers Scene, a layer that holds its
// sound, "play": "hold"); the runner holds it at `volume`, 0 to 1. It keeps
// playing when signals are lost. With `steps` it plays only in those steps of
// a SimData playlist and fades in and out (about 2 s) as steps change. A
// mapping that drives the same input in the step playing takes over from it.
//
// Contract change requested: `background?: Background[]` on Scene, and the
// word Background in the glossary. Until it lands, parseScene keeps the list
// as an extra field and backgroundOf reads it.
import type { Scene } from '../contracts.js';

export interface Background {
  /** Shown to students: "Rain". */
  name?: string;
  /** The input it holds: in a Layers Scene, a hold layer's id. */
  to: string;
  /** 0–1. */
  volume: number;
  /** The playlist steps it plays in, by name. None: every step. */
  steps?: string[];
  /** false: muted, it stays in the Scene. */
  enabled?: boolean;
}

/** Default volume for a new background. */
export const BACKGROUND_VOLUME = 0.6;

const BACKGROUND_KEYS = ['name', 'to', 'volume', 'steps', 'enabled'] as const;
const EXAMPLE = '{ "to": "rain", "volume": 0.6 }';

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const given = (v: unknown): boolean => v !== undefined && v !== null;
const quote = (v: unknown): string => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v) ?? String(v));

/**
 * Check a `steps` field (on a mapping, an event mapping or a background):
 * a list of step names. Throws a message a student can act on.
 */
export function checkSteps(value: unknown, where: string): string[] {
  if (!Array.isArray(value) || value.some((s) => typeof s !== 'string')) {
    throw new Error(`${where}: "steps" must be a list of playlist step names, like ["Rest", "Stress"]. It is ${quote(value)}.`);
  }
  return value as string[];
}

function parseOne(raw: unknown, index: number): Background {
  const where = `Background ${index + 1}`;
  if (!isObject(raw)) throw new Error(`${where} must be an object, like ${EXAMPLE}.`);
  if (typeof raw.to !== 'string' || raw.to.trim() === '') {
    throw new Error(`${where} has no "to": give the sound it plays (an instrument input, or a layer's id), like ${EXAMPLE}.`);
  }
  const v = raw.volume;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1) {
    throw new Error(`${where}: "volume" must be a number from 0 to 1, like ${EXAMPLE}. It is ${given(v) ? quote(v) : 'missing'}.`);
  }
  const out: Background = { to: raw.to, volume: v };
  if (given(raw.name)) {
    if (typeof raw.name !== 'string') throw new Error(`${where}: "name" must be text, like "Rain". It is ${quote(raw.name)}.`);
    out.name = raw.name;
  }
  if (given(raw.steps)) out.steps = checkSteps(raw.steps, where);
  if (given(raw.enabled)) {
    if (typeof raw.enabled !== 'boolean') throw new Error(`${where}: "enabled" must be true or false. It is ${quote(raw.enabled)}.`);
    out.enabled = raw.enabled;
  }
  const ordered: Obj = {};
  for (const key of BACKGROUND_KEYS) if ((out as unknown as Obj)[key] !== undefined) ordered[key] = (out as unknown as Obj)[key];
  for (const key of Object.keys(raw)) if (!(BACKGROUND_KEYS as readonly string[]).includes(key) && raw[key] !== undefined) ordered[key] = raw[key];
  return ordered as unknown as Background;
}

/** Check a Scene's `background` list (parseScene calls it). Throws a message a student can act on. */
export function parseBackground(value: unknown): Background[] {
  if (!Array.isArray(value)) throw new Error(`"background" must be a list: [ ${EXAMPLE}, ... ].`);
  return value.map(parseOne);
}

/** A Scene's background sounds (none: an empty list). */
export function backgroundOf(scene: Pick<Scene, 'instrument'>): Background[] {
  const list = (scene as { background?: unknown }).background;
  return Array.isArray(list) ? (list.filter((b) => isObject(b) && typeof b.to === 'string') as Background[]) : [];
}

/** The Scene with this background list (none: the field goes). */
export function withBackground<S extends Scene>(scene: S, background: readonly Background[]): S {
  const { background: _old, ...rest } = scene as S & { background?: unknown };
  return (background.length ? { ...rest, background: background.map((b) => ({ ...b })) } : rest) as S;
}
