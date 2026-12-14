// Tones a student makes: a recipe in the Scene, made into sound in the browser.
import { describe, expect, it } from 'vitest';
import {
  closestTone,
  createLayers,
  DEFAULT_RECIPE,
  describeRecipe,
  layersSceneToJSON,
  madeToneSound,
  needsZip,
  parseLayers,
  parseLayersScene,
  parseToneRecipe,
  recipeKey,
  recipeOf,
  recipeSampleSet,
  sameLayers,
  SoundLibrary,
  TONE_CHARACTERS,
  TONE_STARTS,
  toneRecipe,
  type Layer,
  type LayersScene,
  type ToneRecipe,
} from '../src/layers/index.js';
import { instruments } from '../src/instruments/index.js';
import { measure, offline } from './instruments-t04-fake-audio.js';

const rms = (buffer: AudioBuffer) => {
  let sum = 0;
  let n = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = 0; i < d.length; i++) sum += d[i]! * d[i]!;
    n += d.length;
  }
  return Math.sqrt(sum / n);
};

describe('tone recipes', () => {
  it('fill in defaults and keep numbers in range', () => {
    expect(toneRecipe()).toEqual(DEFAULT_RECIPE);
    const r = toneRecipe({ character: 'buzzy', brightness: 3, thickness: -1, octave: 7.6, fadeIn: 99, fadeOut: 0 } as Partial<ToneRecipe>);
    expect(r).toMatchObject({ character: 'buzzy', brightness: 1, thickness: 0, octave: 2, fadeIn: 10, fadeOut: 0.01, holds: true });
    expect(toneRecipe({ character: 'jazzy' as never }).character).toBe('soft');
  });

  it('read from a file, with a message a student can act on', () => {
    expect(parseToneRecipe({ character: 'round' })).toEqual({ ...DEFAULT_RECIPE, character: 'round' });
    expect(() => parseToneRecipe('round')).toThrow('"recipe" must be an object');
    expect(() => parseToneRecipe({ character: 'jazzy' })).toThrow('"character" must be one of soft, round, bright, buzzy, airy');
    expect(() => parseToneRecipe({ brightness: 2, octave: 0.5 })).toThrow(/"brightness" must be a number from 0 to 1.*"octave" must be a whole number/);
    expect(() => parseToneRecipe({ holds: 'yes' })).toThrow('"holds" must be true or false');
  });

  it('name the closest built-in tone, for players that do not know recipes', () => {
    expect(closestTone(toneRecipe({ character: 'airy' }))).toBe('air');
    expect(closestTone(toneRecipe({ character: 'soft' }))).toBe('soft');
    expect(closestTone(toneRecipe({ character: 'bright' }))).toBe('pad');
    expect(closestTone(toneRecipe({ character: 'round', holds: false }))).toBe('bell');
    expect(closestTone(toneRecipe({ character: 'buzzy', holds: false }))).toBe('pluck');
    expect(madeToneSound({ character: 'airy' })).toEqual({ tone: 'air', recipe: { ...DEFAULT_RECIPE, character: 'airy' } });
  });

  it('compare by what they make, whatever the key order', () => {
    const a = toneRecipe({ character: 'round', brightness: 0.4 });
    const b = { holds: true, brightness: 0.4, character: 'round' } as ToneRecipe;
    expect(recipeKey(a)).toBe(recipeKey(b));
    expect(recipeKey(a)).not.toBe(recipeKey({ ...a, octave: 1 }));
  });

  it('are described in a few plain words', () => {
    expect(describeRecipe(toneRecipe({ character: 'round', brightness: 0.8, thickness: 0.6 }))).toBe('Round, bright, thick');
    expect(describeRecipe(toneRecipe({ character: 'bright', holds: false, octave: -1 }))).toBe('Bright, 1 octave down, dies away');
  });

  it('every starting point is a full recipe', () => {
    expect(TONE_STARTS.length).toBeGreaterThanOrEqual(6);
    for (const s of TONE_STARTS) expect(toneRecipe(s.recipe)).toEqual(s.recipe);
    expect(TONE_STARTS.some((s) => !s.recipe.holds)).toBe(true);
  });
});

