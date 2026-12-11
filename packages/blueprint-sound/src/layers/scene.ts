/**
 * Layers Scenes: a normal Scene file whose instrument is "layers", plus the
 * list of layers and the key and scale melodies use. Each mapping or event
 * mapping drives one layer (its `to` is the layer's id).
 *
 *   {
 *     "format": "blueprint-sound/scene", "version": 1, "name": "Rain and bells",
 *     "instrument": "layers", "key": "D", "scale": "pentatonic",
 *     "layers": [
 *       { "id": "rain", "name": "Rain", "sound": { "file": "rain.wav" }, "play": "hold" },
 *       { "id": "bell", "name": "Bell", "sound": { "tone": "bell" }, "play": "once", "melody": "up" }
 *     ],
 *     "mappings": [{ "from": "calm", "to": "rain", "smoothing": 1 }],
 *     "events": [{ "from": "breath.in", "to": "bell" }]
 *   }
 *
 * Saved with its sounds, it is a .zip: the .scene.json and a sounds/ folder.
 */
import type { Bio, Layer, Scene, SceneRunner } from '../contracts.js';
import { parseScene, sceneToJSON } from '../scene/parse.js';
import { runScene } from '../scene/runner.js';
import { sceneFileName } from '../scene/files.js';
import { LAYERS_ID, type LayersInstrument } from './layers.js';
import { SOUNDS_FOLDER, type SoundLibrary } from './library.js';
import { writeZip } from './zip.js';

/** A Scene whose instrument is Layers: it always has its list of layers. */
export interface LayersScene extends Scene {
  instrument: typeof LAYERS_ID;
  layers: Layer[];
}

/** True when this JSON (or parsed object) is a Layers Scene. */
export function isLayersScene(json: unknown): boolean {
  let raw = json;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return false;
    }
  }
  return typeof raw === 'object' && raw !== null && (raw as { instrument?: unknown }).instrument === LAYERS_ID;
}

/** Check a Layers Scene (JSON text or object). Throws an Error a student can act on. */
export function parseLayersScene(json: unknown): LayersScene {
  let raw = json;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (err) {
      throw new Error(`This scene is not valid JSON: ${(err as Error).message}`);
    }
  }
  if (!isLayersScene(raw)) throw new Error('This is not a Layers Scene: its "instrument" must be "layers".');
  return parseScene(raw) as LayersScene;
}

/** Pretty JSON for the .scene.json file. The same as sceneToJSON(). */
export function layersSceneToJSON(scene: LayersScene): string {
  return sceneToJSON(scene);
}

/** Run a Layers Scene's mappings live. The same as runScene(): the runner gives the instrument each Scene's layers. */
export function runLayers(bio: Bio, instrument: LayersInstrument, scene: LayersScene): SceneRunner {
  return runScene(bio, instrument, scene);
}

/** The sounds a Scene needs that are not in the library. */
export function missingSounds(scene: Pick<LayersScene, 'layers'>, library: SoundLibrary): string[] {
  const out = new Set<string>();
  for (const l of scene.layers) if (!library.has(l.sound) && 'file' in l.sound) out.add(l.sound.file);
  return [...out];
}

/**
 * Save a Layers Scene with the sounds it uses: a .zip with "<name>.scene.json"
 * and a sounds/ folder. Built-in tones and the starter pack are left out (every
 * player has them).
 */
export async function layersSceneZip(scene: LayersScene, library: SoundLibrary): Promise<{ blob: Blob; name: string; sounds: number }> {
  const files = new Map<string, Blob>();
  for (const l of scene.layers) for (const [path, blob] of library.filesOf(l.sound)) files.set(path, blob);
  const fileName = sceneFileName(scene);
  const entries: [string, Blob | string][] = [[fileName, layersSceneToJSON(scene)]];
  for (const [path, blob] of files) entries.push([SOUNDS_FOLDER + path, blob]);
  const blob = await writeZip(entries);
  return { blob, name: fileName.replace(/\.scene\.json$/, '.zip'), sounds: files.size };
}

/** Does this Scene use sounds that a .scene.json alone would not carry? */
export function needsZip(scene: Pick<LayersScene, 'layers'>, library: SoundLibrary): boolean {
  return scene.layers.some((l) => library.filesOf(l.sound).size > 0);
}

export { LAYERS_ID };
