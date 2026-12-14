import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMidiBridge, describeMidiProfile, midiPanic, SIGNALS } from 'blueprint-sound';
import type {
  Bio,
  BioEventMap,
  BioFrame,
  BioStatus,
  CrossEvent,
  CrossOptions,
  EventName,
  LostReason,
  MidiSink,
  ReadableName,
  SignalName,
  StateId,
  Unsubscribe,
} from 'blueprint-sound';
import { GM_STATES, gmChord } from '../src/midi/gm.js';
import { watchCross } from '../src/core/cross.js';

// ---------------------------------------------------------------- fakes

/** A Bio whose clock, values, status and events the test drives by hand. */
class FakeBio implements Bio {
  t = 10;
  values: Partial<Record<ReadableName, number>> = {};
  status: BioStatus = { connection: 'live', source: 'demo', url: 'demo:', paused: false, detached: false, lost: {} };
  frame: BioFrame | null = null;
  private listeners = new Map<string, Set<(arg: never) => void>>();

  n(name: ReadableName): number {
    return this.values[name] ?? 0.5;
  }
  value(name: ReadableName): number {
    return this.n(name);
  }
  lost(name: SignalName): LostReason | null {
    return this.status.lost[name] ?? null;
  }
  on<E extends EventName>(event: E, callback: (event: BioEventMap[E]) => void): Unsubscribe {
    return this.listen(event, callback);
  }
  onCross(signal: ReadableName, level: number | CrossOptions, callback: (event: CrossEvent) => void): Unsubscribe {
    return watchCross(this, signal, level, callback);
  }
  onFrame(callback: (frame: BioFrame) => void): Unsubscribe {
    return this.listen('frame', callback);
  }
  onStatus(callback: (status: BioStatus) => void): Unsubscribe {
    return this.listen('status', callback);
  }
  clock(): number {
    return this.t;
  }
  useClock(): void {}
  send(): void {}
  close(): void {}

  private listen(kind: string, callback: (arg: never) => void): Unsubscribe {
    if (!this.listeners.has(kind)) this.listeners.set(kind, new Set());
    this.listeners.get(kind)!.add(callback);
    return () => this.listeners.get(kind)!.delete(callback);
  }
  private emit(kind: string, arg: unknown): void {
    for (const cb of this.listeners.get(kind) ?? []) (cb as (a: unknown) => void)(arg);
  }

  /** A frame arrives at time t. */
  tick(t = this.t + 1 / 30, stateId: StateId = 0): void {
    this.t = t;
    this.frame = { time: t, stateId, state: 'Baseline', stage: '', artifact: false, breathPhase: 'inhale' } as BioFrame;
    this.emit('frame', this.frame);
  }
  event<E extends EventName>(name: E, event: BioEventMap[E]): void {
    this.emit(name, event);
  }
  setLost(lost: Partial<Record<SignalName, LostReason>>): void {
    this.status = { ...this.status, lost };
    this.emit('status', this.status);
  }
  loseAll(reason: LostReason): void {
    this.setLost(Object.fromEntries(SIGNALS.map((s) => [s, reason])));
  }
}

interface Sent {
  data: number[];
  at?: number;
}

class FakeSink implements MidiSink {
  sent: Sent[] = [];
  send(data: number[] | Uint8Array, timestamp?: number): void {
    this.sent.push(timestamp === undefined ? { data: [...data] } : { data: [...data], at: timestamp });
  }
  take(): Sent[] {
    const out = this.sent;
    this.sent = [];
    return out;
  }
}

const ch = (status: number) => (status & 0x0f) + 1;
const kind = (status: number) => status & 0xf0;
const ccs = (sent: Sent[], controller?: number) =>
  sent.filter((m) => kind(m.data[0]!) === 0xb0 && (controller === undefined || m.data[1] === controller));
