// The optional Tone.js add-on (src/tonejs/): useTone, mapSignal, mapEvent,
// against stand-ins shaped like Tone.js objects. The real Tone.js types are
// checked in tonejs-real-types.ts; the real thing in Chromium (see the PR).
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AudioKit, HeartbeatEvent } from 'blueprint-sound';
import { LOST_TAU, RETURN_TAU } from '../src/instruments/shared-t03-audio.js';
import { mapEvent, mapSignal, useTone } from '../src/tonejs/index.js';
import { DEFAULT_DURATION, DEFAULT_NOTE, MIN_GAP } from '../src/tonejs/event.js';
import { resetLink, WORKLET_NODES } from '../src/tonejs/link.js';
import { FRAME_TAU, TEMPO_EVERY } from '../src/tonejs/signal.js';
import { FakeBio } from './scene-helpers.js';

/** An audio clock you move by hand. */
function fakeContext(currentTime = 10) {
  return { currentTime };
}

type Ctx = ReturnType<typeof fakeContext>;

/** A Tone.js Param stand-in: records setTargetAtTime and rampTo. */
function fakeParam(units: string | undefined, ctx: Ctx | null, rawContext?: unknown) {
  const calls: Array<{ type: 'target' | 'ramp'; value: number; time: number; tau: number }> = [];
  const param = {
    units,
    calls,
    setTargetAtTime(value: number, time: number, tau: number) {
      calls.push({ type: 'target', value, time, tau });
      return param;
    },
    ...(ctx ? { context: { get currentTime() { return ctx.currentTime; }, rawContext: rawContext ?? ctx } } : {}),
  };
  return param;
}

function fakeTempo(ctx: Ctx) {
  const p = fakeParam('bpm', ctx);
  return Object.assign(p, {
    rampTo(value: number, rampTime: number, time: number) {
      p.calls.push({ type: 'ramp', value, time, tau: rampTime });
      return p;
    },
  });
}

function fakeSynth(name = 'Synth', ctx: Ctx = fakeContext(), rawContext?: unknown) {
  const calls: unknown[][] = [];
  return {
    name,
    calls,
    context: { get currentTime() { return ctx.currentTime; }, rawContext: rawContext ?? ctx },
    triggerAttackRelease(...args: unknown[]) {
      calls.push(args);
    },
  };
}

function heartbeat(time: number, strength = 0.5): HeartbeatEvent {
  return { time, bpm: 60, count: 1, strength };
}

let bio: FakeBio;

