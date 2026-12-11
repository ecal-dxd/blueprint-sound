// Contract changes for Layers (PR 18) and named mappings (PR 16): Layers is a
// registered instrument, Scenes carry layers, key and scale, and mappings can
// have a name.
import { describe, expect, it } from 'vitest';
import type { AudioKit, Instrument, Scene } from '../src/contracts.js';
import { instruments, INSTRUMENT_IDS } from '../src/instruments/index.js';
import { LAYERS_ID, SoundLibrary, type LayersInstrument } from '../src/layers/index.js';
import { parseScene, sceneToJSON } from '../src/scene/parse.js';
import { play } from '../src/scene/play.js';
import { runScene } from '../src/scene/runner.js';
import * as pkg from '../src/index.js';
import { offline } from './instruments-t04-fake-audio.js';
import { sineWav } from './layers-fixtures.js';
import { FakeBio, fakeInstrument } from './scene-helpers.js';

const fakeKit = (ctx: BaseAudioContext) =>
  ({ ctx, input: ctx.destination, setVolume() {}, running: true, onStateChange: () => () => {}, close: async () => {} }) as unknown as AudioKit;

const base = (extra: Record<string, unknown> = {}) => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Test',
  instrument: 'mood-pad',
  mappings: [],
  events: [],
  ...extra,
});

describe('Layers is an instrument', () => {
  it('is in the registry and exported from the package', () => {
    expect(INSTRUMENT_IDS).toContain('layers');
    expect(instruments.layers.id).toBe(LAYERS_ID);
    expect(pkg.LAYERS_ID).toBe('layers');
    expect(typeof pkg.SoundLibrary).toBe('function');
    expect(typeof pkg.playLayers).toBe('function');
  });

  it("plays its default Scene of built-in tones with play('layers', …), no sound library needed", async () => {
    const { ctx } = offline(0.5);
    const bio = new FakeBio();
    const playing = await play('layers', bio, fakeKit(ctx));
    const inst = playing.instrument as LayersInstrument;
    expect(inst.id).toBe('layers');
    // A hold layer's input is its id (other inputs, such as a layer's pitch, may come too).
    expect(inst.inputs.map((i) => i.name)).toEqual(expect.arrayContaining(['pad', 'air']));
    expect(inst.inputs.map((i) => i.name)).not.toContain('thump');
    expect(inst.triggers.map((t) => t.name)).toEqual(['thump', 'bell']);
    expect([...inst.problems.values()]).toEqual([]);
    playing.stop();
  });

  it('plays sound files from options.sounds, and says what to do without it', async () => {
    const scene = parseScene(
      base({
        instrument: 'layers',
        layers: [{ id: 'rain', name: 'Rain', sound: { file: 'rain.wav' }, play: 'hold' }],
        mappings: [{ from: 'calm', to: 'rain' }],
      }),
    );
    const { ctx } = offline(0.5);
    const library = new SoundLibrary();
    await library.add([['rain.wav', new Blob([sineWav(200, 0.2) as BlobPart])]]);
    const withSounds = await play('layers', new FakeBio(), fakeKit(ctx), scene, { sounds: library });
    expect([...(withSounds.instrument as LayersInstrument).problems.values()]).toEqual([]);
    withSounds.stop();

    const without = await play('layers', new FakeBio(), fakeKit(ctx), scene);
    expect((without.instrument as LayersInstrument).problems.get('rain')).toMatch(/SoundLibrary/);
    without.stop();
  });
});

