import { afterEach, describe, expect, it, vi } from 'vitest';
import { mapValue, runScene, SimDataSimulator, sourceSignalOf } from 'blueprint-sound';
import type { Mapping, Scene } from 'blueprint-sound';
import { FakeBio, fakeInstrument } from './scene-helpers.js';

const scene = (mappings: Mapping[], events: Scene['events'] = [], extra: Partial<Scene> = {}): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Test',
  instrument: 'heart-breath',
  mappings,
  events,
  ...extra,
});

const lastSet = (inst: ReturnType<typeof fakeInstrument>, name: string) => inst.of('set', name).at(-1)?.value;

afterEach(() => vi.restoreAllMocks());

describe('mapValue: ranges and curves', () => {
  it('is the identity by default', () => {
    for (const x of [0, 0.25, 0.5, 1]) expect(mapValue({}, x)).toBeCloseTo(x);
  });

  it('rescales and clamps the in-range', () => {
    const m = { inRange: [0.2, 0.6] as [number, number] };
    expect(mapValue(m, 0.4)).toBeCloseTo(0.5);
    expect(mapValue(m, 0.1)).toBe(0);
    expect(mapValue(m, 0.9)).toBe(1);
  });

  it('applies each curve', () => {
    expect(mapValue({ curve: 'linear' }, 0.5)).toBeCloseTo(0.5);
    expect(mapValue({ curve: 'exp' }, 0.5)).toBeCloseTo(0.25);
    expect(mapValue({ curve: 'log' }, 0.25)).toBeCloseTo(0.5);
    expect(mapValue({ curve: 'smooth' }, 0.25)).toBeCloseTo(0.15625);
    expect(mapValue({ curve: 'smooth' }, 0.5)).toBeCloseTo(0.5);
    for (const curve of ['linear', 'exp', 'log', 'smooth'] as const) {
      expect(mapValue({ curve }, 0)).toBe(0);
      expect(mapValue({ curve }, 1)).toBe(1);
    }
  });

  it('runs inRange, curve, invert, then outRange, in that order', () => {
    // 0.25 → in [0, 0.5] → 0.5 → exp → 0.25 → invert → 0.75 → out [0.5, 1] → 0.875
    expect(mapValue({ inRange: [0, 0.5], curve: 'exp', invert: true, outRange: [0.5, 1] }, 0.25)).toBeCloseTo(0.875);
    expect(mapValue({ outRange: [0.2, 0.4] }, 0.5)).toBeCloseTo(0.3);
    expect(mapValue({ outRange: [1, 0] }, 0.25)).toBeCloseTo(0.75);
  });

  it('survives odd ranges and values', () => {
    expect(mapValue({ inRange: [0.5, 0.5] }, 0.4)).toBe(0);
    expect(mapValue({ inRange: [0.5, 0.5] }, 0.6)).toBe(1);
    expect(mapValue({ inRange: [1, 0] }, 0.25)).toBeCloseTo(0.75);
    expect(mapValue({ outRange: [0.3, 0.6] }, Number.NaN)).toBeCloseTo(0.3);
  });

  it('knows which signal a derived value follows', () => {
    expect(sourceSignalOf('heart.phase')).toBe('bpm');
    expect(sourceSignalOf('breath.phase')).toBe('breath');
    expect(sourceSignalOf('breath.rate')).toBe('breath');
    expect(sourceSignalOf('alpha')).toBe('alpha');
  });
});