describe('made tones as sound', () => {
  it('make three seamless loops, each about as loud as the others', () => {
    const { ctx } = offline(1);
    for (const character of TONE_CHARACTERS) {
      for (const thickness of [0, 0.8]) {
        const set = recipeSampleSet(ctx, { character, thickness, movement: 0.5 });
        expect(set.zones).toHaveLength(3);
        for (const z of set.zones) {
          const d = z.buffer.getChannelData(0);
          // The loop is the whole buffer: its last sample flows into its first.
          expect(z.loop).toEqual([0, z.buffer.duration]);
          let biggest = 0;
          for (let i = 1; i < d.length; i++) biggest = Math.max(biggest, Math.abs(d[i]! - d[i - 1]!));
          expect(Math.abs(d[0]! - d[d.length - 1]!)).toBeLessThanOrEqual(biggest * 1.001);
          const level = 20 * Math.log10(rms(z.buffer));
          expect(level, `${character} thickness ${thickness}`).toBeGreaterThan(-16);
          expect(level).toBeLessThan(-8);
        }
        // Thick tones are stereo: their voices spread left and right.
        expect(set.zones[1]!.buffer.numberOfChannels).toBe(thickness > 0 ? 2 : 1);
      }
    }
  });

  it('play an octave up or down, and fade in and out as the recipe says', () => {
    const { ctx } = offline(1);
    const plain = recipeSampleSet(ctx, { character: 'round' });
    const up = recipeSampleSet(ctx, { character: 'round', octave: 1, fadeIn: 0.5, fadeOut: 2 });
    expect(up.zones[1]!.root).toBeCloseTo(plain.zones[1]!.root - 12, 6);
    expect(up.zones[1]!.keys).toEqual([plain.zones[1]!.keys[0] - 12, plain.zones[1]!.keys[1] - 12]);
    expect(up.zones[1]!).toMatchObject({ attack: 0.5, release: 2 });
    // Same wave, so the same loops: changing the octave or the fades makes nothing new.
    expect(up.zones[1]!.buffer).toBe(plain.zones[1]!.buffer);
    const dies = recipeSampleSet(ctx, { character: 'round', holds: false, fadeOut: 0.7 });
    expect(dies.zones[0]).toMatchObject({ sustain: 0, decay: 0.7 });
  });

  it('keep only the last few loops while a student tries recipes', () => {
    const { ctx } = offline(1);
    const first = recipeSampleSet(ctx, { brightness: 0 }).zones[0]!.buffer;
    for (let i = 1; i <= 12; i++) recipeSampleSet(ctx, { brightness: i / 20 });
    expect(recipeSampleSet(ctx, { brightness: 0 }).zones[0]!.buffer).not.toBe(first);
  });
});

