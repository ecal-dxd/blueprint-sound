// Crossings: an Event when a signal passes a level (Bio.onCross, CrossDetector).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CROSS_DIRECTIONS, CROSS_MARGIN, CrossDetector, normalise } from 'blueprint-sound';
import type { CrossEvent, PresetKey } from 'blueprint-sound';
import { BioCore, type SocketLike } from '../src/core/bio.js';
import { crossOptions } from '../src/core/cross.js';
import { FakeSimDataSocket } from '../src/fake/fake-socket.js';
import { FakeBio } from './scene-helpers.js';

/** Feed values one by one; list what fired. */
function run(detector: CrossDetector, values: number[]): ('up' | 'down' | null)[] {
  return values.map((v) => detector.step(v));
}
const fired = (list: ('up' | 'down' | null)[]) => list.filter((x) => x !== null);

describe('CrossDetector', () => {
  it('fires nothing for where the signal starts, even past the level', () => {
    expect(run(new CrossDetector({ level: 0.5 }), [0.9, 0.9])).toEqual([null, null]);
    expect(run(new CrossDetector({ level: 0.5, direction: 'down' }), [0.1, 0.1])).toEqual([null, null]);
  });

  it("fires 'up' once when the signal rises past the level and its margin", () => {
    const d = new CrossDetector({ level: 0.5 });
    expect(d.direction).toBe('up');
    expect(d.margin).toBe(CROSS_MARGIN);
    expect(run(d, [0.3, 0.45, 0.5, 0.51])).toEqual([null, null, null, null]);
    expect(d.step(0.52)).toBe('up');
    expect(d.step(0.8)).toBeNull();
    expect(d.above).toBe(true);
  });

  it('fires once for a signal that wobbles around the level', () => {
    const d = new CrossDetector({ level: 0.5, direction: 'both' });
    const wobble = [0.3, 0.55, 0.49, 0.53, 0.485, 0.52, 0.49, 0.55];
    expect(fired(run(d, wobble))).toEqual(['up']);
  });

  it('takes turns going up and down; each direction keeps only its own', () => {
    const wave = [0.2, 0.8, 0.2, 0.8, 0.2];
    expect(fired(run(new CrossDetector({ level: 0.5, direction: 'both' }), wave))).toEqual(['up', 'down', 'up', 'down']);
    expect(fired(run(new CrossDetector({ level: 0.5, direction: 'up' }), wave))).toEqual(['up', 'up']);
    expect(fired(run(new CrossDetector({ level: 0.5, direction: 'down' }), wave))).toEqual(['down', 'down']);
  });

  it('can still reach a level at either end of the range', () => {
    expect(fired(run(new CrossDetector({ level: 1 }), [0.5, 1, 0.5, 1]))).toEqual(['up', 'up']);
    expect(fired(run(new CrossDetector({ level: 0, direction: 'down' }), [0.5, 0, 0.5, 0]))).toEqual(['down', 'down']);
  });

  it('a margin of 0 fires right at the level; a wider one needs a bigger move', () => {
    expect(run(new CrossDetector({ level: 0.5, margin: 0 }), [0.4, 0.5])).toEqual([null, 'up']);
    expect(fired(run(new CrossDetector({ level: 0.5, margin: 0.1 }), [0.4, 0.59, 0.45, 0.6]))).toEqual(['up']);
  });

  it('ignores values that are not numbers, and starts again after reset()', () => {
    const d = new CrossDetector({ level: 0.5 });
    expect(run(d, [Number.NaN, 0.2, Number.NaN, 0.8])).toEqual([null, null, null, 'up']);
    d.reset();
    expect(d.above).toBeNull();
    expect(run(d, [0.2, 0.8])).toEqual([null, 'up']);
  });
});

