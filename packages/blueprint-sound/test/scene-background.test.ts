// Background sounds: a Scene's `background` list holds inputs at a volume,
// with no data, in every step or in chosen playlist steps.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { backgroundOf, parseScene, runScene, sceneToJSON, withBackground } from 'blueprint-sound';
import type { Background, Mapping, Scene } from 'blueprint-sound';
import { FakeBio, fakeInstrument } from './scene-helpers.js';

const STEPS = ['Rest', 'Stress', 'Recovery'];

const scene = (background: unknown[], mappings: Scene['mappings'] = []): Scene =>
  ({ format: 'blueprint-sound/scene', version: 1, name: 'Background', instrument: 'heart-breath', mappings, events: [], background }) as Scene;

const errorFor = (background: unknown): string => {
  try {
    parseScene({ ...scene([]), background });
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('parseScene did not throw');
};

/** A FakeBio whose frames say which playlist step plays (null: no playlist). */
function playlistBio() {
  const bio = new FakeBio();
  const playing = { step: null as string | null };
  bio.onFrame((frame) => {
    (frame as { raw?: unknown }).raw = playing.step
      ? {
          mode: 'playlist',
          playlist_state: { isActive: true, playlistId: 'p1', playlistName: 'P', currentStepIndex: STEPS.indexOf(playing.step), totalSteps: 3, currentStepName: playing.step },
        }
      : { mode: 'preset' };
  });
  return { bio, playing };
}

afterEach(() => vi.restoreAllMocks());

describe('parseScene: background', () => {
  it('keeps the list, in a readable order, after the events', () => {
    const parsed = parseScene(scene([{ steps: ['Rest'], volume: 0.5, to: 'swell', name: 'Rain', extra: 1 }]));
    expect(backgroundOf(parsed)).toEqual([{ name: 'Rain', to: 'swell', volume: 0.5, steps: ['Rest'], extra: 1 }]);
    const json = sceneToJSON(parsed);
    expect(json.indexOf('"background"')).toBeGreaterThan(json.indexOf('"events"'));
    expect(parseScene(JSON.parse(json))).toEqual(parsed);
  });

  it('has no background when the field is absent', () => {
    const parsed = parseScene({ format: 'blueprint-sound/scene', version: 1, instrument: 'heart-breath', mappings: [] });
    expect(backgroundOf(parsed)).toEqual([]);
    expect('background' in parsed).toBe(false);
  });

  it('explains what is wrong', () => {
    expect(errorFor({ to: 'swell' })).toBe('"background" must be a list: [ { "to": "rain", "volume": 0.6 }, ... ].');
    expect(errorFor([{ volume: 0.5 }])).toMatch(/^Background 1 has no "to"/);
    expect(errorFor([{ to: 'swell' }])).toBe('Background 1: "volume" must be a number from 0 to 1, like { "to": "rain", "volume": 0.6 }. It is missing.');
    expect(errorFor([{ to: 'swell', volume: 2 }])).toMatch(/It is 2\.$/);
    expect(errorFor([{ to: 'swell', volume: 0.5, steps: 'Rest' }])).toMatch(/^Background 1: "steps" must be a list of playlist step names/);
  });

  it('checks the steps of mappings and event mappings too', () => {
    expect(() => parseScene({ ...scene([]), mappings: [{ from: 'calm', to: 'swell', steps: [1] }] })).toThrow(/^Mapping 1: "steps" must be a list/);
    expect(() => parseScene({ ...scene([]), events: [{ from: 'heartbeat', to: 'beat', steps: 'Rest' }] })).toThrow(/^Event mapping 1: "steps" must be a list/);
  });

  it('withBackground sets or takes off the list', () => {
    const s = scene([]);
    const b: Background = { to: 'swell', volume: 0.4 };
    expect(backgroundOf(withBackground(s, [b]))).toEqual([b]);
    expect('background' in withBackground(withBackground(s, [b]), [])).toBe(false);
  });
});

describe('runScene: background', () => {
  it('holds its input at its volume, with no frame at all', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ to: 'swell', volume: 0.35 }]));
    expect(inst.last.get('swell')).toBe(0.35);
  });

  it('keeps playing while signals are lost', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ to: 'swell', volume: 0.5 }]));
    bio.setLost({ breath: 'detached', bpm: 'detached' }, 'disconnected');
    bio.run(3);
    expect(inst.of('setLost')).toEqual([]);
    expect(inst.last.get('swell')).toBe(0.5);
  });

  it('plays only in its steps, fading in and out', () => {
    const { bio, playing } = playlistBio();
    const inst = fakeInstrument();
    playing.step = 'Rest';
    runScene(bio, inst, scene([{ to: 'swell', volume: 0.5, steps: ['Stress'] }]));
    bio.run(2);
    expect(inst.of('setLost', 'swell').map((c) => c.value)).toEqual([true]);
    playing.step = 'Stress';
    bio.tick();
    expect(inst.of('setLost', 'swell').map((c) => c.value)).toEqual([true, false]);
    expect(inst.last.get('swell')).toBe(0.5);
  });

  it('a mapping for the same input takes over in its steps', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { bio, playing } = playlistBio();
    const inst = fakeInstrument();
    playing.step = 'Rest';
    runScene(bio, inst, scene([{ to: 'swell', volume: 0.5 }], [{ from: 'calm', to: 'swell', steps: ['Stress'] } as Mapping]));
    bio.run(2, { calm: 0.9 });
    expect(inst.last.get('swell')).toBe(0.5);
    playing.step = 'Stress';
    bio.run(2);
    expect(inst.last.get('swell')).toBeCloseTo(0.9);
    playing.step = 'Recovery';
    bio.run(1);
    expect(inst.last.get('swell')).toBe(0.5);
    expect(warn).not.toHaveBeenCalled();
  });

  it('skips a muted background, and one for an input the instrument does not have', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const inst = fakeInstrument();
    runScene(new FakeBio(), inst, scene([{ to: 'swell', volume: 0.5, enabled: false }, { to: 'nope', volume: 0.5 }]));
    expect(inst.last.get('swell')).toBe(0.2);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^blueprint-sound: Background 2 plays 'nope', but Fake Instrument has no input with that name/));
  });

  it('a background taken off goes back to the default', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    const runner = runScene(bio, inst, scene([{ to: 'swell', volume: 0.9 }]));
    expect(inst.last.get('swell')).toBe(0.9);
    runner.update(scene([]));
    expect(inst.last.get('swell')).toBe(0.2);
  });
});
