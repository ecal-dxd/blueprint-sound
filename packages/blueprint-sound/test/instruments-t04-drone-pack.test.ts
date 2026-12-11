import { afterEach, describe, expect, it, vi } from 'vitest';
import { OUTPUT_GAIN, dronePack, equalPower } from '../src/instruments/drone-pack.js';
import { loadPack } from '../src/packs/index.js';
import { FakeAudioBufferSourceNode, measure, offline } from './instruments-t04-fake-audio.js';
import { BURST_HZ, LAYER_AMP, LAYER_HZ, PACK_URL, amplitudeAt, mockFetch, tinyPackFiles } from './instruments-t04-fixtures.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

async function makeDrone(seconds: number) {
  const requested = mockFetch(tinyPackFiles());
  const pack = await loadPack(PACK_URL);
  const { fake, ctx } = offline(seconds);
  const drone = await dronePack.create(ctx, { pack });
  drone.output.connect(ctx.destination);
  return { fake, ctx, drone, requested };
}

const amp = (out: { getChannelData(c: number): Float32Array; sampleRate: number }, hz: number, from: number, to: number) =>
  amplitudeAt(out.getChannelData(0), out.sampleRate, hz, from, to);

describe('Drone Pack', () => {
  it('describes the starter scene', () => {
    expect(dronePack.id).toBe('drone-pack');
    expect(dronePack.defaultScene.mappings.map((m) => `${m.from}→${m.to}`)).toEqual([
      'theta→sub',
      'calm→body',
      'coherence→air',
      'beta→tension',
    ]);
    expect(dronePack.defaultScene.events).toEqual([{ from: 'eda.burst', to: 'eda.burst' }]);
  });

  it('loads a pack: one input per layer, one trigger per one-shot event', async () => {
    const { drone, requested } = await makeDrone(1);
    expect(drone.inputs.map((i) => i.name)).toEqual(['sub', 'body', 'air', 'tension']);
    expect(drone.inputs.map((i) => i.label)).toEqual(['Sub', 'Body', 'Air', 'Tension']);
    expect(drone.triggers.map((t) => t.name)).toEqual(['eda.burst']);
    expect(drone.label).toBe('Drone Pack: Tiny test pack');
    expect(requested.map((u) => u.slice(PACK_URL.length)).sort()).toEqual(
      ['air.wav', 'body.wav', 'burst-1.wav', 'burst-2.wav', 'pack.json', 'sub.wav', 'tension.wav'].sort(),
    );
  });

  it('fails with a clear message when a layer file is missing', async () => {
    const files = tinyPackFiles();
    delete files['air.wav'];
    mockFetch(files);
    const pack = await loadPack(PACK_URL);
    const { ctx } = offline(1);
    await expect(dronePack.create(ctx, { pack })).rejects.toThrow(/Could not load the sound file 'air\.wav' of the pack 'tiny'.*404/);
  });

  it('loops every layer between loopStart and loopEnd without a seam', async () => {
    const { fake } = await makeDrone(4);
    const sources = [...fake.nodes].filter((n): n is FakeAudioBufferSourceNode => n instanceof FakeAudioBufferSourceNode);
    expect(sources).toHaveLength(4);
    for (const s of sources) {
      expect(s.loop).toBe(true);
      expect(s.loopStart).toBe(0.25);
      expect(s.loopEnd).toBe(1.25);
    }
    const out = await fake.startRendering();
    // The files last 1.25 s; well past that, every layer still sounds at the same level.
    const level = equalPower(0.5) * OUTPUT_GAIN * LAYER_AMP;
    for (const hz of Object.values(LAYER_HZ)) {
      expect(amp(out, hz, 0.75, 1.25)).toBeCloseTo(level, 2);
      expect(amp(out, hz, 3.0, 4.0)).toBeCloseTo(level, 2);
    }
    expect(measure(out).nan).toBe(false);
  });

  it('loops without a click at the loop point', async () => {
    const { fake, drone } = await makeDrone(4);
    for (const id of ['sub', 'body', 'air']) drone.set(id, 0, 0);
    drone.set('tension', 1, 0);
    const out = await fake.startRendering();
    // The loop wraps at 1.25, 2.25 and 3.25 s. Sample-to-sample steps must stay as small as the sine's own.
    const data = out.getChannelData(0);
    const sineStep = OUTPUT_GAIN * LAYER_AMP * 2 * Math.PI * (LAYER_HZ.tension / out.sampleRate);
    let maxStep = 0;
    for (let i = Math.floor(1.5 * out.sampleRate); i < data.length; i++) maxStep = Math.max(maxStep, Math.abs(data[i]! - data[i - 1]!));
    expect(maxStep).toBeLessThan(sineStep * 1.05);
    expect(amp(out, LAYER_HZ.tension, 2, 2.5)).toBeCloseTo(OUTPUT_GAIN * LAYER_AMP, 3);
  });

  it('maps inputs to layer levels with an equal-power curve', async () => {
    const { fake, drone } = await makeDrone(3);
    drone.set('sub', 1, 0.5);
    drone.set('body', 0.5, 0.5);
    drone.set('air', 0, 0.5);
    drone.set('tension', 0.25, 0.5);
    const out = await fake.startRendering();
    const g = OUTPUT_GAIN * LAYER_AMP;
    expect(amp(out, LAYER_HZ.sub, 2, 3)).toBeCloseTo(g * 1, 2);
    expect(amp(out, LAYER_HZ.body, 2, 3)).toBeCloseTo(g * Math.SQRT1_2, 2);
    expect(amp(out, LAYER_HZ.air, 2, 3)).toBeLessThan(0.001);
    expect(amp(out, LAYER_HZ.tension, 2, 3)).toBeCloseTo(g * Math.sin(Math.PI / 8), 2);
  });

  it('plays a one-shot at the trigger time, taking the pack sounds in turn', async () => {
    const { fake, drone } = await makeDrone(3);
    for (const id of ['sub', 'body', 'air', 'tension']) drone.set(id, 0, 0);
    drone.trigger('eda.burst', 1.5, 1);
    drone.trigger('eda.burst', 2.5, 1);
    drone.trigger('heartbeat', 1, 1); // not in this pack: ignored
    const shots = [...fake.nodes].filter((n): n is FakeAudioBufferSourceNode => n instanceof FakeAudioBufferSourceNode && !n.loop);
    expect(shots.map((s) => s.startedAt)).toEqual([1.5, 2.5]);
    expect(shots[0]!.buffer).not.toBe(shots[1]!.buffer);
    const out = await fake.startRendering();
    expect(amp(out, BURST_HZ, 1.2, 1.5)).toBeLessThan(0.002);
    expect(amp(out, BURST_HZ, 1.5, 1.6)).toBeGreaterThan(0.05);
    const onset = out.getChannelData(0).findIndex((_, i, d) => i > 1.4 * out.sampleRate && Math.abs(d[i]!) > 0.01);
    expect(onset / out.sampleRate).toBeGreaterThanOrEqual(1.5);
    expect(onset / out.sampleRate).toBeLessThan(1.51);
    expect(measure(out).peakDb).toBeLessThan(-6);
  });

  it('fades a layer over about 2 s when its signal is lost, and brings it back', async () => {
    const { fake, drone } = await makeDrone(7);
    drone.setLost('body', true, 2);
    drone.setLost('body', true, 2.5); // repeated calls change nothing
    drone.setLost('body', false, 5);
    const out = await fake.startRendering();
    const before = amp(out, LAYER_HZ.body, 1.5, 2);
    expect(amp(out, LAYER_HZ.body, 2, 2.1)).toBeGreaterThan(before * 0.8); // no jump
    expect(amp(out, LAYER_HZ.body, 2.9, 3.1)).toBeGreaterThan(before * 0.1); // still fading after 1 s
    expect(amp(out, LAYER_HZ.body, 4.2, 4.6)).toBeLessThan(before * 0.05); // gone after about 2 s
    expect(amp(out, LAYER_HZ.body, 6.5, 7)).toBeCloseTo(before, 2); // back
    // The other layers did not move.
    expect(amp(out, LAYER_HZ.sub, 4.2, 4.6)).toBeCloseTo(amp(out, LAYER_HZ.sub, 1.5, 2), 3);
  });

  it('disposes cleanly', async () => {
    const { drone } = await makeDrone(1);
    drone.dispose();
    drone.dispose();
    drone.set('body', 1, 0);
    drone.trigger('eda.burst', 0);
  });
});