describe('crossOptions: what students pass to onCross', () => {
  it('fills in the defaults', () => {
    expect(crossOptions('calm', 0.7)).toEqual({ level: 0.7, direction: 'up', margin: CROSS_MARGIN });
    expect(crossOptions('calm', { level: 0.2, direction: 'both', margin: 0 })).toEqual({ level: 0.2, direction: 'both', margin: 0 });
    expect(CROSS_DIRECTIONS).toEqual(['up', 'down', 'both']);
  });

  it('says how to give a level in the signal’s own unit', () => {
    expect(() => crossOptions('bpm', 90)).toThrow(/level must be a number from 0 .* It is 90\. For 90 in bpm's own unit, use normalise\('bpm', 90\)/);
    expect(() => crossOptions('calm', -0.1)).toThrow(/from 0 .* It is -0\.1\.$/);
  });

  it('refuses unknown signals, directions and margins', () => {
    expect(() => crossOptions('hart' as never, 0.5)).toThrow(/'hart' is not a signal\. Signals are: breath, bpm/);
    expect(() => crossOptions('calm', { level: 0.5, direction: 'over' as never })).toThrow(/"direction" must be 'up', 'down' or 'both'/);
    expect(() => crossOptions('calm', { level: 0.5, margin: 0.5 })).toThrow(/"margin" must be a number from 0/);
  });
});

describe('bio.onCross (on any Bio)', () => {
  it('fires with the time, signal, level, direction and value', () => {
    const bio = new FakeBio();
    const seen: CrossEvent[] = [];
    bio.onCross('calm', { level: 0.6, direction: 'both' }, (e) => seen.push(e));
    bio.tick({ calm: 0.4 });
    bio.tick({ calm: 0.7 });
    const up = bio.time;
    bio.tick({ calm: 0.3 });
    expect(seen).toEqual([
      { time: up, signal: 'calm', level: 0.6, direction: 'up', value: 0.7 },
      { time: bio.time, signal: 'calm', level: 0.6, direction: 'down', value: 0.3 },
    ]);
  });

  it('starts from where the signal is when it subscribes, so the first frame can cross', () => {
    const bio = new FakeBio();
    bio.tick({ calm: 0.2 });
    const seen: CrossEvent[] = [];
    bio.onCross('calm', 0.5, (e) => seen.push(e));
    bio.tick({ calm: 0.9 });
    expect(seen.map((e) => e.direction)).toEqual(['up']);
  });

  it('fires nothing while the signal is lost, and goes on from its held value', () => {
    const bio = new FakeBio();
    const seen: CrossEvent[] = [];
    bio.onCross('alpha', 0.5, (e) => seen.push(e));
    bio.tick({ alpha: 0.3 });
    bio.setLost({ alpha: 'detached' });
    bio.tick({ alpha: 0.9 });
    expect(seen).toHaveLength(0);
    bio.setLost({});
    bio.tick({ alpha: 0.9 });
    expect(seen).toHaveLength(1);
  });

  it('follows the source of derived values (heart.phase is lost with bpm)', () => {
    const bio = new FakeBio();
    const seen: CrossEvent[] = [];
    bio.onCross('heart.phase', 0.5, (e) => seen.push(e));
    bio.tick({ 'heart.phase': 0.1 });
    bio.setLost({ bpm: 'paused' });
    bio.tick({ 'heart.phase': 0.9 });
    expect(seen).toHaveLength(0);
  });

  it('stops when unsubscribed', () => {
    const bio = new FakeBio();
    let count = 0;
    const off = bio.onCross('calm', 0.5, () => count++);
    const before = bio.listeners();
    off();
    expect(bio.listeners()).toBe(before - 1);
    bio.run(2, { calm: 0.1 });
    bio.tick({ calm: 0.9 });
    expect(count).toBe(0);
  });

  it('throws straight away on a level outside 0–1', () => {
    const bio = new FakeBio();
    expect(() => bio.onCross('bpm', 90, () => {})).toThrow(/normalise\('bpm', 90\)/);
    expect(bio.listeners()).toBe(0);
  });
});

describe('connect().onCross with the fake SimData', () => {
  const sockets: FakeSimDataSocket[] = [];
  const open = (preset: PresetKey) => (url: string): SocketLike => {
    const s = new FakeSimDataSocket(url, { preset, seed: 7 });
    sockets.push(s);
    return s as unknown as SocketLike;
  };
  beforeEach(() => vi.useFakeTimers({ now: 1_000_000 }));
  afterEach(() => vi.useRealTimers());

  it('fires once when calm rises from Baseline to Deep Meditation, and once when it falls under Stress', () => {
    const bio = new BioCore({ url: 'ws://test' }, { openSocket: open('baseline'), now: () => Date.now() / 1000 });
    const seen: CrossEvent[] = [];
    bio.onCross('calm', { level: 0.7, direction: 'both' }, (e) => seen.push(e));
    vi.advanceTimersByTime(5000);
    expect(bio.n('calm')).toBeLessThan(0.7);
    expect(seen).toHaveLength(0);
    bio.send({ type: 'SET_PRESET', preset: 'meditation' });
    vi.advanceTimersByTime(15_000);
    expect(seen.map((e) => e.direction)).toEqual(['up']);
    expect(seen[0]!.value).toBeGreaterThanOrEqual(0.7 + CROSS_MARGIN);
    bio.send({ type: 'SET_PRESET', preset: 'stress' });
    vi.advanceTimersByTime(15_000);
    expect(seen.map((e) => e.direction)).toEqual(['up', 'down']);
    bio.close();
  });

  it('a level in BPM goes through normalise()', () => {
    const bio = new BioCore({ url: 'ws://test' }, { openSocket: open('baseline'), now: () => Date.now() / 1000 });
    const ups: number[] = [];
    bio.onCross('bpm', normalise('bpm', 90), (e) => ups.push(e.value));
    vi.advanceTimersByTime(5000);
    bio.send({ type: 'SET_PRESET', preset: 'stress' });
    vi.advanceTimersByTime(10_000);
    expect(ups.length).toBeGreaterThanOrEqual(1);
    bio.close();
  });
});
