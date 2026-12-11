import { afterEach, describe, expect, it, vi } from 'vitest';
import { instruments, play } from 'blueprint-sound';
import type { InstrumentId, LoadedPackRef, Scene } from 'blueprint-sound';
import { FakeBio, fakeAudio, fakeInstrument, fakeNode } from './scene-helpers.js';

const scene = (extra: Partial<Scene> = {}): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Test',
  instrument: 'heart-breath',
  mappings: [{ from: 'breath', to: 'swell' }],
  events: [{ from: 'heartbeat', to: 'beat' }],
  ...extra,
});

/** Make instruments[id].create() return a fake instrument. */
function stubCreate(id: InstrumentId = 'heart-breath', inputs?: Record<string, number>, triggers?: string[], context?: unknown) {
  const output = fakeNode({ context });
  const inst = fakeInstrument({ id, inputs, triggers, output: output as unknown as AudioNode });
  const create = vi.spyOn(instruments[id], 'create').mockResolvedValue(inst);
  return { inst, output, create };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('play()', () => {
  it('creates the instrument, connects it through a level to the audio input and runs the scene', async () => {
    const { audio, ctx, param, input } = fakeAudio(10);
    const { inst, output, create } = stubCreate('heart-breath', undefined, undefined, ctx);
    const bio = new FakeBio();
    const playing = await play('heart-breath', bio, audio, scene({ volume: 0.5 }));

    expect(create).toHaveBeenCalledWith(audio.ctx, undefined);
    expect(playing.instrument).toBe(inst);
    const level = ctx.created[0];
    expect(output.connections).toEqual([level]);
    expect((level as ReturnType<typeof fakeNode>).connections).toEqual([input]);
    expect(param.value).toBe(0.5);

    bio.tick({ breath: 0.3 });
    expect(inst.of('set', 'swell').at(-1)!.value).toBeCloseTo(0.3);
    expect(inst.of('set', 'swell').at(-1)!.time).toBe(10); // the audio clock
    bio.emit('heartbeat', { time: bio.time + 0.04, bpm: 60, count: 1, strength: 0.9 });
    expect(inst.of('trigger', 'beat')[0]!.time).toBeCloseTo(10.04);
  });

  it("runs the instrument's default scene when none is given", async () => {
    stubCreate();
    const { audio, param } = fakeAudio();
    const playing = await play('heart-breath', new FakeBio(), audio);
    expect(playing.runner.scene).toEqual({ ...instruments['heart-breath'].defaultScene });
    expect(param.value).toBe(0.8);
  });

  it('changes the volume live through runner.update()', async () => {
    stubCreate();
    const { audio, ctx, param } = fakeAudio(3);
    const playing = await play('heart-breath', new FakeBio(), audio, scene());
    ctx.currentTime = 4;
    playing.runner.update(scene({ volume: 0.25 }));
    expect(param.events.at(-1)).toEqual({ type: 'target', value: 0.25, time: 4 });
  });

  it('stop() fades out, then disconnects and disposes', async () => {
    vi.useFakeTimers();
    const { inst, output } = stubCreate();
    const { audio, ctx, param } = fakeAudio(1);
    const bio = new FakeBio();
    const playing = await play('heart-breath', bio, audio, scene());
    playing.stop();
    playing.stop();
    expect(bio.listeners()).toBe(0);
    expect(param.events.at(-1)).toEqual({ type: 'target', value: 0, time: 1 });
    expect(inst.disposed).toBe(false);
    vi.runAllTimers();
    expect(inst.disposed).toBe(true);
    expect(output.connections).toEqual([]);
    expect((ctx.created[0] as ReturnType<typeof fakeNode>).connections).toEqual([]);
  });

  it('refuses a scene for another instrument before creating anything', async () => {
    const { create } = stubCreate();
    const { audio } = fakeAudio();
    await expect(play('heart-breath', new FakeBio(), audio, scene({ instrument: 'mood-pad' }))).rejects.toThrow(
      /is for 'mood-pad', not 'heart-breath'\. Play it with play\('mood-pad'/,
    );
    await expect(play('heart-breath', new FakeBio(), audio, { ...scene(), mappings: [{ from: 'nope' as never, to: 'x' }] })).rejects.toThrow(
      /Mapping 1 reads 'nope'/,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses an unknown instrument id', async () => {
    const { audio } = fakeAudio();
    await expect(play('theremin' as never, new FakeBio(), audio)).rejects.toThrow(/'theremin' is not an instrument/);
  });

  it("starts a Drone Pack with its pack's own mappings and oneshots", async () => {
    const { create } = stubCreate('drone-pack', { low: 0.5, high: 0.5 }, ['eda.burst']);
    const { audio } = fakeAudio();
    const pack: LoadedPackRef = {
      baseUrl: 'https://example.test/packs/mine/',
      manifest: {
        format: 'blueprint-sound/pack',
        version: 1,
        id: 'mine',
        name: 'My pack',
        key: 'D',
        tuning: 440,
        sampleRate: 48000,
        license: 'CC0-1.0',
        layers: [],
        oneshots: { 'eda.burst': ['burst.wav'] },
        defaultMappings: [{ from: 'calm', to: 'low' }, { from: 'focus', to: 'high' }],
      },
    };
    const playing = await play('drone-pack', new FakeBio(), audio, undefined, { pack });
    expect(create).toHaveBeenCalledWith(audio.ctx, { pack });
    expect(playing.runner.scene).toMatchObject({
      name: 'My pack',
      instrument: 'drone-pack',
      pack: 'mine',
      mappings: [{ from: 'calm', to: 'low' }, { from: 'focus', to: 'high' }],
      events: [{ from: 'eda.burst', to: 'eda.burst' }],
    });
  });
});
