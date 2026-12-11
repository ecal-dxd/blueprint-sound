// Ticket T05 (mappings and scenes) replaces this stub. Keep the exported names and signatures.
import type { AudioKit, Bio, Instrument, InstrumentId, Scene, SceneRunner } from '../contracts.js';

/** Drive an instrument from the stream with a scene's mappings. */
export function runScene(_bio: Bio, _instrument: Instrument, _scene: Scene): SceneRunner {
  throw new Error('blueprint-sound: runScene() is not built yet (ticket T05)');
}

/** Check unknown JSON (a loaded file) and return a valid Scene, or throw a readable error. */
export function parseScene(_json: unknown): Scene {
  throw new Error('blueprint-sound: parseScene() is not built yet (ticket T05)');
}

/** Pretty JSON for a .json scene file. */
export function sceneToJSON(_scene: Scene): string {
  throw new Error('blueprint-sound: sceneToJSON() is not built yet (ticket T05)');
}

/** Browser only: save the scene as `<name>.scene.json`. */
export function downloadScene(_scene: Scene): void {
  throw new Error('blueprint-sound: downloadScene() is not built yet (ticket T05)');
}

/** Browser only: read a File from an <input type="file"> and parse it. */
export async function loadSceneFile(_file: File): Promise<Scene> {
  throw new Error('blueprint-sound: loadSceneFile() is not built yet (ticket T05)');
}

export interface Playing {
  instrument: Instrument;
  runner: SceneRunner;
  stop(): void;
}

/**
 * The one-liner for students: create an instrument, connect it to the audio
 * output and run its default scene (or the scene given).
 */
export async function play(
  _id: InstrumentId,
  _bio: Bio,
  _audio: AudioKit,
  _scene?: Scene,
): Promise<Playing> {
  throw new Error('blueprint-sound: play() is not built yet (ticket T05)');
}
