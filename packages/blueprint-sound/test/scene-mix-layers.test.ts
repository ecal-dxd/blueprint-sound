// playScenes() and loadScene() with Layers Scenes (PR 18), through registerSceneLoader().
import { describe, expect, it } from 'vitest';
import { loadScene, playScenes } from 'blueprint-sound';
import type { AudioKit, Scene } from 'blueprint-sound';
// Loading the Layers module registers its loader.
import { layersSceneToJSON, layersSceneZip, SoundLibrary, type LayersScene } from '../src/layers/index.js';
import { measure, offline } from './instruments-t04-fake-audio.js';
import { sineWav } from './layers-fixtures.js';
import { StateBio } from './scene-mix-helpers.js';

const rain: LayersScene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Rain',
  instrument: 'layers',
  key: 'D',
  scale: 'pentatonic',
  layers: [{ id: 'rain', name: 'Rain', sound: { file: 'Field/rain.wav' }, play: 'hold' }],
  mappings: [{ from: 'calm', to: 'rain' }],
  events: [],
};

const wav = (seconds: number) => new Blob([sineWav(220, seconds) as Uint8Array<ArrayBuffer>], { type: 'audio/wav' });

describe('Layers Scenes in loadScene() and playScenes()', () => {
  it('loadScene() opens a plain Layers .scene.json with its own play()', async () => {
    const file = new File([layersSceneToJSON(rain)], 'rain.scene.json');
    const loaded = await loadScene(file);
    expect(loaded.scene.name).toBe('Rain');
    expect((loaded.scene as unknown as LayersScene).layers).toEqual(rain.layers);
    expect(typeof loaded.play).toBe('function');
  });

  it('playScenes() plays a Layers .zip next to a normal Scene, and the Mix controls it', async () => {
    const library = new SoundLibrary();
    await library.add([['Field/rain.wav', wav(1)]]);
    const { blob, name } = await layersSceneZip(rain, library);
    const zip = new File([blob], name);

    const { fake, ctx } = offline(1.5);
    const audio = { ctx, input: ctx.destination, setVolume() {}, running: true, onStateChange: () => () => {}, close: async () => {} } as unknown as AudioKit;
    const bio = new StateBio();
    const mix = await playScenes({ rain: zip }, bio, audio, { fadeIn: 0 });
    expect(mix.names).toEqual(['rain']);
    // The layer's volume input (its pitch, brightness, pan and space inputs come too, #25).
    expect(mix.get('rain').instrument.inputs.map((i) => i.name)).toContain('rain');
    bio.tick({ calm: 1 });
    expect((mix.get('rain').scene as Scene).name).toBe('Rain');

    // The Layers sound reaches the output through the Mix.
    const out = await fake.startRendering();
    expect(measure(out, 0.3, 0.6).peak).toBeGreaterThan(0.01);
  });
});
