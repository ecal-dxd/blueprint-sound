/**
 * Contracts shared by every part of the toolkit.
 *
 * Every ticket builds against these types. Do not change a type here inside a
 * ticket branch: if a contract is wrong or missing something, say so in your
 * pull request and in a message to the core thread (ticket T01), so the change
 * lands once, on main, for everyone.
 *
 * Words follow CONTEXT.md at the repository root (Signal, Event, Signal lost,
 * Instrument, Mapping, Scene, Pack, Player, Bridge...).
 */
import type { SampleSet } from './layers/samples.js';
import type { ToneRecipe } from './layers/made-tones.js';

// ---------------------------------------------------------------------------
// SimData 1.3.0 wire format (WebSocket, port 8081). See docs/simdata-protocol.md.
// ---------------------------------------------------------------------------

export type SimDataMode = 'generative' | 'preset' | 'playback' | 'playlist';

/** One telemetry frame, sent 30 times per second. It has no `type` field. */
export interface SimDataFrame {
  /** Server wall-clock time in ms. Not a musical clock. */
  timestamp: number;
  mode: SimDataMode;
  biometrics: {
    eeg: { alpha: number; beta: number; theta: number; smr: number; gamma: number; delta: number };
    hrv: { bpm: number; rmssd: number; coherence: number };
    respiration: { phase: 'inhale' | 'exhale'; value: number };
    eda: { tonic: number; phasic: number };
  };
  states: {
    state_name: string;
    stage_name: string;
    calm_index: number;
    focus_index: number;
    artifact_flag: boolean;
  };
  playlist_state?: Record<string, unknown>;
}

/** Sent once, right after a client connects. */
export interface SimDataInit {
  type: 'SIMDATA_INIT';
  status: string;
  ports: { ws: number; osc: number };
  isPaused: boolean;
  speed: number;
  mode: SimDataMode;
  datasetName?: string;
}

/** Sent to every client when someone pauses or changes speed. */
export interface SimDataControlState {
  type: 'CONTROL_STATE';
  isPaused: boolean;
  speed: number;
}

export type SimDataMessage = SimDataFrame | SimDataInit | SimDataControlState;

/** SimData's body states. "Preset" means only this in the toolkit (see CONTEXT.md). */
export type PresetKey = 'baseline' | 'meditation' | 'stress' | 'drowsiness';
export const PRESETS: readonly PresetKey[] = ['baseline', 'meditation', 'stress', 'drowsiness'];

export type ArtifactKind = 'blink' | 'clench' | 'detach' | 'none';

/** The control messages the toolkit sends to SimData (a subset of what it accepts). */
export type SimDataCommand =
  | { type: 'SET_PRESET'; preset: PresetKey }
  | { type: 'SET_PAUSED'; paused: boolean }
  | { type: 'TOGGLE_PLAY' }
  | { type: 'SET_SPEED'; speed: number }
  | { type: 'TRIGGER_ARTIFACT'; artifact: ArtifactKind };

// ---------------------------------------------------------------------------
// Toolkit vocabulary: signals, derived signals, events, status
// ---------------------------------------------------------------------------

/** Continuous values in SimData's stream. Ranges live in schema/bio-schema.json. */
export const SIGNALS = [
  'breath',
  'bpm',
  'rmssd',
  'coherence',
  'delta',
  'theta',
  'alpha',
  'smr',
  'beta',
  'gamma',
  'eda.tonic',
  'eda.phasic',
  'calm',
  'focus',
] as const;
export type SignalName = (typeof SIGNALS)[number];

/** Values the core computes from the stream. */
export const DERIVED = ['heart.phase', 'breath.phase', 'breath.rate'] as const;
export type DerivedName = (typeof DERIVED)[number];

/** Anything a mapping can read: a signal or a derived signal. */
export type ReadableName = SignalName | DerivedName;

/** Moments derived from signals (CONTEXT.md: Event). */
export const EVENTS = [
  'heartbeat',
  'breath.in',
  'breath.out',
  'eda.burst',
  'state.change',
  'stage.change',
  'artifact.on',
  'artifact.off',
] as const;
export type EventName = (typeof EVENTS)[number];

/**
 * Numeric id for a SimData state name, for MIDI program changes and devices.
 * 0 baseline, 1 meditation/flow, 2 stress, 3 drowsiness, 4 coherence, 5 active focus, 15 anything else.
 */
