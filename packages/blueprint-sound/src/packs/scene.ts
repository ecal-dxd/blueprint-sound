import type { EventMapping, EventName, LoadedPackRef, PackManifest, Scene } from '../contracts.js';
import { EVENTS } from '../contracts.js';

/**
 * The Drone Pack scene a pack starts from: its `defaultMappings`, plus every
 * one-shot event driving the trigger of the same name (eda.burst → eda.burst).
 */
export function packScene(pack: LoadedPackRef | PackManifest): Scene {
  const manifest = 'manifest' in pack ? pack.manifest : pack;
  const events: EventMapping[] = Object.keys(manifest.oneshots ?? {})
    .filter((e): e is EventName => (EVENTS as readonly string[]).includes(e))
    .map((e) => ({ from: e, to: e }));
  return {
    format: 'blueprint-sound/scene',
    version: 1,
    name: `Drone Pack: ${manifest.name}`,
    instrument: 'drone-pack',
    mappings: manifest.defaultMappings.map((m) => ({ ...m })),
    events,
    pack: manifest.id,
  };
}