const noteOns = (sent: Sent[]) => sent.filter((m) => kind(m.data[0]!) === 0x90);
const noteOffs = (sent: Sent[]) => sent.filter((m) => kind(m.data[0]!) === 0x80);
const programs = (sent: Sent[]) => sent.filter((m) => kind(m.data[0]!) === 0xc0);
const bends = (sent: Sent[]) => sent.filter((m) => kind(m.data[0]!) === 0xe0);

let bio: FakeBio;
let sink: FakeSink;

beforeEach(() => {
  bio = new FakeBio();
  sink = new FakeSink();
  // Web MIDI time (ms) = bio clock (s) × 1000, so timestamps are easy to read.
  vi.spyOn(performance, 'now').mockImplementation(() => bio.t * 1000);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

// ---------------------------------------------------------------- map profile

describe('MIDI bridge, map profile', () => {
  it('sends every signal as its CC from bio-schema.json, scaled to 0–127', () => {
    bio.values = { alpha: 0, beta: 1, breath: 0.5, focus: 0.25 };
    createMidiBridge(bio, sink);
    bio.tick();
    const sent = ccs(sink.take());
    expect(sent).toHaveLength(14);
    const byCc = new Map(sent.map((m) => [m.data[1], m.data[2]]));
    expect(byCc.get(22)).toBe(0); // alpha
    expect(byCc.get(24)).toBe(127); // beta
    expect(byCc.get(28)).toBe(64); // breath 0.5
    expect(byCc.get(102)).toBe(32); // focus 0.25
    expect(sent.every((m) => m.data[0] === 0xb0)).toBe(true); // channel 1
  });

  it('uses the channel option', () => {
    createMidiBridge(bio, sink, { channel: 3 });
    bio.tick();
    expect(ccs(sink.take()).every((m) => ch(m.data[0]!) === 3)).toBe(true);
    expect(() => createMidiBridge(bio, sink, { channel: 0 })).toThrow(RangeError);
    expect(() => createMidiBridge(bio, sink, { channel: 17 })).toThrow(RangeError);
  });

  it('sends a CC only when its value changes', () => {
    createMidiBridge(bio, sink);
    bio.tick();
    sink.take();
    bio.tick();
    expect(sink.take()).toHaveLength(0);
    bio.values.alpha = 0.9;
    bio.tick();
    expect(sink.take().map((m) => m.data)).toEqual([[0xb0, 22, 114]]);
  });

  it('sends one CC at most 30 times per second, even with faster frames', () => {
    createMidiBridge(bio, sink, { only: ['alpha'] });
    const start = bio.t;
    for (let i = 0; i < 120; i++) {
      bio.values.alpha = i / 120; // changes on every frame
      bio.tick(start + i / 120);
    }
    const count = ccs(sink.take(), 22).length;
    expect(count).toBeLessThanOrEqual(30);
    expect(count).toBeGreaterThanOrEqual(25);
  });

  it('plays events as note on / note off pairs 100 ms apart, on the event time', () => {
    createMidiBridge(bio, sink, { only: ['heartbeat', 'breath.in', 'breath.out', 'eda.burst', 'artifact.on'] });
    bio.tick();
    sink.take();
    bio.event('heartbeat', { time: bio.t + 0.03, bpm: 60, count: 1, strength: 1 });
    const beat = sink.take();
    expect(beat).toEqual([
      { data: [0x90, 36, 127], at: bio.t * 1000 + 30 },
      { data: [0x80, 36, 0], at: bio.t * 1000 + 130 },
    ]);

    bio.event('heartbeat', { time: bio.t, bpm: 60, count: 2, strength: 0 });
    const [on, off] = sink.take();
    expect(on!.data).toEqual([0x90, 36, 40]); // weak beat, still audible
    expect(on!.at).toBeUndefined(); // "now"
    expect(off!.at).toBe(bio.t * 1000 + 100);

    bio.event('breath.in', { time: bio.t, rate: 6 });
    bio.event('breath.out', { time: bio.t, rate: 6 });
    bio.event('eda.burst', { time: bio.t, level: 2.5 });
    bio.event('artifact.on', { time: bio.t });
    const sent = sink.take();
    expect(noteOns(sent).map((m) => m.data[1])).toEqual([38, 40, 42, 44]);
    expect(noteOffs(sent).map((m) => m.data[1])).toEqual([38, 40, 42, 44]);
    expect(noteOns(sent)[2]!.data[2]).toBe(127); // EDA level 2.5 µS = top of the range
  });

  it('sends a program change on state.change for states 0–3 only', () => {
    createMidiBridge(bio, sink, { only: ['state.change'], channel: 2 });
    bio.event('state.change', { time: bio.t, from: 'Baseline', to: 'Stress', fromId: 0, toId: 2 });
    expect(sink.take().map((m) => m.data)).toEqual([[0xc1, 2]]);
    bio.event('state.change', { time: bio.t, from: 'Stress', to: 'Active Focus', fromId: 2, toId: 5 });
    expect(sink.take()).toHaveLength(0);
  });

  it('solo (learn mode) sends only that signal, repeated every second, then everything again', () => {
    const bridge = createMidiBridge(bio, sink);
    bio.tick();
    sink.take();

    bridge.solo('alpha');
    bio.values = { alpha: 0.5, beta: 0.9 };
    bio.tick(); // sent at once, even though alpha did not change
    expect(sink.take().map((m) => m.data)).toEqual([[0xb0, 22, 64]]);

    bio.event('heartbeat', { time: bio.t, bpm: 60, count: 1, strength: 1 });
    expect(sink.take()).toHaveLength(0);

    for (let i = 0; i < 29; i++) bio.tick();
    expect(sink.take()).toHaveLength(0); // unchanged, under a second
    bio.tick(bio.t + 0.1);
    expect(sink.take().map((m) => m.data)).toEqual([[0xb0, 22, 64]]); // learn repeat

    bridge.solo(null);
    bio.tick();
    expect(ccs(sink.take(), 24).map((m) => m.data[2])).toEqual([114]); // beta catches up
  });

  it('solo on an event repeats its note so MIDI learn can catch a rare event', () => {
    const bridge = createMidiBridge(bio, sink);
    bio.tick();
    sink.take();
    bridge.solo('eda.burst');
    bio.tick();
    expect(noteOns(sink.take()).map((m) => m.data[1])).toEqual([42]);
    bio.tick(bio.t + 1);
    expect(sink.take()).toHaveLength(0);
    bio.tick(bio.t + 0.6);
    expect(noteOns(sink.take()).map((m) => m.data[1])).toEqual([42]);
  });

  it('stops a lost signal’s CC without sending 0, and resumes when it is back', () => {
    createMidiBridge(bio, sink);
    bio.tick();
    sink.take();
    bio.setLost({ alpha: 'detached', beta: 'detached' });
    bio.values = { alpha: 0, beta: 0, bpm: 0.9 };
    bio.tick();
    const during = ccs(sink.take());
    expect(during.map((m) => m.data[1])).toEqual([26]); // only bpm
    bio.setLost({});
    bio.values.alpha = 0.7;
    bio.tick();
    const after = new Map(ccs(sink.take()).map((m) => [m.data[1], m.data[2]]));
    expect(after.get(22)).toBe(89);
  });

  it('sends nothing for signals while every signal is lost (paused or disconnected)', () => {
    createMidiBridge(bio, sink);
    bio.tick();
    sink.take();
    bio.loseAll('paused');
    bio.values = { alpha: 0.1, bpm: 0.1 };
    bio.tick();
    expect(sink.take()).toHaveLength(0);
  });

  it('stop() sends all notes off and reset controllers, then nothing more', () => {
    const bridge = createMidiBridge(bio, sink, { channel: 5 });
    bio.tick();
    sink.take();
    bridge.stop();
    expect(sink.take().map((m) => m.data)).toEqual([
      [0xb4, 123, 0],
      [0xb4, 121, 0],
    ]);
    bio.values.alpha = 0.99;
    bio.tick();
    bio.event('heartbeat', { time: bio.t, bpm: 60, count: 1, strength: 1 });
    expect(sink.take()).toHaveLength(0);
  });
});

// ---------------------------------------------------------------- GM profile

describe('MIDI bridge, GM profile', () => {
  const D_MAJOR = new Set([2, 4, 6, 7, 9, 11, 1]);
  const D_PHRYGIAN = new Set([2, 3, 5, 7, 9, 10, 0]);

  it('sets the state’s sound, holds a pad chord and sends the GM controllers', () => {
    bio.values = { breath: 1, calm: 0, beta: 1, coherence: 1 };
    createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick(undefined, 0);
    const sent = sink.take();
    expect(programs(sent).map((m) => m.data)).toEqual([
      [0xc0, GM_STATES[0].program],
      [0xc1, GM_STATES[0].program],
    ]);
    const on = noteOns(sent);
    expect(on).toHaveLength(8); // bass + triad, on the pad and its copy
    expect(new Set(on.map((m) => ch(m.data[0]!)))).toEqual(new Set([1, 2]));
    for (const m of on) expect(D_MAJOR.has(m.data[1]! % 12)).toBe(true);
    expect(ccs(sent, 11).map((m) => m.data[2])).toEqual([127, 127]); // full breath
    expect(ccs(sent, 91).map((m) => m.data[2])).toEqual([16, 16]); // no calm: dry, not silent
    expect(ccs(sent, 74).map((m) => m.data[2])).toEqual([120, 120]);
    expect(ccs(sent, 1).map((m) => m.data[2])).toEqual([80, 80]);
    expect(bends(sent).map((m) => m.data)).toEqual([[0xe1, 0, 64]]); // centre: pure at full coherence
  });

  it('detunes the copy as coherence falls', () => {
    bio.values = { coherence: 0 };
    createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    const [bend] = bends(sink.take());
    const value = bend!.data[1]! + (bend!.data[2]! << 7);
    expect(value).toBe(8192 + 1024); // +25 cents with the GM ±2 semitone range
  });

  it('plays heartbeats as a kick and EDA bursts as a crash on channel 10', () => {
    createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    sink.take();
    bio.event('heartbeat', { time: bio.t + 0.02, bpm: 70, count: 1, strength: 0 });
    bio.event('eda.burst', { time: bio.t, level: 0.1 });
    const sent = sink.take();
    expect(sent[0]).toEqual({ data: [0x99, 36, 50], at: bio.t * 1000 + 20 });
    expect(sent[1]).toEqual({ data: [0x89, 36, 0], at: bio.t * 1000 + 120 });
    expect(sent[2]!.data.slice(0, 2)).toEqual([0x99, 49]);
  });

  it('moves to a new chord, in the scale, on each breath out', () => {
    createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    const first = noteOns(sink.take()).filter((m) => ch(m.data[0]!) === 1).map((m) => m.data[1]!);
    bio.event('breath.out', { time: bio.t, rate: 6 });
    const sent = sink.take();
    const second = gmChord(0, 1, first);
    expect(second).not.toEqual(first);
    const released = noteOffs(sent).filter((m) => ch(m.data[0]!) === 1).map((m) => m.data[1]);
    const started = noteOns(sent).filter((m) => ch(m.data[0]!) === 1).map((m) => m.data[1]);
    expect(released).toEqual(first.filter((n) => !second.includes(n)));
    expect(started).toEqual(second.filter((n) => !first.includes(n)));
    for (const n of second) expect(D_MAJOR.has(n % 12)).toBe(true);
    bio.event('breath.in', { time: bio.t, rate: 6 });
    expect(sink.take()).toHaveLength(0); // GM only uses the exhale
  });

  it('changes sound and scale on state.change', () => {
    createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    sink.take();
    bio.event('state.change', { time: bio.t, from: 'Baseline', to: 'Stress', fromId: 0, toId: 2 });
    const sent = sink.take();
    expect(programs(sent).map((m) => m.data[1])).toEqual([96, 96]); // FX 1 "rain"
    for (const m of noteOns(sent)) expect(D_PHRYGIAN.has(m.data[1]! % 12)).toBe(true);
    expect(noteOns(sent).length).toBeGreaterThan(0);
  });

  it('keeps every pad note within a playable range and voice-leads smoothly', () => {
    for (const state of [0, 1, 2, 3] as const) {
      let previous: number[] = [];
      for (let step = 0; step < 8; step++) {
        const chord = gmChord(state, step, previous);
        expect(chord).toHaveLength(4);
        expect(new Set(chord).size).toBe(4); // no doubled note on one channel
        for (const n of chord) expect(n).toBeGreaterThanOrEqual(45), expect(n).toBeLessThanOrEqual(80);
        expect(chord[0]!).toBeLessThan(Math.min(...chord.slice(1))); // bass under the triad
        if (previous.length) {
          const moved = chord.slice(1).reduce((s, n, i) => s + Math.abs(n - previous[i + 1]!), 0);
          expect(moved).toBeLessThanOrEqual(9);
        }
        previous = chord;
      }
    }
  });

  it('Signal lost: fades the pad over about 2 seconds, then releases it; restarts when live', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    bio.values = { breath: 1 };
    createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    sink.take();

    bio.loseAll('disconnected');
    expect(sink.take()).toHaveLength(0); // no jump to silence

    vi.advanceTimersByTime(1000);
    const half = ccs(sink.take(), 11).filter((m) => ch(m.data[0]!) === 1).map((m) => m.data[2]!);
    expect(half.length).toBeGreaterThanOrEqual(8);
    expect(half[half.length - 1]).toBeGreaterThan(50); // still sounding half-way
    expect(half[half.length - 1]).toBeLessThan(80);
    for (let i = 1; i < half.length; i++) expect(half[i]!).toBeLessThan(half[i - 1]!);

    vi.advanceTimersByTime(1000);
    const end = sink.take();
    expect(ccs(end, 11).at(-1)!.data[2]).toBe(0);
    expect(noteOffs(end)).toHaveLength(8);

    bio.setLost({});
    bio.tick();
    const back = sink.take();
    expect(noteOns(back)).toHaveLength(8);
    expect(ccs(back, 11).map((m) => m.data[2])).toEqual([127, 127]);
  });

  it('Signal lost then back before the fade ends keeps the same chord', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
    createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    sink.take();
    bio.loseAll('paused');
    vi.advanceTimersByTime(500);
    bio.setLost({});
    bio.tick();
    vi.advanceTimersByTime(3000);
    const sent = sink.take();
    expect(noteOffs(sent)).toHaveLength(0);
    expect(noteOns(sent)).toHaveLength(0);
  });

  it('a detached sensor keeps the pad and holds only the lost controllers', () => {
    createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    sink.take();
    bio.setLost({ beta: 'detached', calm: 'detached' });
    bio.values = { beta: 0, calm: 0, breath: 0.2 };
    bio.tick();
    const sent = sink.take();
    expect(noteOffs(sent)).toHaveLength(0);
    expect(ccs(sent, 74)).toHaveLength(0);
    expect(ccs(sent, 91)).toHaveLength(0);
    expect(ccs(sent, 11).length).toBe(2);
  });

  it('solo on the heartbeat silences the pad; solo(null) brings it back', () => {
    const bridge = createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    sink.take();
    bridge.solo('heartbeat');
    expect(noteOffs(sink.take())).toHaveLength(8);
    bio.values.breath = 0.1;
    bio.tick();
    bio.event('heartbeat', { time: bio.t, bpm: 60, count: 1, strength: 1 });
    bio.event('breath.out', { time: bio.t, rate: 6 });
    const during = sink.take();
    expect(noteOns(during).map((m) => m.data[0])).toEqual([0x99]);
    expect(ccs(during)).toHaveLength(0);
    bridge.solo(null);
    bio.tick();
    expect(noteOns(sink.take())).toHaveLength(8);
  });

  it('solo on breath keeps the pad and sends only CC 11', () => {
    const bridge = createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    sink.take();
    bridge.solo('breath');
    bio.values = { breath: 0, calm: 1 };
    bio.tick();
    bio.event('breath.out', { time: bio.t, rate: 6 });
    const sent = sink.take();
    expect(noteOffs(sent)).toHaveLength(0);
    expect(noteOns(sent)).toHaveLength(0);
    expect(sent.map((m) => m.data)).toEqual([
      [0xb0, 11, 40],
      [0xb1, 11, 40],
    ]);
  });

  it('stop() releases the pad and resets channels 1, 2 and 10', () => {
    const bridge = createMidiBridge(bio, sink, { profile: 'gm' });
    bio.tick();
    sink.take();
    bridge.stop();
    const sent = sink.take();
    expect(noteOffs(sent)).toHaveLength(8);
    expect(new Set(ccs(sent, 123).map((m) => ch(m.data[0]!)))).toEqual(new Set([1, 2, 10]));
    expect(new Set(ccs(sent, 121).map((m) => ch(m.data[0]!)))).toEqual(new Set([1, 2, 10]));
  });

  it('keeps the pad off channel 10 whatever channel is chosen', () => {
    createMidiBridge(bio, sink, { profile: 'gm', channel: 9 });
    bio.tick();
    const chans = new Set(noteOns(sink.take()).map((m) => ch(m.data[0]!)));
    expect(chans).toEqual(new Set([9, 11]));
  });
});

