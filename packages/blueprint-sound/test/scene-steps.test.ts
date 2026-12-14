// Own sound per playlist step: a mapping's `steps` field, and the runner
// playing it only while SimData plays one of those steps.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseScene, playsInStep, runScene, sceneToJSON, stepsOf, withSteps } from 'blueprint-sound';
import type { EventMapping, Mapping, PlaylistInfo, Scene } from 'blueprint-sound';
import { FakeBio, fakeInstrument } from './scene-helpers.js';

const STEPS = ['Rest', 'Stress', 'Recovery'];

const scene = (mappings: Scene['mappings'], events: Scene['events'] = []): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Steps',
  instrument: 'heart-breath',
  mappings,
  events,
});

const info = (stepName: string): PlaylistInfo => ({
  id: 'p1',
  name: 'Stress and recovery',
  step: Math.max(0, STEPS.indexOf(stepName)),
  stepName,
  steps: STEPS.length,
  stepTime: 1,
  stepDuration: 20,
  time: 1,
  duration: 75,
  transition: null,
  recording: '',
});

/** SimData's frame while a playlist plays this step. */
const rawFor = (step: string) => ({
  mode: 'playlist',
  playlist_state: {
    isActive: true,
    playlistId: 'p1',
    playlistName: 'Stress and recovery',
    currentStepIndex: STEPS.indexOf(step),
    totalSteps: STEPS.length,
    currentStepName: step,
    stepElapsedSeconds: 1,
    stepDurationSeconds: 20,
  },
});

/**
 * A FakeBio whose frames say which playlist step plays (null: no playlist).
 * Call before runScene, so frames carry the step before the runner reads them.
 */
function playlistBio() {
  const bio = new FakeBio();
  const playing = { step: null as string | null };
  bio.onFrame((frame) => {
    (frame as { raw?: unknown }).raw = playing.step ? rawFor(playing.step) : { mode: 'preset' };
  });
  return { bio, playing };
}

afterEach(() => vi.restoreAllMocks());

describe('stepsOf, playsInStep, withSteps', () => {
  it('reads the steps a mapping names; none, an empty list or a wrong type mean every step', () => {
    expect(stepsOf({ from: 'calm', to: 'swell' })).toBeNull();
    expect(stepsOf({ from: 'calm', to: 'swell', steps: [] } as Mapping)).toBeNull();
    expect(stepsOf({ from: 'calm', to: 'swell', steps: 'Stress' } as unknown as Mapping)).toBeNull();
    expect(stepsOf({ from: 'calm', to: 'swell', steps: [' Stress ', '', 3, 'Rest'] } as unknown as Mapping)).toEqual(['Stress', 'Rest']);
  });

  it('plays without a playlist, without steps, and in its own steps (names match without case)', () => {
    const m = { from: 'calm', to: 'swell', steps: ['Stress'] } as Mapping;
    expect(playsInStep(m, null)).toBe(true);
    expect(playsInStep({ from: 'calm', to: 'swell' }, info('Rest'))).toBe(true);
    expect(playsInStep(m, info('stress'))).toBe(true);
    expect(playsInStep(m, info('Rest'))).toBe(false);
  });

  it('sets or takes off the steps, keeping the rest of the mapping', () => {
    const m: Mapping = { from: 'calm', to: 'swell', smoothing: 0.5 };
    const some = withSteps(m, ['Stress', 'Rest']);
    expect(some).toEqual({ from: 'calm', to: 'swell', smoothing: 0.5, steps: ['Stress', 'Rest'] });
    expect(withSteps(some, null)).toEqual(m);
    expect(withSteps(some, [])).toEqual(m);
    expect(m).toEqual({ from: 'calm', to: 'swell', smoothing: 0.5 });
  });
});

describe('Scene files keep the steps', () => {
  it('parseScene and sceneToJSON keep `steps` on mappings and event mappings', () => {
    const parsed = parseScene(
      scene([{ from: 'calm', to: 'swell', steps: ['Stress'] } as Mapping], [{ from: 'heartbeat', to: 'beat', steps: ['Rest'] } as EventMapping]),
    );
    expect(stepsOf(parsed.mappings[0]!)).toEqual(['Stress']);
    expect(stepsOf(parsed.events[0]!)).toEqual(['Rest']);
    const again = parseScene(JSON.parse(sceneToJSON(parsed)));
    expect(again).toEqual(parsed);
  });
});

