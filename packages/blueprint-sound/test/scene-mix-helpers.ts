// Test helpers for playScenes() and pause(): gains with their own AudioParam,
// a Bio whose frames carry a SimData state, and a way to stub instruments.
import { vi } from 'vitest';
import type { AudioKit, BioFrame, InstrumentId, ReadableName } from 'blueprint-sound';
import { instruments } from 'blueprint-sound';
import { FakeBio, fakeInstrument, fakeNode, type FakeInstrument, type FakeNode } from './scene-helpers.js';

export interface ParamEvent {
  type: 'target' | 'cancel';
  value?: number;
  time: number;
  timeConstant?: number;
}

/** An AudioParam that records automation and remembers where it is heading. */
export class FakeParam {
  value = 1;
  events: ParamEvent[] = [];
  setTargetAtTime(value: number, time: number, timeConstant: number) {
    this.events.push({ type: 'target', value, time, timeConstant });
    return this;
  }
  cancelScheduledValues(time: number) {
    this.events.push({ type: 'cancel', time });
    return this;
  }
  /** Where the param ends up: the last target, or its value. */
  get target(): number {
    const last = [...this.events].reverse().find((e) => e.type === 'target');
    return last?.value ?? this.value;
  }
  get lastTarget(): ParamEvent | undefined {
    return [...this.events].reverse().find((e) => e.type === 'target');
  }
}

export type FakeGain = FakeNode & { gain: FakeParam };

export function mixAudio(currentTime = 0) {
  const gains: FakeGain[] = [];
  const ctx = {
    currentTime,
    createGain() {
      const node = fakeNode({ gain: new FakeParam() }) as FakeGain;
      gains.push(node);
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
  } as AudioKit;
  return { audio, ctx, gains, input };
}

/** Every instrument create() makes, in order, so each scene gets its own. */
export function stubInstruments(ctx: unknown) {
  const made: Array<{ id: InstrumentId; inst: FakeInstrument; output: FakeNode }> = [];
  for (const id of Object.keys(instruments) as InstrumentId[]) {
    vi.spyOn(instruments[id], 'create').mockImplementation(async () => {
      const output = fakeNode({ context: ctx });
      const inst = fakeInstrument({ id, output: output as unknown as AudioNode, label: id });
      made.push({ id, inst, output });
      return inst;
    });
  }
  return made;
}

/** From an instrument's output: play()'s level → the Mix's fader → its volume gain → the Mix bus. */
export function chainOf(output: FakeNode) {
  const level = output.connections[0] as FakeGain;
  const fader = level.connections[0] as FakeGain;
  const gain = fader.connections[0] as FakeGain;
  const bus = gain.connections[0] as FakeGain;
  return { level, fader, gain, bus };
}

/** A FakeBio whose frames carry SimData's state name. */
export class StateBio extends FakeBio {
  state = 'Baseline / Neutral';
  private readonly frameCallbacks = new Set<(frame: BioFrame) => void>();

  override onFrame(callback: (frame: BioFrame) => void) {
    this.frameCallbacks.add(callback);
    return () => this.frameCallbacks.delete(callback);
  }

  override tick(values: Partial<Record<ReadableName, number>> = {}, dt = 1 / 30): void {
    Object.assign(this.values, values);
    this.time += dt;
    this.frame = { time: this.time, state: this.state } as BioFrame;
    for (const cb of [...this.frameCallbacks]) cb(this.frame);
  }

  /** Change state, then run frames for `seconds`. */
  enter(state: string, seconds = 0) {
    this.state = state;
    this.tick();
    this.run(Math.round(seconds * 30));
  }

  get frameListeners(): number {
    return this.frameCallbacks.size;
  }
}
