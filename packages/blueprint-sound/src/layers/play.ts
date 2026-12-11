// Layers outside the player: open a saved Layers Scene (.zip or .scene.json)
// and play it, in a student's own page.
//
//   const { scene, library } = await openLayersZip(file);
//   const playing = await playLayers(bio, audio, scene, library);
//   playing.stop();
import type { AudioKit, Bio, Scene, SceneRunner } from '../contracts.js';
import type { SceneLoader } from '../scene/load.js';
import { createLayers, type LayersInstrument } from './layers.js';
import { SoundLibrary } from './library.js';
import { isLayersScene, missingSounds, parseLayersScene, runLayers, type LayersScene } from './scene.js';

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

const DEFAULT_VOLUME = 0.8;
const VOLUME_GLIDE = 0.05;
const STOP_FADE = 0.02;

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

/** Play a Layers Scene: like play(), with the sounds of a SoundLibrary. */
export async function playLayers(bio: Bio, audio: AudioKit, scene: LayersScene, library: SoundLibrary): Promise<PlayingLayers> {
  const { ctx } = audio;
  const instrument = await createLayers(ctx, {
    layers: scene.layers,
    key: scene.key,
    scale: scene.scale,
    resolve: (sound) => library.resolve(ctx, sound),
  });
  const level = ctx.createGain();
  level.gain.value = scene.volume ?? DEFAULT_VOLUME;
  instrument.output.connect(level);
  level.connect(audio.input);

  let inner: SceneRunner;
  try {
    inner = runLayers(bio, instrument, scene);
  } catch (err) {
    level.disconnect();
    instrument.dispose();
    throw err;
  }

  // A new Scene with other layers: give them to the instrument, then run it again.
  let current = inner;
  const runner: SceneRunner = {
    get scene() {
      return current.scene;
    },
    update(next) {
      const s = next as unknown as LayersScene;
      level.gain.setTargetAtTime(s.volume ?? DEFAULT_VOLUME, ctx.currentTime, VOLUME_GLIDE);
      if (JSON.stringify(s.layers) === JSON.stringify(instrument.layers)) {
        current.update(next);
        return;
      }
      void instrument.setLayers(s.layers);
      current.stop();
      current = runLayers(bio, instrument, s);
    },
    stop: () => current.stop(),
  };

  let stopped = false;
  return {
    instrument,
    runner,
    stop() {
      if (stopped) return;
      stopped = true;
      runner.stop();
      const now = ctx.currentTime;
      level.gain.cancelScheduledValues(now);
      level.gain.setTargetAtTime(0, now, STOP_FADE);
      setTimeout(() => {
        try {
          instrument.output.disconnect(level);
        } catch {
          // already disconnected
        }
        level.disconnect();
        instrument.dispose();
      }, STOP_FADE * 6 * 1000);
    },
  };
}

/**
 * Opens Layers Scenes in loadScene() and playScenes(): a .zip with its sounds,
 * or a plain Layers .scene.json (its parsed JSON says "instrument": "layers").
 * layers/index.ts registers it with registerSceneLoader().
 */
export const layersSceneLoader: SceneLoader = {
  label: 'Layers Scene (.zip)',
  accepts: (bytes: Uint8Array, _name: string, json?: unknown): boolean =>
    looksLikeZip(bytes) || (json as { instrument?: unknown } | undefined)?.instrument === 'layers',
  async load(blob: Blob, name: string) {
    const { scene, library } = await openLayersZip(blob, name);
    return {
      // 'layers' is not an InstrumentId yet (contract change request in PR 18).
      scene: scene as unknown as Scene,
      play: (bio: Bio, audio: AudioKit) => playLayers(bio, audio, scene, library),
    };
  },
};