describe('runScene', () => {
  it('sets each mapped input on every frame, at the bio clock time', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'breath', to: 'swell', outRange: [0.2, 0.6] }]));
    inst.clear();
    bio.tick({ breath: 0.5 });
    bio.tick({ breath: 1 });
    const sets = inst.of('set', 'swell');
    expect(sets).toHaveLength(2);
    expect(sets[0]!.value).toBeCloseTo(0.4);
    expect(sets[1]!.value).toBeCloseTo(0.6);
    expect(sets[1]!.time).toBeCloseTo(bio.time);
  });

  it('applies a value straight away when a frame is already there', () => {
    const bio = new FakeBio();
    bio.tick({ calm: 0.9 });
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'calm', to: 'warmth' }]));
    expect(lastSet(inst, 'warmth')).toBeCloseTo(0.9);
  });

  it('keeps inputs no mapping drives at their default', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument({ inputs: { swell: 0.2, warmth: 0.5, pulse: 0.7 } });
    runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }]));
    bio.run(10, { breath: 0.9 });
    expect(inst.of('set', 'warmth').map((c) => c.value)).toEqual([0.5]);
    expect(inst.of('set', 'pulse').map((c) => c.value)).toEqual([0.7]);
  });

  it('skips disabled mappings', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'breath', to: 'swell', enabled: false }]));
    bio.run(5, { breath: 1 });
    expect(inst.of('set', 'swell').map((c) => c.value)).toEqual([0.2]);
  });

  it('smooths with a one-pole filter when smoothing is set', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    bio.tick({ calm: 0 });
    runScene(bio, inst, scene([{ from: 'calm', to: 'warmth', smoothing: 1 }]));
    expect(lastSet(inst, 'warmth')).toBe(0);
    bio.run(30, { calm: 1 }); // one second, one time constant
    expect(lastSet(inst, 'warmth')).toBeCloseTo(1 - Math.exp(-1), 2);
    bio.run(300);
    expect(lastSet(inst, 'warmth')).toBeCloseTo(1, 3);
  });

  it('updates mappings live, without recreating the instrument', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    const runner = runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }, { from: 'calm', to: 'warmth' }]));
    bio.tick({ breath: 0.5, calm: 0.5 });
    inst.clear();

    const next = scene([{ from: 'breath', to: 'swell', curve: 'exp', invert: true }]);
    runner.update(next);
    bio.tick();
    expect(lastSet(inst, 'swell')).toBeCloseTo(0.75);
    // 'warmth' lost its mapping: back to its default, and no longer driven.
    expect(inst.of('set', 'warmth').map((c) => c.value)).toEqual([0.5]);
    expect(inst.disposed).toBe(false);
    expect(runner.scene.mappings).toEqual(next.mappings);
  });

  it('keeps smoothing continuous across a live edit', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    bio.tick({ calm: 0 });
    const runner = runScene(bio, inst, scene([{ from: 'calm', to: 'warmth', smoothing: 2 }]));
    bio.run(30, { calm: 1 });
    const before = lastSet(inst, 'warmth') as number;
    runner.update(scene([{ from: 'calm', to: 'warmth', smoothing: 2, outRange: [0, 0.5] }]));
    expect(Math.abs((lastSet(inst, 'warmth') as number) - before)).toBeLessThan(0.05);
  });

  it('throws on an invalid update and keeps the running scene', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    const runner = runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }]));
    expect(() => runner.update(scene([{ from: 'hart' as never, to: 'swell' }]))).toThrow(/Mapping 1 reads 'hart'/);
    bio.tick({ breath: 0.3 });
    expect(lastSet(inst, 'swell')).toBeCloseTo(0.3);
  });

  it('refuses a scene made for another instrument', () => {
    const inst = fakeInstrument({ id: 'heart-breath' });
    expect(() => runScene(new FakeBio(), inst, scene([], [], { instrument: 'band-choir' }))).toThrow(
      /is for 'band-choir', but this instrument is 'heart-breath'/,
    );
  });

  it('warns once and skips mappings to inputs or triggers the instrument does not have', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'breath', to: 'swel' }, { from: 'calm', to: 'warmth' }], [{ from: 'heartbeat', to: 'bleep' }]));
    bio.run(10);
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]![0]).toMatch(/Mapping 1 drives 'swel', but Fake Instrument has no input with that name.*Inputs are: swell, warmth, pulse/);
    expect(warn.mock.calls[1]![0]).toMatch(/Event mapping 1 fires 'bleep'.*Triggers are: beat, inhale, exhale/);
    expect(inst.of('set', 'swel')).toHaveLength(0);
    expect(inst.of('set', 'warmth').length).toBeGreaterThan(1);
  });

  it('lets the later of two mappings to one input win', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }, { from: 'calm', to: 'swell' }]));
    bio.tick({ breath: 0.1, calm: 0.9 });
    expect(lastSet(inst, 'swell')).toBeCloseTo(0.9);
    expect(warn.mock.calls[0]![0]).toMatch(/Mappings 1 and 2 both drive 'swell'/);
  });

  it('stop() unsubscribes everything', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    const runner = runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }], [{ from: 'heartbeat', to: 'beat' }]));
    expect(bio.listeners()).toBe(3);
    runner.stop();
    runner.stop();
    expect(bio.listeners()).toBe(0);
    inst.clear();
    bio.tick({ breath: 1 });
    bio.emit('heartbeat', { time: 1, bpm: 60, count: 1, strength: 1 });
    expect(inst.calls).toHaveLength(0);
  });
});

