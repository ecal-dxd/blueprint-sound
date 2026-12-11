// Ticket T05: play(), the one-liner for students.
import type { AudioKit, Bio, Instrument, InstrumentDefinition, InstrumentId, InstrumentOptions, Scene, SceneRunner } from '../contracts.js';
import { instruments, INSTRUMENT_IDS } from '../instruments/index.js';
import { parseScene } from './parse.js';
import { createRunner } from './runner.js';

export interface Playing {
  instrument: Instrument;
  runner: SceneRunner;
  /** Fade out quickly, stop the mappings, disconnect and dispose the instrument. */
  stop(): void;
}

const DEFAULT_VOLUME = 0.8;
/** Seconds: volume changes glide, so a slider never clicks. */
const VOLUME_GLIDE = 0.05;
/** Seconds: the short fade before stop() disconnects. */
const STOP_FADE = 0.02;

/** The scene to start from: the instrument's default, or for a Drone Pack with its own pack, that pack's mappings. */
function startingScene(def: InstrumentDefinition, options?: InstrumentOptions): Scene {
  const pack = options?.pack?.manifest;
  if (def.id === 'drone-pack' && pack) {
    return parseScene({
      ...def.defaultScene,
      name: pack.name,
      pack: pack.id,
      mappings: pack.defaultMappings,
      events: Object.keys(pack.oneshots ?? {}).map((event) => ({ from: event, to: event })),
    });
  }
  return parseScene(def.defaultScene);
}

/**
 * The one-liner for students: create an instrument, connect it to the audio
 * output and run its default scene (or the scene given).
 *
 *   const bio = connect();
 *   const audio = await startAudio({ bio }); // from a tap or click
 *   const heart = await play('heart-breath', bio, audio);
 *
 * The scene's `volume` (default 0.8) sets the instrument's level; change it
 * live with `playing.runner.update(scene)`. `options.pack` picks the Drone
 * Pack's pack. For Layers, `options.sounds` (a SoundLibrary) gives the sounds
 * of the Scene's layers; play() waits until they are loaded.
 *
 *   const layers = await play('layers', bio, audio, scene, { sounds: library });
 */
export async function play(
  id: InstrumentId,
  bio: Bio,
  audio: AudioKit,
  scene?: Scene,
  options?: InstrumentOptions,
): Promise<Playing> {
  const def = instruments[id];
  if (!def) throw new Error(`'${String(id)}' is not an instrument. Instruments are: ${INSTRUMENT_IDS.join(', ')}.`);
  const first = scene ? parseScene(scene) : startingScene(def, options);
  if (first.instrument !== id) {
    throw new Error(`The scene "${first.name}" is for '${first.instrument}', not '${id}'. Play it with play('${first.instrument}', …).`);
  }

  const instrument = await def.create(audio.ctx, options);
  try {
    // An instrument the Scene describes (Layers) loads its sounds before the first note.
    await instrument.applyScene?.(first);
  } catch (err) {
    instrument.dispose();
    throw err;
  }
  const { ctx } = audio;
  const level = ctx.createGain();
  level.gain.value = first.volume ?? DEFAULT_VOLUME;
  instrument.output.connect(level);
  level.connect(audio.input);

  const unplug = () => {
    try {
      instrument.output.disconnect(level);
    } catch {
      // already disconnected
    }
    level.disconnect();
  };

  let runner: SceneRunner;
  try {
    runner = createRunner(bio, instrument, first, (s) => {
      level.gain.setTargetAtTime(s.volume ?? DEFAULT_VOLUME, ctx.currentTime, VOLUME_GLIDE);
    });
  } catch (err) {
    unplug();
    instrument.dispose();
    throw err;
  }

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
        unplug();
        try {
          instrument.dispose();
        } catch (err) {
          console.error(`blueprint-sound: ${instrument.label} could not be disposed:`, err);
        }
      }, STOP_FADE * 6 * 1000);
    },
  };
}
