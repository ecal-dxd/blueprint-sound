// Test helpers for ticket T05: a fake Bio and a fake Instrument that record what happens.
import type {
  Bio,
  BioEventMap,
  BioFrame,
  BioStatus,
  CrossEvent,
  CrossOptions,
  EventName,
  Instrument,
  InstrumentId,
  LostReason,
  ReadableName,
  SignalName,
  SimDataFrame,
  Unsubscribe,
} from 'blueprint-sound';
import { DERIVED, LOST_ON_DETACH, SIGNALS, normalise, schema } from 'blueprint-sound';
import { watchCross } from '../src/core/cross.js';

type Listener = (value: never) => void;

/** A Bio you drive by hand: set values, emit frames, events and lost signals. */
export class FakeBio implements Bio {
  status: BioStatus = { connection: 'live', source: 'demo', url: 'demo:baseline', paused: false, detached: false, lost: {} };
  frame: BioFrame | null = null;
  /** Normalised values returned by n(). Anything not set reads 0.5. */
  values: Partial<Record<ReadableName, number>> = {};
  time = 0;
  private clockFn: () => number = () => this.time;
  private frames = new Set<(frame: BioFrame) => void>();
  private statuses = new Set<(status: BioStatus) => void>();
  private events = new Map<EventName, Set<Listener>>();

  value(name: ReadableName): number {
    return this.n(name);
  }
  n(name: ReadableName): number {
    return this.values[name] ?? 0.5;
  }
  lost(name: SignalName): LostReason | null {
    return this.status.lost[name] ?? null;
  }
  on<E extends EventName>(event: E, callback: (event: BioEventMap[E]) => void): Unsubscribe {
    const set = this.events.get(event) ?? new Set();
    this.events.set(event, set);
    set.add(callback as Listener);
    return () => set.delete(callback as Listener);
  }
  onCross(signal: ReadableName, level: number | CrossOptions, callback: (event: CrossEvent) => void): Unsubscribe {
    return watchCross(this, signal, level, callback);
  }
  onFrame(callback: (frame: BioFrame) => void): Unsubscribe {
    this.frames.add(callback);
    return () => this.frames.delete(callback);
  }
  onStatus(callback: (status: BioStatus) => void): Unsubscribe {
    this.statuses.add(callback);
    return () => this.statuses.delete(callback);
  }
  clock(): number {
    return this.clockFn();
  }
  useClock(clock: () => number): void {
    this.clockFn = clock;
  }
  send(): void {}
  close(): void {}

  // --- drive it ----------------------------------------------------------

  /** Advance the clock by dt seconds and deliver a frame. */
  tick(values: Partial<Record<ReadableName, number>> = {}, dt = 1 / 30): void {
    Object.assign(this.values, values);
    this.time += dt;
    this.frame = { time: this.time } as BioFrame;
    for (const cb of [...this.frames]) cb(this.frame);
  }
  /** Run n frames at 30 Hz with the same values. */
  run(frames: number, values: Partial<Record<ReadableName, number>> = {}): void {
    for (let i = 0; i < frames; i++) this.tick(values);
  }
  emit<E extends EventName>(event: E, payload: BioEventMap[E]): void {
    for (const cb of [...(this.events.get(event) ?? [])]) (cb as (e: BioEventMap[E]) => void)(payload);
  }
  /** Set which signals are lost and tell onStatus listeners. */
  setLost(lost: Partial<Record<SignalName, LostReason>>, connection: BioStatus['connection'] = 'live'): void {
    this.status = { ...this.status, lost, connection, paused: Object.values(lost).includes('paused'), detached: Object.values(lost).includes('detached') };
    for (const cb of [...this.statuses]) cb(this.status);
  }
  listeners(): number {
    let count = this.frames.size + this.statuses.size;
    for (const set of this.events.values()) count += set.size;
    return count;
  }