describe('runScene: events', () => {
  it('fires triggers at the event time; heartbeat strength comes from the event', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([], [{ from: 'heartbeat', to: 'beat' }, { from: 'breath.out', to: 'exhale' }]));
    bio.emit('heartbeat', { time: 2.05, bpm: 60, count: 1, strength: 0.4 });
    bio.emit('breath.out', { time: 3, rate: 6 });
    expect(inst.of('trigger')).toEqual([
      { type: 'trigger', name: 'beat', value: 0.4, time: 2.05 },
      { type: 'trigger', name: 'exhale', value: 1, time: 3 },
    ]);
  });

  it('skips disabled event mappings and swaps them on update', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    const runner = runScene(bio, inst, scene([], [{ from: 'heartbeat', to: 'beat', enabled: false }]));
    bio.emit('heartbeat', { time: 1, bpm: 60, count: 1, strength: 1 });
    expect(inst.of('trigger')).toHaveLength(0);
    runner.update(scene([], [{ from: 'breath.in', to: 'inhale' }]));
    bio.emit('heartbeat', { time: 2, bpm: 60, count: 2, strength: 1 });
    bio.emit('breath.in', { time: 2.5, rate: 6 });
    expect(inst.of('trigger').map((c) => c.name)).toEqual(['inhale']);
  });

  it('converts times to the instrument clock when the Bio uses another clock', () => {
    const bio = new FakeBio();
    bio.time = 5;
    const inst = fakeInstrument({ output: { context: { currentTime: 100 } } as unknown as AudioNode });
    runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }], [{ from: 'heartbeat', to: 'beat' }]));
    bio.emit('heartbeat', { time: 5.03, bpm: 60, count: 1, strength: 1 });
    expect(inst.of('trigger')[0]!.time).toBeCloseTo(100.03);
    bio.tick();
    expect(inst.of('set', 'swell').at(-1)!.time).toBe(100);
  });
});

