// Optional Tone.js add-on (blueprint-sound/tonejs): the few parts of Tone.js it
// touches, written as plain types. The package never imports Tone.js: students
// load it themselves and pass it in, so the core stays free of dependencies.
// Checked against Tone.js 15.1 (test/tonejs-real-types.ts).
import type { BioEventMap, CrossEvent, CrossOptions, Curve, EventName, Outside } from '../contracts.js';

/**
 * The `Tone` namespace: `window.Tone` from a script tag, or
 * `import * as Tone from 'tone'`.
 */
export interface ToneLike {
  setContext(context: never, disposeOld?: never): unknown;
  getContext(): unknown;
  getDestination?(): unknown;
  readonly Destination?: unknown;
}

/**
 * What mapSignal() can drive: a Tone.js parameter or signal (`filter.frequency`,
 * `synth.volume`, `Tone.getTransport().bpm`), or a Web Audio AudioParam
 * (`gainNode.gain`).
 */
export interface ParamLike {
  setTargetAtTime(value: never, startTime: never, timeConstant: never): unknown;
  /** Tone.js only: 'frequency', 'decibels', 'gain', 'bpm'... */
  readonly units?: string;
  /** Tone.js only. */
  rampTo?(value: never, rampTime: never, startTime: never): unknown;
  /** Tone.js only: the Tone context it belongs to. */
  readonly context?: unknown;
}

/** A function mapSignal() calls with each new value and its audio time. */
export type SignalCallback = (value: number, time: number) => void;

/** What mapSignal() drives: a parameter, or your own function. */
export type SignalTarget = ParamLike | SignalCallback;

/**
 * A Tone.js instrument (Synth, PolySynth, MembraneSynth, NoiseSynth, Sampler...)
 * or anything else with triggerAttackRelease().
 */
export interface ToneInstrumentLike {
  triggerAttackRelease(...args: never[]): unknown;
  readonly name?: string;
  readonly context?: unknown;
}

/** A Tone.js Player (or any source with start()): mapEvent() starts it. */
export interface TonePlayerLike {
  start(...args: never[]): unknown;
  readonly name?: string;
  readonly context?: unknown;
}

/** A function mapEvent() calls on each event, with its audio time first (as Tone.js callbacks do). */
export type EventCallback<Ev> = (time: number, event: Ev) => void;

/** What mapEvent() plays: a Tone.js instrument, a Player, or your own function. */
export type TriggerTarget<Ev> = ToneInstrumentLike | TonePlayerLike | EventCallback<Ev>;

/** A note as Tone.js takes it: 'D4', 'A#3', a frequency in Hz, or a MIDI number with Tone's own helpers. */
export type ToneNote = string | number;

/** The events mapEvent() can listen to: one of the toolkit's Events, or a Crossing. */
export type MappedEvent = BioEventMap[EventName] | CrossEvent;

/**
 * Options for mapSignal(). They read like a Mapping in a Scene file, but the
 * output range is in the parameter's own unit: Hz for a frequency, dB for a
 * volume, BPM for a tempo.
 */
export interface SignalOptions {
  /** Part of the signal (0–1) to use. Default [0, 1]. */
  inRange?: [number, number];
  /** What the parameter gets at each end, in its own unit, e.g. [200, 2000] Hz. Default [0, 1]. */
  outRange?: [number, number];
  /** 'linear' (default), 'exp', 'log' or 'smooth'. */
  curve?: Curve;
  /** Turn the mapping upside down. */
  invert?: boolean;
  /** Outside inRange: 'hold' (default) keeps the nearest end, 'off' goes to outRange[0]. */
  outside?: Outside;
  /** 0 (off, default) to 1: make small changes of the signal bigger (Mapping.contrast). */
  contrast?: number;
  /** Extra smoothing in seconds, on top of the core's. Default 0. */
  smoothing?: number;
  /**
   * What the parameter does while the signal is lost (SimData paused, a
   * sensor detached, the connection gone). 'hold' keeps the last value. A
   * number glides there over about 2 seconds, then glides back when the
   * signal returns. Default: a volume (Tone units 'gain' or 'decibels') fades
   * out; anything else holds.
   */
  lost?: 'hold' | number;
  /**
   * Seconds between updates. Default: every frame (30 per second), or every
   * 0.25 s for a tempo (Tone units 'bpm'), which costs more to change.
   */
  every?: number;
}

/** Options for mapEvent(). */
export interface EventOptions<Ev = MappedEvent> {
  /** The note a Tone instrument plays: a note, a chord (list, PolySynth) or a function of the event. Default 'D4'. */
  note?: ToneNote | ToneNote[] | ((event: Ev) => ToneNote | ToneNote[]);
  /** How long the note lasts: Tone time ('8n', '4n') or seconds. Default '8n'. */
  duration?: string | number;
  /** 0–1, or a function of the event (a heartbeat has `strength`). Default 1. */
  velocity?: number | ((event: Ev) => number);
}

/** Options for mapEvent() on a Crossing: when the signal crosses `level`. */
export type CrossingOptions = EventOptions<CrossEvent> & CrossOptions;