describe('Scene fields for Layers', () => {
  it('checks layers, key and scale', () => {
    const scene = parseScene(
      base({ instrument: 'layers', key: 'F#', scale: 'minor', layers: [{ id: 'bell', sound: { tone: 'bell' }, play: 'once' }] }),
    );
    expect(scene.key).toBe('F#');
    expect(scene.scale).toBe('minor');
    expect(scene.layers).toEqual([{ id: 'bell', name: 'bell', sound: { tone: 'bell' }, play: 'once' }]);
    expect(() => parseScene(base({ scale: 'minr' }))).toThrow(`"scale" is 'minr', which is not a scale. Did you mean 'minor'?`);
    expect(() => parseScene(base({ key: 2 }))).toThrow('"key" must be a note name');
    expect(() => parseScene(base({ instrument: 'layers', layers: [{ id: 'Rain Loop', sound: { tone: 'pad' }, play: 'hold' }] }))).toThrow(
      '"id" must be a short lower-case name',
    );
  });

  it('gives a Layers Scene an empty list of layers when it has none', () => {
    expect(parseScene(base({ instrument: 'layers' })).layers).toEqual([]);
    expect(parseScene(base()).layers).toBeUndefined();
  });

  it('writes key, scale and layers before the mappings', () => {
    const text = sceneToJSON(parseScene(base({ instrument: 'layers', scale: 'major', key: 'C', layers: [] })));
    const order = ['instrument', 'key', 'scale', 'layers', 'mappings'].map((k) => text.indexOf(`"${k}":`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });
});

describe('Named mappings', () => {
  it('keeps a name on mappings and event mappings, written first', () => {
    const scene = parseScene(
      base({
        mappings: [{ from: 'calm', to: 'mood', name: 'Calm opens the chord' }],
        events: [{ to: 'chord', from: 'breath.out', name: 'New chord on each breath' }],
      }),
    );
    expect(scene.mappings[0]!.name).toBe('Calm opens the chord');
    expect(scene.events[0]!.name).toBe('New chord on each breath');
    expect(sceneToJSON(scene)).toContain('{\n      "name": "Calm opens the chord",\n      "from": "calm"');
  });

  it('says when a name is not text', () => {
    expect(() => parseScene(base({ mappings: [{ from: 'calm', to: 'mood', name: 3 }] }))).toThrow('Mapping 1: "name" must be text');
    expect(() => parseScene(base({ events: [{ from: 'heartbeat', to: 'beat', name: ['a'] }] }))).toThrow('Event mapping 1: "name" must be text');
  });
});

describe('Instruments the Scene describes (applyScene)', () => {
  /** A fake instrument whose inputs are the Scene's mapping targets. */
  function describedInstrument() {
    const inst = fakeInstrument({ inputs: {} });
    const seen: Scene[] = [];
    let inputs: Instrument['inputs'] = [];
    Object.defineProperty(inst, 'inputs', { get: () => inputs });
    inst.applyScene = (scene) => {
      seen.push(scene);
      inputs = scene.mappings.map((m) => ({ name: m.to, label: m.to, default: 0 }));
    };
    return { inst, seen };
  }

  it('gets every Scene before it runs, and its new inputs are driven', () => {
    const { inst, seen } = describedInstrument();
    const bio = new FakeBio();
    const runner = runScene(bio, inst, parseScene(base({ instrument: 'heart-breath', mappings: [{ from: 'calm', to: 'a' }] })));
    bio.tick({ calm: 0.25, focus: 0.75 });
    expect(inst.last.get('a')).toBe(0.25);

    runner.update(parseScene(base({ instrument: 'heart-breath', mappings: [{ from: 'calm', to: 'a' }, { from: 'focus', to: 'b' }] })));
    expect(seen).toHaveLength(2);
    bio.tick({ calm: 0.25, focus: 0.75 });
    expect(inst.last.get('b')).toBe(0.75);
    runner.stop();
  });

  it('reports a failing applyScene in the console instead of stopping the Scene', async () => {
    const inst = fakeInstrument();
    inst.applyScene = () => Promise.reject(new Error('no sound'));
    const errors: unknown[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => void errors.push(args);
    try {
      const runner = runScene(new FakeBio(), inst, parseScene(base({ instrument: 'heart-breath' })));
      await Promise.resolve();
      await Promise.resolve();
      expect(errors).toHaveLength(1);
      runner.stop();
    } finally {
      console.error = original;
    }
  });
});
