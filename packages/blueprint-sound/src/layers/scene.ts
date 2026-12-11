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
import type { Bio, Instrument, InstrumentId, Scene, SceneRunner } from '../contracts.js';
import { parseScene, sceneToJSON } from '../scene/parse.js';
import { runScene } from '../scene/runner.js';
import { sceneFileName } from '../scene/files.js';
import { LAYERS_ID, type Layer, type LayersInstrument, parseLayers } from './layers.js';
import { SOUNDS_FOLDER, type SoundLibrary } from './library.js';
import { SCALE_NAMES, type ScaleName } from './scale.js';
import { writeZip } from './zip.js';

export interface LayersScene extends Omit<Scene, 'instrument'> {
  instrument: 'layers';
  layers: Layer[];
  /** Key for melodies. Default "D". */
  key?: string;
  /** Default 'pentatonic'. */
  scale?: ScaleName;
}


/**
 * Until "layers" is an InstrumentId (contract change request), the shared
 * Scene parser and runner see a Layers Scene under a registered id. Nothing
 * else changes: they only check that the id is known and that it matches.
 */
const STAND_IN: InstrumentId = 'drone-pack';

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
  return typeof raw === 'object' && raw !== null && (raw as { instrument?: unknown }).instrument === 'layers';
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
  const obj = raw as Record<string, unknown>;
  const layers = parseLayers(obj.layers ?? []);
  if (obj.scale !== undefined && !(SCALE_NAMES as readonly unknown[]).includes(obj.scale)) {
    throw new Error(`"scale" must be one of ${SCALE_NAMES.join(', ')}.`);
  }
  if (obj.key !== undefined && typeof obj.key !== 'string') throw new Error('"key" must be a note name, like "D".');
  const checked = parseScene({ ...obj, instrument: STAND_IN }) as unknown as Record<string, unknown>;
  return { ...checked, instrument: 'layers', layers } as LayersScene;
}

/** Pretty JSON for the .scene.json file. */
export function layersSceneToJSON(scene: LayersScene): string {
  const text = sceneToJSON({ ...scene, instrument: STAND_IN } as unknown as Scene);
  return text.replace(`"instrument": "${STAND_IN}"`, '"instrument": "layers"');
}

/** The Layers instrument as the shared runner must see it for now (see STAND_IN). */
function standIn(instrument: LayersInstrument): Instrument {
  return {
    id: STAND_IN,
    get label() {
      return instrument.label;
    },
    inputs: instrument.inputs,
    triggers: instrument.triggers,
    output: instrument.output,
    set: (input, value, time) => instrument.set(input, value, time),
    trigger: (name, time, strength) => instrument.trigger(name, time, strength),
    setLost: (input, lost, time) => instrument.setLost(input, lost, time),
    dispose: () => instrument.dispose(),
  };
}

/**
 * Run a Layers Scene's mappings live, like runScene() does for the other
 * instruments. After instrument.setLayers(), run it again: inputs changed.
 */
export function runLayers(bio: Bio, instrument: LayersInstrument, scene: LayersScene): SceneRunner {
  const asScene = (s: LayersScene) => ({ ...s, instrument: STAND_IN }) as unknown as Scene;
  const inner = runScene(bio, standIn(instrument), asScene(scene));
  let current = scene;
  return {
    get scene() {
      return current as unknown as Scene;
    },
    update(next: Scene) {
      const s = next as unknown as LayersScene;
      inner.update(asScene(s));
      current = s;
      instrument.setSettings({ key: s.key, scale: s.scale });
    },
    stop: () => inner.stop(),
  };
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
