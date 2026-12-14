/**
 * Layers: your own sounds, one layer per mapping (src/layers/).
 *
 * The Scene describes the instrument: its `layers` (each a sound and how it
 * plays), and the `key` and `scale` melodies use. A `hold` layer is an input
 * (a signal sets its volume), a `once` layer is a trigger (an event plays it).
 * The runner hands each Scene to the instrument (applyScene), so layers can
 * change live.
 *
 * Sounds come from `options.sounds`, a SoundLibrary with the student's files.
 * Without one, only the built-in tones and made tones (a recipe) play.
 */
import type { InstrumentDefinition, LayerSound } from '../contracts.js';
import { createLayers, LAYERS_ID } from '../layers/layers.js';
import type { SampleSet } from '../layers/samples.js';
import { builtInSampleSet } from '../layers/made-tones.js';

/** Built-in tones and tones made from a recipe: what Layers plays without a sound library. */
function builtIn(ctx: BaseAudioContext, sound: LayerSound): Promise<SampleSet> {
  if ('tone' in sound) return Promise.resolve(builtInSampleSet(ctx, sound)!);
  return Promise.reject(
    new Error(`"${sound.file}" is a sound file: add it to a SoundLibrary and play with { sounds: library }.`),
  );
}

export const layers: InstrumentDefinition = {
  id: LAYERS_ID,
  label: 'Layers',
  description: 'Your own sounds in layers: a signal sets the volume of one layer, an event plays another.',
  async create(ctx, options = {}) {
    const { sounds } = options;
    return createLayers(ctx, {
      layers: [],
      resolve: (sound) => (sounds ? sounds.resolve(ctx, sound) : builtIn(ctx, sound)),
    });
  },
  defaultScene: {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Layers: built-in tones',
    instrument: LAYERS_ID,
    key: 'D',
    scale: 'pentatonic',
    layers: [
      { id: 'pad', name: 'Warm pad', sound: { tone: 'pad' }, play: 'hold' },
      { id: 'air', name: 'Airy breath', sound: { tone: 'air' }, play: 'hold', note: 74 },
      { id: 'thump', name: 'Soft thump', sound: { tone: 'thump' }, play: 'once' },
      { id: 'bell', name: 'Bell', sound: { tone: 'bell' }, play: 'once', melody: 'up', note: 74 },
    ],
    mappings: [
      { from: 'calm', to: 'pad', smoothing: 1 },
      { from: 'breath', to: 'air' },
    ],
    events: [
      { from: 'heartbeat', to: 'thump' },
      { from: 'breath.in', to: 'bell' },
    ],
  },
};