// ---------------------------------------------------------------- profile switch, routes, panic

describe('MIDI bridge, switching and helpers', () => {
  it('setProfile silences the old profile and starts the new one', () => {
    const bridge = createMidiBridge(bio, sink);
    bio.tick();
    sink.take();
    bridge.setProfile('gm');
    const switched = sink.take();
    expect(ccs(switched, 123).map((m) => ch(m.data[0]!))).toEqual([1]);
    expect(programs(switched)).toHaveLength(2);
    expect(noteOns(switched)).toHaveLength(8);
    bridge.setProfile('map');
    const back = sink.take();
    expect(noteOffs(back)).toHaveLength(8);
    expect(new Set(ccs(back, 123).map((m) => ch(m.data[0]!)))).toEqual(new Set([1, 2, 10]));
  });

  it('reports what it sends through onSend', () => {
    const seen: string[] = [];
    createMidiBridge(bio, sink, { only: ['alpha', 'heartbeat'], onSend: (name) => seen.push(name) });
    bio.tick();
    bio.event('heartbeat', { time: bio.t, bpm: 60, count: 1, strength: 1 });
    expect(seen).toEqual(['alpha', 'heartbeat']);
  });

  it('describes each profile in plain words', () => {
    const map = describeMidiProfile('map', 1);
    expect(map).toHaveLength(14 + 6);
    expect(map.find((r) => r.name === 'alpha')!.message).toBe('CC 22 · ch 1');
    expect(map.find((r) => r.name === 'heartbeat')!.message).toBe('Note 36 · ch 1');
    const gm = describeMidiProfile('gm', 1);
    expect(gm.map((r) => r.name)).toEqual(['breath', 'calm', 'beta', 'coherence', 'heartbeat', 'breath.out', 'state.change', 'eda.burst']);
    expect(gm.find((r) => r.name === 'heartbeat')!.message).toContain('ch 10');
  });

  it('midiPanic silences all 16 channels', () => {
    midiPanic(sink);
    const sent = sink.take();
    expect(sent).toHaveLength(48);
    expect(new Set(sent.map((m) => ch(m.data[0]!))).size).toBe(16);
  });
});
