// Scene helpers for the player: the curves students can pick, and the Scene an
// instrument starts from (its suggestions).
import type { Curve, EventName, InstrumentDefinition, PackManifest, Scene } from 'blueprint-sound';

export const CURVES: { value: Curve; label: string }[] = [
  { value: 'linear', label: 'Linear' },
  { value: 'exp', label: 'Slow start (exp)' },
  { value: 'log', label: 'Fast start (log)' },
  { value: 'smooth', label: 'S-curve (smooth)' },
];

/**
 * The scene to start from for an instrument. The Drone Pack's mappings come
 * from its pack, so when its definition has none, build them from the manifest.
 */
export function defaultSceneFor(def: InstrumentDefinition, pack?: PackManifest | null): Scene {
  const scene = JSON.parse(JSON.stringify(def.defaultScene)) as Scene;
  if (def.id === 'drone-pack' && pack && scene.mappings.length === 0) {
    scene.mappings = pack.defaultMappings.map((m) => ({ ...m }));
    scene.events = Object.keys(pack.oneshots ?? {}).map((e) => ({ from: e as EventName, to: e }));
    scene.pack = pack.id;
  }
  return scene;
}
