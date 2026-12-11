import { afterEach, describe, expect, it, vi } from 'vitest';
import { play } from 'blueprint-sound';
import type { Scene } from 'blueprint-sound';
import { FakeBio } from './scene-helpers.js';
import { mixAudio, stubInstruments } from './scene-mix-helpers.js';

const scene = (extra: Partial<Scene> = {}): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Test',
  instrument: 'heart-breath',
  mappings: [{ from: 'breath', to: 'swell' }],
  events: [{ from: 'heartbeat', to: 'beat' }],
  ...extra,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('play(): pause() and resume()', () => {
  it('fades out on pause and back to the scene volume on resume', async () => {
    const { audio, ctx, gains } = mixAudio(2);
    stubInstruments(ctx);
    const playing = await play('heart-breath', new FakeBio(), audio, scene({ volume: 0.6 }));
    const level = gains[0]!;
    expect(playing.paused).toBe(false);

    playing.pause();
    expect(playing.paused).toBe(true);
    expect(level.gain.lastTarget).toMatchObject({ type: 'target', value: 0, time: 2 });
    expect(level.gain.lastTarget?.timeConstant).toBeCloseTo(0.1);

    ctx.currentTime = 5;
    playing.resume(1.5);
    expect(playing.paused).toBe(false);
    expect(level.gain.lastTarget).toMatchObject({ type: 'target', value: 0.6, time: 5 });
    expect(level.gain.lastTarget?.timeConstant).toBeCloseTo(0.5);
  });

  it('keeps following the body while paused, so resume plays the body as it is now', async () => {
    const { audio, ctx } = mixAudio();
    const made = stubInstruments(ctx);
    const bio = new FakeBio();
    const playing = await play('heart-breath', bio, audio, scene());
    playing.pause();
    bio.tick({ breath: 0.9 });
    expect(made[0]!.inst.last.get('swell')).toBeCloseTo(0.9);
  });

  it('stays silent when the volume changes while paused, and resumes to the new volume', async () => {
    const { audio, ctx, gains } = mixAudio();
    stubInstruments(ctx);
    const playing = await play('heart-breath', new FakeBio(), audio, scene({ volume: 0.8 }));
    const level = gains[0]!;
    playing.pause();
    playing.runner.update(scene({ volume: 0.3 }));
    expect(level.gain.target).toBe(0);
    playing.resume();
    expect(level.gain.target).toBe(0.3);
  });

  it('ignores a second pause, a resume without pause, and both after stop()', async () => {
    vi.useFakeTimers();
    const { audio, ctx, gains } = mixAudio();
    stubInstruments(ctx);
    const playing = await play('heart-breath', new FakeBio(), audio, scene());
    const level = gains[0]!;
    playing.resume();
    expect(level.gain.events).toEqual([{ type: 'target', value: 0.8, time: 0, timeConstant: 0.05 }]);
    playing.pause();
    const count = level.gain.events.length;
    playing.pause();
    expect(level.gain.events.length).toBe(count);
    playing.stop();
    const afterStop = level.gain.events.length;
    playing.resume();
    playing.pause();
    expect(level.gain.events.length).toBe(afterStop);
  });

  it('treats a bad fade length as the default', async () => {
    const { audio, ctx, gains } = mixAudio();
    stubInstruments(ctx);
    const playing = await play('heart-breath', new FakeBio(), audio, scene());
    playing.pause(-1);
    expect(gains[0]!.gain.lastTarget?.timeConstant).toBeCloseTo(0.1);
  });
});