  /** Feed a SimData frame (from SimDataSimulator): normalise every signal, and mark detach as lost. */
  feed(raw: SimDataFrame, dt = 1 / 30): void {
    const values: Partial<Record<ReadableName, number>> = {};
    for (const name of SIGNALS) {
      const path = (schema.signals as Record<string, { path: string }>)[name]!.path;
      const v = path.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], raw) as number;
      values[name] = normalise(name, v);
    }
    for (const name of DERIVED) values[name] = 0.5;
    const detached = raw.states.artifact_flag && raw.biometrics.eeg.alpha === 0;
    const lost = detached ? Object.fromEntries(LOST_ON_DETACH.map((s) => [s, 'detached' as const])) : {};
    if (detached !== this.status.detached) this.setLost(lost);
    // While a sensor is detached the core holds the last good value, never 0.
    for (const name of SIGNALS) if (this.status.lost[name]) delete values[name];
    this.tick(values, dt);
  }
}

export interface Call {
  type: 'set' | 'trigger' | 'setLost';
  name: string;
  value: number | boolean;
  time: number | undefined;
}

export interface FakeInstrument extends Instrument {
  calls: Call[];
  /** Last value set on each input. */
  last: Map<string, number>;
  disposed: boolean;
  /** The calls of one type, optionally for one input or trigger. */
  of(type: Call['type'], name?: string): Call[];
  clear(): void;
}

export interface FakeInstrumentOptions {
  id?: InstrumentId;
  label?: string;
  inputs?: Record<string, number>;
  triggers?: string[];
  output?: AudioNode;
}

export function fakeInstrument(options: FakeInstrumentOptions = {}): FakeInstrument {
  const inputs = options.inputs ?? { swell: 0.2, warmth: 0.5, pulse: 0.7 };
  const calls: Call[] = [];
  const last = new Map<string, number>();
  const inst: FakeInstrument = {
    id: options.id ?? 'heart-breath',
    label: options.label ?? 'Fake Instrument',
    inputs: Object.entries(inputs).map(([name, value]) => ({ name, label: name, default: value })),
    triggers: (options.triggers ?? ['beat', 'inhale', 'exhale']).map((name) => ({ name, label: name })),
    output: options.output ?? ({} as AudioNode),
    calls,
    last,
    disposed: false,
    set(name, value, time) {
      calls.push({ type: 'set', name, value, time });
      last.set(name, value);
    },
    trigger(name, time, strength = 1) {
      calls.push({ type: 'trigger', name, value: strength, time });
    },
    setLost(name, lost, time) {
      calls.push({ type: 'setLost', name, value: lost, time });
    },
    dispose() {
      inst.disposed = true;
    },
    of(type, name) {
      return calls.filter((c) => c.type === type && (name === undefined || c.name === name));
    },
    clear() {
      calls.length = 0;
    },
  };
  return inst;
}

/** A small AudioParam / GainNode / AudioContext stand-in for play(). */
export function fakeAudio(currentTime = 0) {
  const param = {
    value: 1,
    events: [] as Array<{ type: string; value?: number; time: number }>,
    setTargetAtTime(value: number, time: number) {
      param.events.push({ type: 'target', value, time });
      return param;
    },
    cancelScheduledValues(time: number) {
      param.events.push({ type: 'cancel', time });
      return param;
    },
  };
  const ctx = {
    currentTime,
    created: [] as unknown[],
    createGain() {
      const node = fakeNode({ gain: param });
      ctx.created.push(node);
      return node;
    },
  };
  const input = fakeNode();
  const audio = {
    ctx: ctx as unknown as AudioContext,
    input: input as unknown as AudioNode,
    setVolume() {},
    running: true,
    onStateChange: () => () => {},
    close: async () => {},
  };
  return { audio, ctx, param, input };
}

export interface FakeNode {
  connections: unknown[];
  connect(to: unknown): unknown;
  disconnect(to?: unknown): void;
  [key: string]: unknown;
}

export function fakeNode(extra: Record<string, unknown> = {}): FakeNode {
  const node: FakeNode = {
    ...extra,
    connections: [],
    connect(to) {
      node.connections.push(to);
      return to;
    },
    disconnect(to) {
      node.connections = to === undefined ? [] : node.connections.filter((c) => c !== to);
    },
  };
  return node;
}