beforeEach(() => {
  bio = new FakeBio();
  bio.time = 10; // the Bio clock is the audio clock (startAudio({ bio }))
  resetLink();
  vi.spyOn(console, 'info').mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('useTone', () => {
  function fakeTone() {
    const destinationOutput = { connected: [] as unknown[], disconnects: 0, connect(n: unknown) { destinationOutput.connected.push(n); }, disconnect() { destinationOutput.disconnects++; destinationOutput.connected = []; } };
    let raw: unknown = null;
    const Tone = {
      contexts: [] as unknown[],
      setContext(c: unknown) {
        Tone.contexts.push(c);
        raw = c;
      },
      getContext() {
        return { rawContext: raw };
      },
      getDestination() {
        return { output: destinationOutput };
      },
    };
    return { Tone, destinationOutput };
  }
  const audio = () => ({ ctx: { currentTime: 3 }, input: { name: 'kit input' } }) as unknown as AudioKit;

  it('gives Tone.js the toolkit AudioContext and sends its Destination into the toolkit bus', () => {
    const { Tone, destinationOutput } = fakeTone();
    const kit = audio();
    useTone(Tone, kit);
    expect(Tone.contexts).toEqual([kit.ctx]);
    expect(destinationOutput.disconnects).toBe(1);
    expect(destinationOutput.connected).toEqual([kit.input]);
  });

  it('does nothing the second time with the same Tone and audio', () => {
    const { Tone, destinationOutput } = fakeTone();
    const kit = audio();
    useTone(Tone, kit);
    useTone(Tone, kit);
    expect(Tone.contexts).toHaveLength(1);
    expect(destinationOutput.connected).toEqual([kit.input]);
  });

  it('says what to pass when an argument is wrong', () => {
    expect(() => useTone(undefined as never, audio())).toThrow(/first argument must be Tone\.js.*<script src=/);
    expect(() => useTone(fakeTone().Tone, {} as AudioKit)).toThrow(/await startAudio\(\{ bio \}\)/);
  });

  it('says on plain http (phones) which Tone.js nodes need AudioWorklet', () => {
    const info = vi.mocked(console.info);
    useTone(fakeTone().Tone, { ctx: { currentTime: 0, audioWorklet: {} }, input: {} } as unknown as AudioKit);
    expect(info).not.toHaveBeenCalled();
    useTone(fakeTone().Tone, audio()); // no audioWorklet: not a secure context
    expect(info.mock.calls[0]![0]).toMatch(/plain http.*Freeverb.*LowpassCombFilter.*Tone\.Reverb/);
  });

  it('lists the same AudioWorklet nodes in the README and the student guide', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
    const guide = readFileSync(new URL('../../../docs/students/tonejs.md', import.meta.url), 'utf8');
    for (const name of WORKLET_NODES) {
      expect(readme).toContain(name);
      expect(guide).toContain(`\`${name}\``);
    }
  });

  it('fails clearly when Tone.js keeps another AudioContext', () => {
    const { Tone } = fakeTone();
    Tone.getContext = () => ({ rawContext: { other: true } });
    expect(() => useTone(Tone, audio())).toThrow(/did not take the toolkit's AudioContext/);
  });
});

describe('mapSignal', () => {
  it('maps the signal like a Mapping and glides the parameter on the audio clock', () => {
    const ctx = fakeContext(5);
    const filter = { frequency: fakeParam('frequency', ctx) };
    bio.tick({ calm: 0.5 });
    mapSignal(bio, 'calm', filter.frequency, { outRange: [200, 2200], curve: 'exp' });
    const first = filter.frequency.calls.at(-1)!;
    expect(first.type).toBe('target');
    expect(first.value).toBeCloseTo(200 + 0.25 * 2000); // exp: 0.5² = 0.25
    expect(first.time).toBe(5);
    expect(first.tau).toBe(FRAME_TAU);
    ctx.currentTime = 5.5;
    bio.tick({ calm: 1 });
    expect(filter.frequency.calls.at(-1)).toMatchObject({ value: 2200, time: 5.5 });
  });

  it('uses inRange, invert and the extra smoothing', () => {
    const gain = fakeParam('gain', fakeContext());
    mapSignal(bio, 'breath', gain, { inRange: [0.2, 0.6], invert: true, smoothing: 2 });
    bio.tick({ breath: 0.3 });
    const call = gain.calls.at(-1)!;
    expect(call.value).toBeCloseTo(0.75); // (0.3 - 0.2) / 0.4 = 0.25, inverted
    expect(call.tau).toBe(2);
  });

  it('makes small changes bigger with contrast, around the running average', () => {
    const plain = fakeParam('gain', fakeContext());
    const sharp = fakeParam('gain', fakeContext());
    mapSignal(bio, 'alpha', plain);
    mapSignal(bio, 'alpha', sharp, { contrast: 1 });
    bio.run(30, { alpha: 0.5 });
    bio.tick({ alpha: 0.52 });
    expect(plain.calls.at(-1)!.value).toBeCloseTo(0.52);
    expect(sharp.calls.at(-1)!.value).toBeGreaterThan(0.65); // about 0.5 + 0.02 × 10
  });

  it('fades a volume out over about 2 s while the signal is lost, then glides it back', () => {
    const ctx = fakeContext(1);
    const volume = fakeParam('decibels', ctx);
    mapSignal(bio, 'breath', volume, { outRange: [-30, -6] });
    bio.run(3, { breath: 0.5 });
    const before = volume.calls.length;

    bio.setLost({ breath: 'paused' });
    expect(volume.calls.slice(before)).toEqual([{ type: 'target', value: -Infinity, time: 1, tau: LOST_TAU }]);
    bio.run(10); // SimData paused: the same frame again and again
    expect(volume.calls).toHaveLength(before + 1);

    ctx.currentTime = 4;
    bio.setLost({});
    bio.tick();
    expect(volume.calls.at(-1)).toMatchObject({ value: -18, time: 4, tau: RETURN_TAU });
    ctx.currentTime = 6; // the glide back is over: frame by frame again
    bio.tick();
    expect(volume.calls.at(-1)!.tau).toBe(FRAME_TAU);
  });

  it('holds any other parameter while its signal is lost (never a zero pitch)', () => {
    const frequency = fakeParam('frequency', fakeContext());
    mapSignal(bio, 'bpm', frequency, { outRange: [100, 400] });
    bio.run(2);
    const before = frequency.calls.length;
    bio.setLost({ bpm: 'disconnected' }, 'disconnected');
    bio.run(5);
    expect(frequency.calls).toHaveLength(before);
  });

  it('treats a derived value as lost with its source signal', () => {
    const gain = fakeParam('gain', fakeContext());
    mapSignal(bio, 'heart.phase', gain);
    bio.run(2);
    bio.setLost({ bpm: 'paused' });
    expect(gain.calls.at(-1)).toMatchObject({ value: 0, tau: LOST_TAU });
  });

  it('glides to the `lost` value you give, also for a parameter that would hold', () => {
    const frequency = fakeParam('frequency', fakeContext());
    mapSignal(bio, 'calm', frequency, { outRange: [200, 2000], lost: 300 });
    bio.run(2);
    bio.setLost({ calm: 'paused' });
    expect(frequency.calls.at(-1)).toMatchObject({ value: 300, tau: LOST_TAU });
  });

  it('changes a tempo at most every 0.25 s, with rampTo', () => {
    const ctx = fakeContext(0);
    const bpm = fakeTempo(ctx);
    mapSignal(bio, 'bpm', bpm, { outRange: [60, 120] });
    bio.run(30, { bpm: 0.5 }); // one second of frames
    const ramps = bpm.calls.filter((c) => c.type === 'ramp');
    expect(ramps.length).toBeGreaterThanOrEqual(4);
    expect(ramps.length).toBeLessThanOrEqual(5);
    expect(ramps.every((c) => c.tau === TEMPO_EVERY)).toBe(true);
    expect(ramps.at(-1)!.value).toBeCloseTo(90);
    expect(bpm.calls.some((c) => c.type === 'target')).toBe(false);
  });

  it('calls your function on every frame with the value and the time, smoothed', () => {
    const seen: Array<[number, number]> = [];
    mapSignal(bio, 'focus', (value, time) => seen.push([value, time]), { smoothing: 0.5 });
    bio.tick({ focus: 0.8 });
    bio.run(29, { focus: 0.4 });
    expect(seen).toHaveLength(30);
    expect(seen[0]![0]).toBeCloseTo(0.8);
    expect(seen.at(-1)![0]).toBeLessThan(0.8);
    expect(seen.at(-1)![0]).toBeGreaterThan(0.4); // still gliding: smoothing 0.5 s
    expect(seen.at(-1)![1]).toBeCloseTo(bio.time); // the time of the frame it was sent on
  });

  it('fades a function to its `lost` value on a timer, even when frames stop', () => {
    vi.useFakeTimers();
    const seen: number[] = [];
    mapSignal(bio, 'calm', (value) => seen.push(value), { lost: 0 });
    bio.run(3, { calm: 0.8 });
    bio.setLost({ calm: 'disconnected' }, 'disconnected');
    vi.advanceTimersByTime(1000);
    const mid = seen.at(-1)!;
    expect(mid).toBeGreaterThan(0.05);
    expect(mid).toBeLessThan(0.8);
    vi.advanceTimersByTime(3000);
    expect(seen.at(-1)).toBe(0);
  });

  it('glides a function back after the signal returns, not in one step', () => {
    vi.useFakeTimers();
    const seen: number[] = [];
    mapSignal(bio, 'calm', (value) => seen.push(value), { lost: 0 });
    bio.run(3, { calm: 0.8 });
    bio.setLost({ calm: 'paused' });
    vi.advanceTimersByTime(4000);
    expect(seen.at(-1)).toBe(0);
    bio.time += 3; // three seconds paused
    bio.setLost({});
    bio.tick({ calm: 0.8 });
    expect(seen.at(-1)).toBeLessThan(0.1);
    bio.run(15, { calm: 0.8 }); // half a second later: on its way
    expect(seen.at(-1)).toBeGreaterThan(0.3);
    expect(seen.at(-1)).toBeLessThan(0.7);
  });

  it('glides a tempo back from its `lost` value after the signal returns', () => {
    const ctx = fakeContext(0);
    const bpm = Object.assign(fakeTempo(ctx), { value: 120 });
    mapSignal(bio, 'bpm', bpm, { outRange: [80, 160], lost: 60 });
    bio.run(30, { bpm: 0.5 });
    bio.setLost({ bpm: 'paused' });
    expect(bpm.calls.at(-1)).toMatchObject({ type: 'ramp', value: 60 });
    bpm.value = 60; // where the fade got to
    bio.time += 3;
    bio.setLost({});
    bio.tick({ bpm: 0.5 });
    expect(bpm.calls.at(-1)!.value).toBeCloseTo(60);
    bio.run(15, { bpm: 0.5 }); // one more change, a quarter of a second later
    expect(bpm.calls.at(-1)!.value).toBeGreaterThan(80);
    expect(bpm.calls.at(-1)!.value).toBeLessThan(110);
  });

  it('stops: no more updates, no listeners left', () => {
    const gain = fakeParam('gain', fakeContext());
    const stop = mapSignal(bio, 'calm', gain);
    bio.tick();
    const count = gain.calls.length;
    stop();
    bio.run(5);
    expect(gain.calls).toHaveLength(count);
    expect(bio.listeners()).toBe(0);
  });

  it('uses the shared AudioContext for a plain AudioParam', () => {
    const ctx = { currentTime: 42 };
    const Tone = { setContext() {}, getContext: () => ({ rawContext: ctx }), getDestination: () => ({ output: { connect() {}, disconnect() {} } }) };
    useTone(Tone, { ctx, input: {} } as unknown as AudioKit);
    const native = fakeParam(undefined, null);
    mapSignal(bio, 'calm', native);
    bio.tick();
    expect(native.calls.at(-1)!.time).toBe(42);
  });

  it('says what is wrong with the signal, the target or the options', () => {
    const gain = fakeParam('gain', fakeContext());
    expect(() => mapSignal(bio, 'clam' as never, gain)).toThrow(/'clam' is not a signal\. Signals are: breath, bpm/);
    expect(() => mapSignal(bio, 'calm', 0.5 as never)).toThrow(/not its value/);
    expect(() => mapSignal(bio, 'calm', { name: 'Filter', frequency: {} } as never)).toThrow(/a Filter\. Pass one of its parameters, such as \.frequency/);
    expect(() => mapSignal(bio, 'calm', gain, { outRange: [200] as never })).toThrow(/"outRange" must be two numbers/);
    expect(() => mapSignal(bio, 'calm', gain, { lost: 'fade' as never })).toThrow(/"lost" must be 'hold' or a number/);
  });

  it('warns when a frequency has no outRange', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mapSignal(bio, 'calm', fakeParam('frequency', fakeContext()));
    expect(warn.mock.calls[0]![0]).toMatch(/in frequency, but no outRange.*\[200, 2000\]/);
  });

  it('warns once when a Tone.js object comes from another AudioContext than useTone()', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const shared = { currentTime: 1 };
    useTone({ setContext() {}, getContext: () => ({ rawContext: shared }), getDestination: () => ({ output: { connect() {}, disconnect() {} } }) }, {
      ctx: shared,
      input: {},
    } as unknown as AudioKit);
    const early = fakeParam('gain', fakeContext(), { early: true });
    mapSignal(bio, 'calm', early);
    mapSignal(bio, 'breath', early);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![0]).toMatch(/another AudioContext.*after useTone.*Tone\.getTransport\(\)/);
  });
});

