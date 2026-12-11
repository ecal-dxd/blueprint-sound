// Pure edits on a Scene, so the mapping editor stays simple and testable.
// Every function returns a new Scene and leaves the one it was given alone.
import type {
  Curve,
  EventMapping,
  EventName,
  InstrumentDefinition,
  Mapping,
  PackManifest,
  ReadableName,
  Scene,
} from 'blueprint-sound';
import { READABLE } from './signal-info.js';

export const CURVES: { value: Curve; label: string }[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'exp', label: 'Slow start (exp)' },
  { value: 'log', label: 'Fast start (log)' },
  { value: 'smooth', label: 'S-curve (smooth)' },
];

export function cloneScene(scene: Scene): Scene {
  return JSON.parse(JSON.stringify(scene)) as Scene;
}

const withMappings = (scene: Scene, mappings: Mapping[]): Scene => ({ ...scene, mappings });
const withEvents = (scene: Scene, events: EventMapping[]): Scene => ({ ...scene, events });

/** A new mapping to an input nothing drives yet, from a signal nothing reads yet. */
export function addMapping(scene: Scene, inputs: readonly string[]): Scene {
  const usedTo = new Set(scene.mappings.map((m) => m.to));
  const usedFrom = new Set(scene.mappings.map((m) => m.from));
  const to = inputs.find((i) => !usedTo.has(i)) ?? inputs[0];
  if (!to) return scene;
  const from: ReadableName = READABLE.find((s) => !usedFrom.has(s)) ?? 'breath';
  return withMappings(scene, [...scene.mappings, { from, to }]);
}

export function updateMapping(scene: Scene, index: number, patch: Partial<Mapping>): Scene {
  if (!scene.mappings[index]) return scene;
  return withMappings(
    scene,
    scene.mappings.map((m, i) => (i === index ? { ...m, ...patch } : m)),
  );
}

export function removeMapping(scene: Scene, index: number): Scene {
  return withMappings(scene, scene.mappings.filter((_, i) => i !== index));
}

/**
 * Move one end of a mapping's in-range. The other end moves along when they
 * would cross, so the range always stays in order.
 */
export function setInRange(scene: Scene, index: number, end: 0 | 1, value: number): Scene {
  const m = scene.mappings[index];
  if (!m) return scene;
  const v = Math.min(1, Math.max(0, round2(value)));
  const [lo, hi] = m.inRange ?? [0, 1];
  const next: [number, number] = end === 0 ? [v, Math.max(v, hi)] : [Math.min(lo, v), v];
  return updateMapping(scene, index, { inRange: next });
}

export function addEventMapping(scene: Scene, triggers: readonly string[]): Scene {
  const to = triggers[0];
  if (!to) return scene;
  const used = new Set(scene.events.map((e) => e.from));
  const from: EventName = (['heartbeat', 'breath.in', 'breath.out', 'eda.burst'] as EventName[]).find((e) => !used.has(e)) ?? 'heartbeat';
  return withEvents(scene, [...scene.events, { from, to }]);
}

export function updateEventMapping(scene: Scene, index: number, patch: Partial<EventMapping>): Scene {
  if (!scene.events[index]) return scene;
  return withEvents(
    scene,
    scene.events.map((e, i) => (i === index ? { ...e, ...patch } : e)),
  );
}

export function removeEventMapping(scene: Scene, index: number): Scene {
  return withEvents(scene, scene.events.filter((_, i) => i !== index));
}

/**
 * The scene to start from for an instrument. The Drone Pack's mappings come
 * from its pack, so when its definition has none, build them from the manifest.
 */
export function defaultSceneFor(def: InstrumentDefinition, pack?: PackManifest | null): Scene {
  const scene = cloneScene(def.defaultScene);
  if (def.id === 'drone-pack' && pack && scene.mappings.length === 0) {
    scene.mappings = pack.defaultMappings.map((m) => ({ ...m }));
    scene.events = Object.keys(pack.oneshots ?? {}).map((e) => ({ from: e as EventName, to: e }));
    scene.pack = pack.id;
  }
  return scene;
}

/** Input names a scene uses that the instrument does not have. */
export function unknownInputs(scene: Scene, inputs: readonly string[]): string[] {
  const known = new Set(inputs);
  return [...new Set(scene.mappings.map((m) => m.to).filter((to) => !known.has(to)))];
}

/** A file-name-safe scene name, never empty. */
export function cleanSceneName(name: string, fallback: string): string {
  const trimmed = name.replace(/\s+/g, ' ').trim().slice(0, 80);
  return trimmed || fallback;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}
