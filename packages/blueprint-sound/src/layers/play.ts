// Layers outside the player: open a saved Layers Scene (.zip or .scene.json)
// and play it, in a student's own page.
//
//   const { scene, library } = await openLayersZip(file);
//   const playing = await playLayers(bio, audio, scene, library);
//   playing.stop();
import type { AudioKit, Bio, SceneRunner } from '../contracts.js';
import { play } from '../scene/play.js';
import { LAYERS_ID, type LayersInstrument } from './layers.js';
import { SoundLibrary } from './library.js';
import { isLayersScene, missingSounds, parseLayersScene, type LayersScene } from './scene.js';

export interface OpenLayersOptions {
  /**
   * URLs of packs the Scene may use without carrying them, like the starter
   * pack (a saved .zip leaves out the sounds every player has).
   */
  packs?: string[];
  /** Add the sounds to this library instead of a new one. */
  library?: SoundLibrary;
}

export interface OpenedLayers {
  scene: LayersScene;
  library: SoundLibrary;
  /** Sound files the Scene uses that were not found: those layers stay silent. */
  missing: string[];
}

export interface PlayingLayers {
  instrument: LayersInstrument;
  runner: SceneRunner;
  /** Fade out quickly, stop the mappings, disconnect and dispose the instrument. */
  stop(): void;
}

/** True when these first bytes start a .zip file. */
export function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

/**
 * Open a saved Layers Scene: the .zip the player saves (the Scene and its
 * sounds), or a plain .scene.json (then its sounds must come from `packs`).
 */
export async function openLayersZip(blob: Blob, name = 'scene.zip', options: OpenLayersOptions = {}): Promise<OpenedLayers> {
  const library = options.library ?? new SoundLibrary();
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
  let scene: LayersScene;
  if (looksLikeZip(head)) {
    const result = await library.add([[name, blob]]);
    const found = result.scenes.find((s) => isLayersScene(s.text));
    if (!found) {
      throw new Error(
        result.scenes.length
          ? `"${name}" holds a Scene for another instrument. Load it with loadSceneFile() and play().`
          : `"${name}" holds no Layers Scene (no .scene.json file).`,
      );
    }
    scene = parseLayersScene(found.text);
  } else {
    scene = parseLayersScene(await blob.text());
  }
  for (const url of options.packs ?? []) {
    try {
      await library.addPackUrl(url);
    } catch (err) {
      console.warn(`blueprint-sound: the pack at ${url} could not be loaded:`, err);
    }
  }
  return { scene, library, missing: missingSounds(scene, library) };
}

/**
 * Play a Layers Scene with the sounds of a SoundLibrary. The same as
 * play('layers', bio, audio, scene, { sounds: library }).
 */
export async function playLayers(bio: Bio, audio: AudioKit, scene: LayersScene, library: SoundLibrary): Promise<PlayingLayers> {
  const playing = await play(LAYERS_ID, bio, audio, scene, { sounds: library });
  return { ...playing, instrument: playing.instrument as LayersInstrument };
}

/**
 * A Scene loader for Layers .zip files, in the shape the shared loader
 * registry takes (registerSceneLoader, from the "Control scenes in student
 * apps" work). Until both have landed, register it yourself.
 */
export const layersSceneLoader = {
  label: 'Layers Scene (.zip)',
  accepts: (bytes: Uint8Array, _name: string): boolean => looksLikeZip(bytes),
  async load(blob: Blob, name: string) {
    const { scene, library } = await openLayersZip(blob, name);
    return {
      scene,
      play: (bio: Bio, audio: AudioKit) => playLayers(bio, audio, scene, library),
    };
  },
};