describe('runScene: own sound per step', () => {
  it('plays a mapping in its steps, and fades it out (setLost) in the others', () => {
    const { bio, playing } = playlistBio();
    const inst = fakeInstrument();
    playing.step = 'Rest';
    runScene(bio, inst, scene([{ from: 'calm', to: 'swell', steps: ['Stress'] } as Mapping]));
    bio.run(3, { calm: 0.8 });
    expect(inst.of('setLost', 'swell').map((c) => c.value)).toEqual([true]);
    const held = inst.of('set', 'swell').length;
    bio.run(3, { calm: 0.2 });
    expect(inst.of('set', 'swell')).toHaveLength(held);

    playing.step = 'Stress';
    bio.tick({ calm: 0.6 });
    expect(inst.of('setLost', 'swell').map((c) => c.value)).toEqual([true, false]);
    expect(inst.last.get('swell')).toBeCloseTo(0.6);
  });

  it('always plays without a playlist, and a mapping without steps plays in every step', () => {
    const { bio, playing } = playlistBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'calm', to: 'swell', steps: ['Stress'] } as Mapping, { from: 'bpm', to: 'warmth' }]));
    bio.run(2, { calm: 0.7 });
    expect(inst.of('setLost')).toEqual([]);
    expect(inst.last.get('swell')).toBeCloseTo(0.7);
    playing.step = 'Recovery';
    bio.run(2, { bpm: 0.3 });
    expect(inst.of('setLost', 'warmth')).toEqual([]);
    expect(inst.last.get('warmth')).toBeCloseTo(0.3);
  });

  it('lets two mappings drive one input in different steps, without a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { bio, playing } = playlistBio();
    const inst = fakeInstrument();
    playing.step = 'Rest';
    runScene(
      bio,
      inst,
      scene([
        { from: 'calm', to: 'swell', steps: ['Rest'] } as Mapping,
        { from: 'bpm', to: 'swell', steps: ['Stress'] } as Mapping,
      ]),
    );
    bio.run(2, { calm: 0.9, bpm: 0.1 });
    expect(inst.last.get('swell')).toBeCloseTo(0.9);
    playing.step = 'Stress';
    bio.run(2);
    expect(inst.last.get('swell')).toBeCloseTo(0.1);
    // Recovery is neither's step: the input fades out.
    playing.step = 'Recovery';
    bio.tick();
    expect(inst.of('setLost', 'swell').map((c) => c.value)).toEqual([true]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a mapping for some steps takes over from one for every step, in its steps only', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { bio, playing } = playlistBio();
    const inst = fakeInstrument();
    playing.step = 'Rest';
    runScene(bio, inst, scene([{ from: 'calm', to: 'swell' }, { from: 'bpm', to: 'swell', steps: ['Stress'] } as Mapping]));
    bio.run(2, { calm: 0.9, bpm: 0.1 });
    expect(inst.last.get('swell')).toBeCloseTo(0.9);
    playing.step = 'Stress';
    bio.run(2);
    expect(inst.last.get('swell')).toBeCloseTo(0.1);
    expect(inst.of('setLost')).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('still warns when two mappings drive one input in the same step', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bio = new FakeBio();
    runScene(
      bio,
      fakeInstrument(),
      scene([
        { from: 'calm', to: 'swell', steps: ['Rest', 'Stress'] } as Mapping,
        { from: 'bpm', to: 'swell', steps: ['stress'] } as Mapping,
      ]),
    );
    expect(warn).toHaveBeenCalledWith("blueprint-sound: Mappings 1 and 2 both drive 'swell': mapping 2 wins.");
  });

  it('fires an event mapping only in its steps', () => {
    const { bio, playing } = playlistBio();
    const inst = fakeInstrument();
    playing.step = 'Rest';
    runScene(bio, inst, scene([], [{ from: 'heartbeat', to: 'beat', steps: ['Stress'] } as EventMapping]));
    bio.tick();
    bio.emit('heartbeat', { time: bio.time, bpm: 70, strength: 1 } as never);
    expect(inst.of('trigger')).toHaveLength(0);
    playing.step = 'Stress';
    bio.tick();
    bio.emit('heartbeat', { time: bio.time, bpm: 70, strength: 1 } as never);
    expect(inst.of('trigger')).toHaveLength(1);
  });

  it('fires a crossing only in its steps', () => {
    const { bio, playing } = playlistBio();
    const inst = fakeInstrument();
    playing.step = 'Rest';
    runScene(bio, inst, scene([], [{ from: 'calm', level: 0.5, to: 'beat', steps: ['Recovery'] } as EventMapping]));
    for (const calm of [0.2, 0.8, 0.2]) bio.tick({ calm });
    expect(inst.of('trigger')).toHaveLength(0);
    playing.step = 'Recovery';
    bio.tick({ calm: 0.8 });
    expect(inst.of('trigger')).toHaveLength(1);
  });
});