describe('runScene: Signal lost', () => {
  it('fades an input once when its signal is lost, holds its value, and brings it back', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument({ id: 'band-choir', inputs: { alpha: 0, air: 0.5 } });
    runScene(bio, inst, scene([{ from: 'alpha', to: 'alpha' }, { from: 'calm', to: 'air' }], [], { instrument: 'band-choir' }));
    bio.run(5, { alpha: 0.6, calm: 0.4 });
    inst.clear();

    bio.setLost({ alpha: 'detached', calm: 'detached' });
    bio.run(30);
    expect(inst.of('setLost')).toEqual([
      { type: 'setLost', name: 'alpha', value: true, time: expect.any(Number) },
      { type: 'setLost', name: 'air', value: true, time: expect.any(Number) },
    ]);
    expect(inst.of('set')).toHaveLength(0); // held, not dropped to zero
    expect(inst.last.get('alpha')).toBeCloseTo(0.6);

    inst.clear();
    bio.setLost({});
    expect(inst.of('setLost').map((c) => [c.name, c.value])).toEqual([
      ['alpha', false],
      ['air', false],
    ]);
    bio.tick({ alpha: 0.7 });
    expect(lastSet(inst, 'alpha')).toBeCloseTo(0.7);
    expect(inst.of('setLost')).toHaveLength(2);
  });

  it('only fades inputs whose own signal is lost', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }, { from: 'calm', to: 'warmth' }]));
    bio.setLost({ calm: 'detached' });
    bio.run(3);
    expect(inst.of('setLost').map((c) => c.name)).toEqual(['warmth']);
    expect(inst.of('set', 'swell').length).toBeGreaterThan(1);
  });

  it('follows the source of derived values (heart.phase ← bpm, breath.* ← breath)', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'heart.phase', to: 'pulse' }, { from: 'breath.rate', to: 'swell' }]));
    bio.setLost({ bpm: 'paused' });
    expect(inst.of('setLost').map((c) => [c.name, c.value])).toEqual([['pulse', true]]);
    bio.setLost({ breath: 'paused' });
    expect(inst.of('setLost').map((c) => [c.name, c.value])).toEqual([
      ['pulse', true],
      ['swell', true],
      ['pulse', false],
    ]);
  });

  it('notices a dropped connection without any frame', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }]));
    bio.setLost({ breath: 'disconnected', bpm: 'disconnected' }, 'disconnected');
    expect(inst.of('setLost', 'swell').map((c) => c.value)).toEqual([true]);
  });

  it('fades in an input whose mapping is removed while lost, and when stopped', () => {
    const bio = new FakeBio();
    const inst = fakeInstrument();
    const runner = runScene(bio, inst, scene([{ from: 'calm', to: 'warmth' }, { from: 'focus', to: 'pulse' }]));
    bio.setLost({ calm: 'detached', focus: 'detached' });
    runner.update(scene([{ from: 'focus', to: 'pulse' }]));
    expect(inst.of('setLost', 'warmth').map((c) => c.value)).toEqual([true, false]);
    runner.stop();
    expect(inst.of('setLost', 'pulse').map((c) => c.value)).toEqual([true, false]);
  });

  it('starts faded when the signal is already lost', () => {
    const bio = new FakeBio();
    bio.setLost({ breath: 'paused' });
    const inst = fakeInstrument();
    runScene(bio, inst, scene([{ from: 'breath', to: 'swell' }]));
    expect(inst.of('setLost', 'swell').map((c) => c.value)).toEqual([true]);
  });
});

describe('runScene with the fake SimData', () => {
  it('drives Band Choir style inputs, and a sensor detach fades only the EEG voices', () => {
    const sim = new SimDataSimulator({ preset: 'meditation', seed: 2 });
    const bio = new FakeBio();
    const inst = fakeInstrument({ id: 'band-choir', inputs: { alpha: 0, theta: 0, air: 0.5 } });
    runScene(
      bio,
      inst,
      scene(
        [
          { from: 'alpha', to: 'alpha', smoothing: 0.5 },
          { from: 'theta', to: 'theta', smoothing: 0.5 },
          { from: 'coherence', to: 'air' },
        ],
        [],
        { instrument: 'band-choir' },
      ),
    );
    for (let i = 0; i < 90; i++) bio.feed(sim.tick(1 / 30, i * 33));
    const alpha = inst.last.get('alpha')!;
    expect(alpha).toBeGreaterThan(0.05);
    expect(alpha).toBeLessThanOrEqual(1);

    sim.command({ type: 'TRIGGER_ARTIFACT', artifact: 'detach' });
    for (let i = 0; i < 90; i++) bio.feed(sim.tick(1 / 30, 3000 + i * 33));
    expect(inst.of('setLost').map((c) => [c.name, c.value])).toEqual([
      ['alpha', true],
      ['theta', true],
    ]);
    expect(inst.last.get('alpha')).toBeGreaterThan(0.05); // held, never 0

    sim.command({ type: 'TRIGGER_ARTIFACT', artifact: 'none' });
    for (let i = 0; i < 30; i++) bio.feed(sim.tick(1 / 30, 6000 + i * 33));
    expect(inst.of('setLost').filter((c) => c.value === false).map((c) => c.name)).toEqual(['alpha', 'theta']);
  });
});