describe('mapEvent', () => {
  it('plays a Tone.js instrument on each event, at the event time', () => {
    const ctx = fakeContext(10);
    const kick = fakeSynth('MembraneSynth', ctx);
    mapEvent(bio, 'heartbeat', kick, { note: 'D1', duration: '16n' });
    bio.emit('heartbeat', heartbeat(10.03));
    expect(kick.calls).toEqual([['D1', '16n', 10.03, 1]]);
  });

  it('plays D4 for an eighth note by default', () => {
    const synth = fakeSynth();
    mapEvent(bio, 'breath.in', synth);
    bio.emit('breath.in', { time: 10.01, rate: 6 });
    expect(synth.calls[0]).toEqual([DEFAULT_NOTE, DEFAULT_DURATION, 10.01, 1]);
  });

  it('takes the velocity and the note from the event', () => {
    const synth = fakeSynth();
    mapEvent(bio, 'heartbeat', synth, { note: (e) => (e.count % 2 ? 'D2' : 'A2'), velocity: (e) => 0.5 + e.strength });
    bio.emit('heartbeat', heartbeat(10.02, 0.8));
    expect(synth.calls[0]).toEqual(['D2', '8n', 10.02, 1]); // 1.3 is kept within 0–1
  });

  it('gives a chord to a PolySynth as a list', () => {
    const pad = fakeSynth('PolySynth');
    mapEvent(bio, 'state.change', pad, { note: ['D3', 'A3', 'E4'], duration: 2 });
    bio.emit('state.change', { time: 10.05, from: 'Baseline', to: 'Stress', fromId: 0, toId: 2 });
    expect(pad.calls[0]).toEqual([['D3', 'A3', 'E4'], 2, 10.05, 1]);
  });

  it('plays a NoiseSynth without a note', () => {
    const noise = fakeSynth('NoiseSynth');
    mapEvent(bio, 'breath.out', noise, { duration: '2n', velocity: 0.3 });
    bio.emit('breath.out', { time: 10.04, rate: 6 });
    expect(noise.calls[0]).toEqual(['2n', 10.04, 0.3]);
  });

  it('starts a Player', () => {
    const starts: number[] = [];
    const player = { name: 'Player', start: (t: number) => starts.push(t) };
    mapEvent(bio, 'eda.burst', player);
    bio.emit('eda.burst', { time: 10.02, level: 0.1 });
    expect(starts).toEqual([10.02]);
  });

  it('calls your function with the time first, then the event', () => {
    const seen: unknown[][] = [];
    mapEvent(bio, 'heartbeat', (time, e) => seen.push([time, e.bpm]));
    bio.emit('heartbeat', heartbeat(10.05));
    expect(seen).toEqual([[10.05, 60]]);
  });

  it('never starts two notes on one instrument at the same time (Tone.js would throw)', () => {
    const synth = fakeSynth();
    mapEvent(bio, 'heartbeat', synth);
    mapEvent(bio, 'breath.in', synth);
    bio.emit('heartbeat', heartbeat(10.02));
    bio.emit('breath.in', { time: 10.02, rate: 6 });
    const [a, b] = synth.calls.map((c) => c[2] as number);
    expect(b! - a!).toBeCloseTo(MIN_GAP);
  });

  it('plays an event that is already late right away, not in the past', () => {
    const ctx = fakeContext(12);
    const synth = fakeSynth('Synth', ctx);
    bio.time = 12;
    mapEvent(bio, 'heartbeat', synth);
    bio.emit('heartbeat', heartbeat(11.9));
    expect(synth.calls[0]![2]).toBe(12);
  });

  it('moves event times to the audio clock when the Bio has its own clock', () => {
    const ctx = fakeContext(3); // audio clock
    const synth = fakeSynth('Synth', ctx);
    bio.time = 100; // the Bio clock (startAudio without { bio })
    mapEvent(bio, 'heartbeat', synth);
    bio.emit('heartbeat', heartbeat(100.04));
    expect(synth.calls[0]![2]).toBeCloseTo(3.04);
  });

  it('plays on a Crossing: a signal passing a level', () => {
    const bell = fakeSynth('FMSynth');
    mapEvent(bio, 'calm', bell, { level: 0.7, note: 'A5' });
    bio.run(3, { calm: 0.5 });
    bio.run(3, { calm: 0.8 }); // up past 0.7
    bio.run(3, { calm: 0.5 }); // down: not by default
    expect(bell.calls).toHaveLength(1);
    expect(bell.calls[0]![0]).toBe('A5');
  });

  it('plays on crossings both ways when asked', () => {
    const seen: string[] = [];
    mapEvent(bio, 'focus', (_t, e) => seen.push(e.direction), { level: 0.6, direction: 'both' });
    bio.run(2, { focus: 0.4 });
    bio.run(2, { focus: 0.8 });
    bio.run(2, { focus: 0.4 });
    expect(seen).toEqual(['up', 'down']);
  });

  it('says what is wrong with the event, the level or the target', () => {
    const synth = fakeSynth();
    expect(() => mapEvent(bio, 'heartbeats' as never, synth)).toThrow(/not an event or a signal\. Events are: heartbeat/);
    expect(() => mapEvent(bio, 'calm', synth, {} as never)).toThrow(/a signal needs a level to cross.*\{ level: 0\.7 \}/);
    expect(() => mapEvent(bio, 'calm', synth, { level: 70 })).toThrow(/normalise\('calm', 70\)/);
    expect(() => mapEvent(bio, 'heartbeat', {} as never)).toThrow(/must be a Tone\.js instrument/);
  });

  it('reports an error from Tone.js once, in the console, and keeps going', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let calls = 0;
    const broken = {
      triggerAttackRelease() {
        calls++;
        throw new Error('bad note');
      },
    };
    mapEvent(bio, 'heartbeat', broken);
    bio.emit('heartbeat', heartbeat(10.1));
    bio.emit('heartbeat', heartbeat(10.2));
    expect(calls).toBe(2);
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('stops listening', () => {
    const synth = fakeSynth();
    const stop = mapEvent(bio, 'heartbeat', synth);
    stop();
    bio.emit('heartbeat', heartbeat(10.1));
    expect(synth.calls).toHaveLength(0);
    expect(bio.listeners()).toBe(0);
  });
});
