// Crossings in Scenes: an event mapping from a signal fires its trigger each
// time the signal crosses the mapping's level.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { crossOf, parseScene, runScene, sceneToJSON } from 'blueprint-sound';
import type { EventMapping, Scene } from 'blueprint-sound';
import { FakeBio, fakeInstrument } from './scene-helpers.js';

const scene = (events: Scene['events']): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Crossings',
  instrument: 'heart-breath',
  mappings: [],
  events,
});

/** The message parseScene throws for these event mappings. */
const errorFor = (events: unknown[]): string => {
  try {
    parseScene({ ...scene([]), events });
  } catch (err) {
    return (err as Error).message;
  }
  throw new Error('parseScene did not throw');
};

afterEach(() => vi.restoreAllMocks());

describe('crossOf', () => {
  it('is null for an event, and the crossing for a signal', () => {
    expect(crossOf({ from: 'heartbeat' })).toBeNull();
    expect(crossOf({ from: 'calm', level: 0.7 })).toEqual({ signal: 'calm', level: 0.7 });
    expect(crossOf({ from: 'bpm', level: 0.3, direction: 'down', margin: 0.05 })).toEqual({
      signal: 'bpm',
      level: 0.3,
      direction: 'down',
      margin: 0.05,
    });
  });
});

describe('parseScene: crossings', () => {
  it('accepts a signal with a level, direction and margin, and saves them in a readable order', () => {
    const parsed = parseScene({ ...scene([]), events: [{ to: 'beat', margin: 0.05, direction: 'both', level: 0.7, from: 'calm' }] });
    expect(parsed.events).toEqual([{ from: 'calm', level: 0.7, direction: 'both', margin: 0.05, to: 'beat' }]);
    expect(sceneToJSON(parsed)).toContain('"from": "calm",\n      "level": 0.7,\n      "direction": "both",\n      "margin": 0.05,\n      "to": "beat"');
  });

  it('keeps event mappings as they were', () => {
    expect(parseScene(scene([{ from: 'heartbeat', to: 'beat' }])).events).toEqual([{ from: 'heartbeat', to: 'beat' }]);
  });

  it('needs a level for a signal, from 0 to 1', () => {
    expect(errorFor([{ from: 'calm', to: 'beat' }])).toMatch(
      /^Event mapping 1 uses the signal 'calm', so it needs a "level" from 0 to 1: the trigger fires when calm crosses it, like \{ "from": "calm", "level": 0\.7, "to": "bell" \}\.$/,
    );
    expect(errorFor([{ from: 'bpm', to: 'beat', level: 90 }])).toMatch(/^Event mapping 1: "level" must be a number from 0 \(the bottom of bpm's range\) to 1/);
  });

  it('refuses a level on an event, a bad direction and a bad margin', () => {
    expect(errorFor([{ from: 'heartbeat', to: 'beat', level: 0.5 }])).toMatch(/^Event mapping 1 listens to 'heartbeat', an event: "level" only goes with a signal/);
    expect(errorFor([{ from: 'calm', to: 'beat', level: 0.5, direction: 'upward' }])).toMatch(/"direction" is 'upward', which is not a direction\. Did you mean 'up'\?/);
    expect(errorFor([{ from: 'calm', to: 'beat', level: 0.5, margin: -1 }])).toMatch(/"margin" must be a number from 0 to just under 0\.5/);
  });

  it('says a signal works too when "from" is neither an event nor a signal', () => {
    expect(errorFor([{ from: 'heartbeet', to: 'beat' }])).toMatch(
      /^Event mapping 1 listens to 'heartbeet', which is not an event\. Did you mean 'heartbeat'\? Events are: .* A signal works too, with the "level" it crosses/,
    );
  });
});

describe('runScene: crossings', () => {
  it('fires the trigger each time the signal crosses, at the crossing time, with strength 1', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'calm', level: 0.6, direction: 'both', to: 'beat' }]));
    bio.tick({ calm: 0.4 });
    bio.tick({ calm: 0.8 });
    const up = bio.time;
    bio.tick({ calm: 0.8 });
    bio.tick({ calm: 0.2 });
    expect(inst.of('trigger')).toEqual([
      { type: 'trigger', name: 'beat', value: 1, time: up },
      { type: 'trigger', name: 'beat', value: 1, time: bio.time },
    ]);
  });

  it("fires only 'up' by default", () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'calm', level: 0.5, to: 'beat' }]));
    for (const calm of [0.2, 0.8, 0.2, 0.8]) bio.tick({ calm });
    expect(inst.of('trigger')).toHaveLength(2);
  });

  it('puts the time on the instrument clock', () => {
    const bio = new FakeBio();
    bio.time = 5;
    const inst = fakeInstrument({ output: { context: { currentTime: 100 } } as unknown as AudioNode });
    runScene(bio, inst, scene([{ from: 'calm', level: 0.5, to: 'beat' }]));
    bio.tick({ calm: 0.2 });
    bio.tick({ calm: 0.9 });
    expect(inst.of('trigger')[0]!.time).toBeCloseTo(100);
  });

  it('skips disabled crossings, swaps them on update and stops listening on stop()', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    const off: EventMapping = { from: 'calm', level: 0.5, to: 'beat', enabled: false };
    const runner = runScene(bio, inst, scene([off]));
    bio.tick({ calm: 0.2 });
    bio.tick({ calm: 0.9 });
    expect(inst.of('trigger')).toHaveLength(0);
    runner.update(scene([{ from: 'calm', level: 0.5, direction: 'down', to: 'exhale' }]));
    bio.tick({ calm: 0.1 });
    expect(inst.of('trigger').map((c) => c.name)).toEqual(['exhale']);
    runner.stop();
    expect(bio.listeners()).toBe(0);
  });

  it('fires nothing while the signal is lost', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'alpha', level: 0.5, to: 'beat' }]));
    bio.tick({ alpha: 0.2 });
    bio.setLost({ alpha: 'detached' });
    bio.tick({ alpha: 0.9 });
    expect(inst.of('trigger')).toHaveLength(0);
  });
});