export type StateId = 0 | 1 | 2 | 3 | 4 | 5 | 15;

/** Why a signal is lost (CONTEXT.md: Signal lost). */
export type LostReason = 'paused' | 'detached' | 'disconnected';

export type ConnectionStatus = 'connecting' | 'live' | 'disconnected';

export interface BioStatus {
  connection: ConnectionStatus;
  /** 'demo' when the stream comes from the built-in fake SimData. */
  source: 'simdata' | 'demo';
  /** The WebSocket URL in use, or 'demo:<preset>'. */
  url: string;
  /** SimData is paused (it keeps sending the same frame). */
  paused: boolean;
  /** A sensor is detached: EEG and EDA read exactly 0 until it is cleared. */
  detached: boolean;
  /** Every signal that is lost right now, with the reason. Empty when all is live. */
  lost: Partial<Record<SignalName, LostReason>>;
}

/** The latest frame, as the core sees it. */
export interface BioFrame {
  /** When the frame arrived, in seconds on the bio clock (see Bio.clock). */
  time: number;
  raw: SimDataFrame;
  /** Values in each signal's own unit (BPM, ms, µS, 0–1), unsmoothed. */
  values: Record<SignalName, number>;
  /** Values normalised to 0–1 with the ranges in bio-schema.json, clamped, unsmoothed. */
  n: Record<SignalName, number>;
  breathPhase: 'inhale' | 'exhale';
  state: string;
  stateId: StateId;
  stage: string;
  artifact: boolean;
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export interface BioEventBase {
  /**
   * When the moment happens, in seconds on the bio clock. It can be slightly in
   * the future (up to the lookahead, 0.05 s by default): schedule sounds at
   * exactly this time instead of "now".
   */
  time: number;
}

export interface HeartbeatEvent extends BioEventBase {
  bpm: number;
  /** Beats since connect. */
  count: number;
  /** 0–1, from coherence. Use it for velocity or brightness. */
  strength: number;
}

export interface BreathEvent extends BioEventBase {
  /** Breaths per minute, estimated from the last turns. NaN until known. */
  rate: number;
}

export interface EdaBurstEvent extends BioEventBase {
  /** Phasic EDA (µS) at onset. The peak comes about 1.2 s later. */
  level: number;
}

export interface StateChangeEvent extends BioEventBase {
  from: string;
  to: string;
  fromId: StateId;
  toId: StateId;
}

export interface StageChangeEvent extends BioEventBase {
  from: string;
  to: string;
}

export type ArtifactEvent = BioEventBase;

export interface BioEventMap {
  heartbeat: HeartbeatEvent;
  'breath.in': BreathEvent;
  'breath.out': BreathEvent;
  'eda.burst': EdaBurstEvent;
  'state.change': StateChangeEvent;
  'stage.change': StageChangeEvent;
  'artifact.on': ArtifactEvent;
  'artifact.off': ArtifactEvent;
}

export type Unsubscribe = () => void;

// ---------------------------------------------------------------------------
// Crossings: an Event when a signal passes a level you choose (Bio.onCross)
// ---------------------------------------------------------------------------

/** Which crossings to listen to: rising past the level, falling past it, or both. */
export type CrossDirection = 'up' | 'down' | 'both';

export interface CrossOptions {
  /** The level, 0–1 on the signal's own range (the same scale as Bio.n()). */
  level: number;
  /** 'up' (default): the signal rises past the level. 'down': it falls past it. 'both': either way. */
  direction?: CrossDirection;
  /**
   * How far past the level, 0–1, the signal has to go to count as crossing.
   * Default 0.02 (CROSS_MARGIN). It must come back as far on the other side
   * before it can cross again, so a signal that wobbles around the level
   * fires once, not again and again.
   */
  margin?: number;
}

/** A signal crossed a level (CONTEXT.md: Crossing). */
export interface CrossEvent extends BioEventBase {
  signal: ReadableName;
  level: number;
  /** Which way it went. */
  direction: 'up' | 'down';
  /** The signal's 0–1 value when it crossed. */
  value: number;
}

// ---------------------------------------------------------------------------
// Core: connect() returns a Bio (ticket T01)
// ---------------------------------------------------------------------------

export interface ConnectOptions {
  /**
   * SimData WebSocket URL. When omitted, the core picks, in this order:
   * 1. the page's `?simdata=` query parameter;
   * 2. `ws://<page host>/simdata` when the page is plain http from a non-local
   *    host (a phone on a page served by `npx blueprint-sound serve`);
   * 3. `ws://127.0.0.1:8081` (SimData on this computer).
   * `demo:` or `demo:<preset>` uses the built-in fake SimData instead.
   */
  url?: string;
  /** Use the built-in fake SimData from the start. `true` means 'baseline'. */
  demo?: boolean | PresetKey;
  /**
   * Switch to the fake SimData if no frame arrives within this many seconds.
   * Default: false (stay on 'connecting' and keep retrying).
   */
  fallbackToDemo?: number | false;
  /** Default smoothing time constant in seconds for value() and n(). Default 0.15. */
  smoothing?: number;
  /** How early events may fire before their `time`, in seconds. Default 0.05. */
  lookahead?: number;
  /** Seconds of identical or missing frames before signals count as lost. Default 1. */
  staleAfter?: number;
}

export interface Bio {
  readonly status: BioStatus;
  /** The latest frame, or null before the first one. */
  readonly frame: BioFrame | null;
  /**
   * Smoothed value in the signal's own unit (bpm in BPM, eda.tonic in µS...).
   * While a signal is lost it holds its last good value: it never drops to 0.
   */
  value(name: ReadableName): number;
  /** Smoothed value normalised to 0–1. Same hold rule as value(). */
  n(name: ReadableName): number;
  /** Why this signal is lost, or null when it is live. */
  lost(name: SignalName): LostReason | null;
  on<E extends EventName>(event: E, callback: (event: BioEventMap[E]) => void): Unsubscribe;
  /**
   * Call back each time a signal crosses a level, 0–1 (CONTEXT.md: Crossing).
   * Nothing fires for where the signal starts, nor while it is lost.
   *
   * ```js
   * bio.onCross('calm', 0.7, (e) => bell(e.time));                       // calm rises past 0.7
   * bio.onCross('bpm', { level: 0.5, direction: 'both' }, (e) => console.log(e.direction));
   * ```
   */
  onCross(signal: ReadableName, level: number | CrossOptions, callback: (event: CrossEvent) => void): Unsubscribe;
  onFrame(callback: (frame: BioFrame) => void): Unsubscribe;
  onStatus(callback: (status: BioStatus) => void): Unsubscribe;
  /** Seconds. performance.now() / 1000 by default; startAudio() switches it to the AudioContext clock. */
  clock(): number;
  useClock(clock: () => number): void;
  /** Control SimData (or the fake). It changes the simulator for every connected client. */
  send(command: SimDataCommand): void;
  close(): void;
}

// ---------------------------------------------------------------------------
// Audio: startAudio() (ticket T02)
// ---------------------------------------------------------------------------

export interface StartAudioOptions {
  /** Switch this Bio's clock to the audio clock so event times are audio times. */
  bio?: Bio;
  /** Keep the screen awake while audio runs (phones). Default true. */
  keepAwake?: boolean;
  /** Master volume 0–1. Default 0.8. */
  volume?: number;
}

export interface AudioKit {
  ctx: AudioContext;
  /** Connect instruments here. It feeds the master volume and a limiter. */
  input: AudioNode;
  setVolume(volume: number): void;
  readonly running: boolean;
  onStateChange(callback: (running: boolean) => void): Unsubscribe;
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Instruments (tickets T03 and T04)
// ---------------------------------------------------------------------------

export type InstrumentId = 'heart-breath' | 'band-choir' | 'mood-pad' | 'drone-pack' | 'layers';

export interface InstrumentInput {
  name: string;
  label: string;
  /** 0–1. Used until a mapping drives the input. */
  default: number;
  description?: string;
}

export interface InstrumentTrigger {
  name: string;
  label: string;
  description?: string;
}

export interface Instrument {
  readonly id: InstrumentId;
  readonly label: string;
  /** Continuous inputs, each 0–1. */
  readonly inputs: readonly InstrumentInput[];
  /** Event inputs. */
  readonly triggers: readonly InstrumentTrigger[];
  /** Connect this to AudioKit.input (or anywhere). */
  readonly output: AudioNode;
  /** Set a continuous input, 0–1. The instrument smooths it; never zipper. */
  set(input: string, value: number, time?: number): void;
  /** Fire an event input at an audio time. Strength 0–1, default 1. */
  trigger(name: string, time: number, strength?: number): void;
  /**
   * Signal lost: fade out whatever this input drives over about 2 seconds, or
   * fade it back in when `lost` is false. Never jump to silence or to a zero pitch.
   */
  setLost(input: string, lost: boolean, time?: number): void;
  dispose(): void;
  /**
   * Optional, for instruments the Scene itself describes (Layers reads its
   * `layers`, `key` and `scale`). The runner calls it before each Scene runs,
   * so `inputs` and `triggers` may change. Resolves when new sounds are loaded.
   */
  applyScene?(scene: Scene): Promise<void> | void;
}

export interface InstrumentOptions {
  /** Drone Pack only: the pack to load. Default: the starter pack. */
  pack?: LoadedPackRef;
  /** Layers only: where the layers' sounds come from (a SoundLibrary). Without it, only built-in tones play. */
  sounds?: LayerSounds;
}

export interface InstrumentDefinition {
  id: InstrumentId;
  label: string;
  /** One sentence for students. */
  description: string;
  create(ctx: BaseAudioContext, options?: InstrumentOptions): Promise<Instrument>;
  /** The scene the player loads first. */
  defaultScene: Scene;
}

// ---------------------------------------------------------------------------
// Mappings and scenes (ticket T05)
// ---------------------------------------------------------------------------

export type Curve = 'linear' | 'exp' | 'log' | 'smooth';

/** What a mapping does outside its part of the signal (Mapping.outside). */
export type Outside = 'hold' | 'off';

/** One signal to one instrument input (CONTEXT.md: Mapping). */
export interface Mapping {
  /** Shown to students instead of "calm → mood". Optional. */
  name?: string;
  from: ReadableName;
  /** An instrument input name. */
  to: string;
  /** Part of the signal's normalised 0–1 range to use. Default [0, 1]. */
  inRange?: [number, number];
  /**
   * What the mapping sends while the signal is outside `inRange`. 'hold'
   * (default): the value of the nearest end. 'off': just past either end the
   * value fades to `outRange[0]` (over OUTSIDE_FADE of the signal), so a
   * layer is silent outside its part.
   */
  outside?: Outside;
  /** Output range on the input. Default [0, 1]. */
  outRange?: [number, number];
  /** Default 'linear'. */
  curve?: Curve;
  invert?: boolean;
  /**
   * Contrast, 0–1. Default 0 (off). Makes the signal's recent changes bigger,
   * so small moves become audible: the signal is compared with its own
   * running average (over about CONTRAST_AVERAGE seconds) and the difference
   * is multiplied by 10^contrast (×1 at 0, about ×3 at 0.5, ×10 at 1). It
   * acts on the signal first, before inRange and the rest.
   */
  contrast?: number;
  /** Extra smoothing in seconds, on top of the core's. Default 0. */
  smoothing?: number;
  /** Default true. */
  enabled?: boolean;
}

/**
 * One event to one instrument trigger. The event can be a signal crossing a
 * level: give a signal in `from` and the `level` (CONTEXT.md: Crossing), like
 * { "from": "calm", "level": 0.7, "direction": "up", "to": "bell" }.
 */
export interface EventMapping {
  /** Shown to students instead of "heartbeat → beat". Optional. */
  name?: string;
  /** An event, or a signal: then the trigger fires each time the signal crosses `level`. */
  from: EventName | ReadableName;
  /** Signals only, and needed for them: the level to cross, 0–1. */
  level?: number;
  /** Signals only: 'up' (default), 'down' or 'both'. */
  direction?: CrossDirection;
  /** Signals only: how far past the level the signal must go. Default 0.02 (CROSS_MARGIN). */
  margin?: number;
  /** An instrument trigger name. */
  to: string;
  /** Default true. */
  enabled?: boolean;
}

/** A saved set of mappings for one instrument (CONTEXT.md: Scene). Stored as a .json file. */
export interface Scene {
  format: 'blueprint-sound/scene';
  version: 1;
  name: string;
  instrument: InstrumentId;
  mappings: Mapping[];
  events: EventMapping[];
  /** 0–1. Default 0.8. */
  volume?: number;
  /** Drone Pack only: the pack id. */
  pack?: string;
  /** Layers only: the sound layers. Each mapping's `to` is a layer's id. */
  layers?: Layer[];
  /** Layers only: the key melodies use, e.g. "D". Default "D". */
  key?: string;
  /** Layers only: the scale melodies use. Default 'pentatonic'. */
  scale?: ScaleName;
}

export interface SceneRunner {
  readonly scene: Scene;
  /** Swap mappings live, without restarting the instrument. */
  update(scene: Scene): void;
  stop(): void;
}

// ---------------------------------------------------------------------------
// Layers: your own sounds, one layer per mapping (src/layers/)
// ---------------------------------------------------------------------------

/** The built-in tones: our own synthesised sounds, no files needed. */
export type ToneName = 'soft' | 'pad' | 'air' | 'pluck' | 'bell' | 'thump';

/** Scales for melodies. */
export type ScaleName = 'pentatonic' | 'minor-pentatonic' | 'major' | 'minor' | 'fifths' | 'chromatic';

/** Where a layer's sound comes from. Paths are those of the files added to the SoundLibrary (or of a Scene's sounds/ folder). */
export type LayerSound =
  /**
   * A built-in tone, or a tone made in the player's Create a tone: its
   * `recipe`, with `tone` the closest built-in tone (what older players play).
   * Make one with madeToneSound(). In a Scene file `{ "recipe": … }` alone is
   * enough: parseLayersScene() fills in `tone`.
   */
  | { tone: ToneName; recipe?: ToneRecipe }
  /** A sound file (WAV, MP3…), an SFZ instrument (.sfz), or a SoundFont (.sf2/.sf3) with the name of one of its presets. */
  | { file: string; preset?: string };

/** Which note each trigger of a `once` layer plays. */
export type Melody = 'same' | 'up' | 'down' | 'random';

/** One layer of a Layers Scene. */
export interface Layer {
  /** The name of its input (hold) or trigger (once). Short, lower case, no spaces. */
  id: string;
  /** Shown to students: "Rain", "Piano". */
  name: string;
  sound: LayerSound;
  /** `hold`: plays all the time, its input sets the volume. `once`: plays on its trigger. */
  play: 'hold' | 'once';
  /** The note it plays (MIDI, 62 is D4). Default: the sound as recorded (sound files), else 62. */
  note?: number;
  /** Once layers: which note each trigger plays. Default 'same'. */
  melody?: Melody;
  /** Once layers: seconds before the note is let go. Default: the whole sound (4 s for sounds that loop). */
  length?: number;
  /** Trim in dB. Default 0. */
  gainDb?: number;
}

/** Finds the audio a layer's sound plays. A SoundLibrary is one. */
export interface LayerSounds {
  resolve(ctx: BaseAudioContext, sound: LayerSound): Promise<SampleSet>;
}

// ---------------------------------------------------------------------------
// Packs (tickets T04 and T09)
// ---------------------------------------------------------------------------

export interface PackLayer {
  /** Used as the Drone Pack input name, e.g. 'sub', 'body', 'air', 'tension'. */
  id: string;
  label: string;
  /** Path relative to pack.json. */
  file: string;
  /** Seconds. Default: the whole file. */
  loopStart?: number;
  loopEnd?: number;
  /** Trim in dB. Default 0. */
  gainDb?: number;
}

/** pack.json (CONTEXT.md: Pack). */
export interface PackManifest {
  format: 'blueprint-sound/pack';
  version: 1;
  id: string;
  name: string;
  /** Musical key, e.g. 'D'. */
  key: string;
  /** Hz for A4. Default 440. */
  tuning: number;
  sampleRate: number;
  /** SPDX id or short text. Only shareable licences (CC0, CC-BY, own work) go in the repository. */
  license: string;
  layers: PackLayer[];
  /** Event name → one-shot files (relative paths), played on that event. */
  oneshots?: Partial<Record<EventName, string[]>>;
  /** Mappings to layer ids that the Drone Pack scene starts from. */
  defaultMappings: Mapping[];
}

/** A pack manifest plus where its files live. */
export interface LoadedPackRef {
  manifest: PackManifest;
  /** URL of the folder that holds pack.json, ending with '/'. */
  baseUrl: string;
}
