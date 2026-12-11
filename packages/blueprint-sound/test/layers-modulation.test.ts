import { describe, expect, it } from 'vitest';
import {
  createLayers,
  LAYER_PARAM_DEFAULTS,
  LAYER_PARAMS,
  paramInput,
  parseLayersScene,
  parseParamInput,
  runLayers,
  SoundLibrary,
  type Layer,
  type LayersScene,
} from '../src/layers/index.js';
import { measure, offline } from './instruments-t04-fake-audio.js';
import { sineWav } from './layers-fixtures.js';
import { FakeBio } from './scene-helpers.js';

const blob = (bytes: Uint8Array) => new Blob([bytes as BlobPart]);

/** A hold layer playing a sine, its volume up from the start. */
async function sine(seconds: number, hz: number) {
  const { fake, ctx } = offline(seconds);
  const library = new SoundLibrary();
  await library.add([['tone.wav', blob(sineWav(hz, 1))]]);
  const layer: Layer = { id: 'tone', name: 'Tone', sound: { file: 'tone.wav' }, play: 'hold' };
  const inst = await createLayers(ctx, { layers: [layer], resolve: (s) => library.resolve(ctx, s) });
  inst.output.connect(ctx.destination);
  inst.set('tone', 1, 0);
  return { fake, inst };
}

/** Zero crossings per second on the left channel: twice the frequency. */
function frequency(out: { getChannelData(c: number): Float32Array; sampleRate: number }, from: number, to: number) {
  const d = out.getChannelData(0);
  const a = Math.floor(from * out.sampleRate);
  const b = Math.floor(to * out.sampleRate);
  let n = 0;
  for (let i = a + 1; i < b; i++) if ((d[i - 1]! < 0) !== (d[i]! < 0)) n++;
  return n / 2 / (to - from);
}

describe('Layers modulation', () => {
  it('a centred layer is as loud as before the panner', async () => {
    const { fake } = await sine(1.2, 200);
    const out = await fake.startRendering();
    // A 0.5 sine, times the output trim (0.4), at full level on both channels.
    expect(measure(out, 0.9, 1.2).rms).toBeCloseTo((0.5 * 0.4) / Math.SQRT2, 2);
  });

  it('gives every layer pitch, brightness, pan and space inputs that rest at their default', async () => {
    const { inst } = await sine(0.1, 200);
    const params = inst.inputs.filter((i) => i.name.startsWith('tone.'));
    expect(params.map((i) => [i.name, i.default])).toEqual(LAYER_PARAMS.map((p) => [`tone.${p}`, LAYER_PARAM_DEFAULTS[p]]));
    expect(params[0]!.label).toBe('Tone · pitch');
    expect(parseParamInput('rain-2.space')).toEqual({ layer: 'rain-2', param: 'space' });
    expect(parseParamInput('rain')).toBeNull();
    expect(parseParamInput('rain.volume')).toBeNull();
    expect(paramInput('rain', 'pan')).toBe('rain.pan');
  });

  it('pitch moves the note up to an octave either way', async () => {
    const { fake, inst } = await sine(1.6, 200);
    inst.set('tone.pitch', 1, 0.6);
    const out = await fake.startRendering();
    expect(frequency(out, 0.1, 0.5)).toBeCloseTo(200, -1);
    expect(frequency(out, 1.1, 1.5)).toBeCloseTo(400, -1);
  });

  it('brightness closes a low-pass filter; at 1 the sound is as before', async () => {
    const { fake, inst } = await sine(1.6, 1500);
    inst.set('tone.brightness', 0, 0.6);
    const out = await fake.startRendering();
    const open = measure(out, 0.2, 0.5).rms;
    const closed = measure(out, 1.1, 1.5).rms;
    expect(closed).toBeLessThan(open * 0.1);
  });

  it('pan moves the sound from left to right', async () => {
    const { fake, inst } = await sine(1, 200);
    inst.set('tone.pan', 0, 0);
    const out = await fake.startRendering();
    const left = out.getChannelData(0).slice(4000, 7000);
    const right = out.getChannelData(1).slice(4000, 7000);
    const rms = (d: Float32Array) => Math.sqrt(d.reduce((s, x) => s + x * x, 0) / d.length);
    expect(rms(right)).toBeLessThan(rms(left) * 0.05);
  });

  it('space sends the layer into a reverb that rings on after it stops', async () => {
    const dry = await sine(1.6, 300);
    dry.inst.set('tone', 0, 0.5);
    const wet = await sine(1.6, 300);
    wet.inst.set('tone.space', 1, 0);
    wet.inst.set('tone', 0, 0.5);
    const [a, b] = await Promise.all([dry.fake.startRendering(), wet.fake.startRendering()]);
    // (The test's reverb is short: it keeps only the first quarter second of the room.)
    expect(measure(b, 0.9, 1.1).rms).toBeGreaterThan(measure(a, 0.9, 1.1).rms * 3);
    expect(measure(b, 0, 1.6).nan).toBe(false);
  });

  it('when its signal is lost, a parameter drifts back to its default, then returns', async () => {
    const { fake, inst } = await sine(4.5, 1500);
    inst.set('tone.brightness', 0, 0);
    inst.setLost('tone.brightness', true, 1);
    // A value sent while lost waits for the signal to come back.
    inst.set('tone.brightness', 0, 2);
    inst.setLost('tone.brightness', false, 3);
    const out = await fake.startRendering();
    const closed = measure(out, 0.5, 0.95).rms;
    const back = measure(out, 2.5, 2.95).rms;
    expect(back).toBeGreaterThan(closed * 5);
    // Not a jump: half a second after the loss it is still on its way.
    expect(measure(out, 1.1, 1.2).rms).toBeLessThan(back);
    expect(measure(out, 4.2, 4.5).rms).toBeLessThan(back * 0.2);
  });

  it('keeps its parameters when its sound changes', async () => {
    const { ctx } = offline(0.2);
    const library = new SoundLibrary();
    const layer: Layer = { id: 'pad', name: 'Pad', sound: { tone: 'soft' }, play: 'hold' };
    const inst = await createLayers(ctx, { layers: [layer], resolve: (s) => library.resolve(ctx, s) });
    inst.set('pad.pan', 0, 0);
    await inst.setLayers([{ ...layer, sound: { tone: 'pad' } }]);
    // No error and the inputs are still there.
    expect(inst.inputs.map((i) => i.name)).toContain('pad.pan');
  });

  it('runs from a Scene: a modulation is a plain mapping to "layer.param"', async () => {
    const scene = parseLayersScene({
      format: 'blueprint-sound/scene',
      version: 1,
      name: 'Pad',
      instrument: 'layers',
      layers: [{ id: 'pad', name: 'Pad', sound: { tone: 'pad' }, play: 'hold' }],
      mappings: [
        { from: 'calm', to: 'pad' },
        { from: 'breath', to: 'pad.brightness', outRange: [0.3, 1] },
      ],
      events: [],
    }) as LayersScene;
    const { ctx } = offline(0.2);
    const library = new SoundLibrary();
    const inst = await createLayers(ctx, { layers: scene.layers, resolve: (s) => library.resolve(ctx, s) });
    const calls: [string, number][] = [];
    const set = inst.set.bind(inst);
    inst.set = (input, value, time) => {
      calls.push([input, value]);
      set(input, value, time);
    };
    const bio = new FakeBio();
    const runner = runLayers(bio, inst, scene);
    bio.tick({ calm: 0.5, breath: 0 });
    expect(calls).toContainEqual(['pad.brightness', 0.3]);
    runner.stop();
  });
});