describe('made tones in Scenes', () => {
  const recipe = toneRecipe({ character: 'bright', thickness: 0.5, holds: false, fadeOut: 1.2 });
  const scene: LayersScene = {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Made',
    instrument: 'layers',
    layers: [{ id: 'pluck', name: 'My pluck', sound: madeToneSound(recipe), play: 'once' }],
    mappings: [],
    events: [{ from: 'heartbeat', to: 'pluck' }],
  };

  it('keep their recipe through Save and Upload', () => {
    const back = parseLayersScene(layersSceneToJSON(scene));
    expect(recipeOf(back.layers[0]!.sound)).toEqual(recipe);
    expect(back.layers[0]!.sound).toEqual({ tone: 'pluck', recipe });
  });

  it('can be written by hand: a recipe alone, or a short one', () => {
    const [layer] = parseLayers([{ id: 'hum', sound: { recipe: { character: 'round', brightness: 0.3 } }, play: 'hold' }]);
    expect(layer!.sound).toEqual({ tone: 'soft', recipe: { ...DEFAULT_RECIPE, character: 'round', brightness: 0.3 } });
    expect(() => parseLayers([{ id: 'hum', sound: { recipe: { character: 'loud' } }, play: 'hold' }])).toThrow(/Layer 1: The tone's recipe: "character" must be one of/);
  });

  it('need no file: a .scene.json is enough', () => {
    const library = new SoundLibrary();
    expect(library.has(scene.layers[0]!.sound)).toBe(true);
    expect(needsZip(scene, library)).toBe(false);
  });

  it('count as a change of sound when the recipe changes', () => {
    const a: Layer[] = [{ id: 'x', name: 'X', sound: madeToneSound({ character: 'round' }), play: 'hold' }];
    const b: Layer[] = [{ id: 'x', name: 'X', sound: madeToneSound({ character: 'round', brightness: 0.9 }), play: 'hold' }];
    expect(sameLayers(a, a.map((l) => ({ ...l })))).toBe(true);
    expect(sameLayers(a, b)).toBe(false);
  });

  it('play in a Layers instrument with or without a sound library', async () => {
    const library = new SoundLibrary();
    const { ctx } = offline(0.1);
    const set = await library.resolve(ctx, madeToneSound(recipe));
    expect(set.source).toBe('tone');
    expect(set.zones[0]!.sustain).toBe(0);
    const inst = await instruments.layers.create(ctx);
    await inst.applyScene!(scene);
    expect(inst.triggers.map((t) => t.name)).toEqual(['pluck']);
    expect((inst as unknown as { problems: Map<string, string> }).problems.size).toBe(0);
  });

  it('a signal holds its tone, even one made to die away', async () => {
    const { fake, ctx } = offline(4);
    const library = new SoundLibrary();
    const layers: Layer[] = [{ id: 'hum', name: 'Hum', sound: madeToneSound({ character: 'round', holds: false, fadeIn: 0, fadeOut: 0.3 }), play: 'hold' }];
    const inst = await createLayers(ctx, { layers, resolve: (s) => library.resolve(ctx, s) });
    inst.output.connect(ctx.destination);
    inst.set('hum', 1, 0);
    const out = await fake.startRendering();
    const early = measure(out, 0.8, 1.2);
    const late = measure(out, 3.4, 3.9);
    expect(early.peakDb).toBeGreaterThan(-30);
    expect(late.peak).toBeGreaterThan(early.peak * 0.8);
  });

  it('an event tone that dies away is gone well before the next', async () => {
    const { fake, ctx } = offline(3);
    const library = new SoundLibrary();
    const layers: Layer[] = [{ id: 'blip', name: 'Blip', sound: madeToneSound({ character: 'soft', holds: false, fadeIn: 0, fadeOut: 0.4 }), play: 'once' }];
    const inst = await createLayers(ctx, { layers, resolve: (s) => library.resolve(ctx, s) });
    inst.output.connect(ctx.destination);
    inst.trigger('blip', 0.1, 1);
    const out = await fake.startRendering();
    const hit = measure(out, 0.1, 0.2);
    expect(hit.peakDb).toBeGreaterThan(-30);
    expect(measure(out, 1, 1.5).peak).toBeLessThan(hit.peak * 0.05);
  });
});

describe('made tones in the Layer type', () => {
  it('lets a typed layer carry a recipe (what a Layers Scene with Create a tone holds)', () => {
    // A literal, as a student writes it or as parseLayersScene returns it: the type
    // check (npm run check) fails here if LayerSound has no `recipe`.
    const layer: Layer = {
      id: 'glow',
      name: 'Glow',
      sound: { tone: 'pad', recipe: { ...DEFAULT_RECIPE, character: 'round', brightness: 0.3 } },
      play: 'hold',
    };
    expect(recipeOf(layer.sound)?.character).toBe('round');
    const made: Layer['sound'] = madeToneSound({ character: 'bright' });
    expect(recipeOf(made)?.character).toBe('bright');
  });
});
