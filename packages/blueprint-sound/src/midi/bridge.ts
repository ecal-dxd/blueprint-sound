// The MIDI bridge: sends a Bio's signals and events to one MIDI output.
// See docs/tickets/T07-bridge-midi.md, bio-schema.json → midi and docs/gm-profile.md.
import type { Bio, BioEventMap, BioStatus, EventName, SignalName, Unsubscribe } from '../contracts.js';
import { SIGNALS } from '../contracts.js';
import { normalise, schema } from '../schema/index.js';
import {
  CC_ALL_NOTES_OFF,
  CC_BRIGHTNESS,
  CC_EXPRESSION,
  CC_MODULATION,
  CC_RESET_CONTROLLERS,
  CC_REVERB,
  PITCH_BEND_CENTRE,
  controlChange,
  noteOff,
  noteOn,
  pitchBend,
  programChange,
  to7bit,
} from './messages.js';
import {
  GM_CRASH,
  GM_DETUNE_CENTS,
  GM_DRUM_CHANNEL,
  GM_KICK,
  GM_PAD_VELOCITY,
  GM_RANGES,
  GM_STATES,
  type GmStateId,
  gmChord,
  gmPadChannels,
  scaleTo,
} from './gm.js';
import type { MidiBridge, MidiBridgeOptions, MidiProfile, MidiSink } from './types.js';

type Name = SignalName | EventName;

/** Note length for events, in ms. */
export const NOTE_LENGTH_MS = 100;
/** Shortest gap between two messages of one controller: one SimData frame (1/30 s), less 4 ms for network jitter. */
export const MIN_INTERVAL = 1 / 30 - 0.004;
/** Signal lost: the GM pad fades out over this many seconds before its notes are released. */
export const LOST_FADE_SECONDS = 2;
const FADE_STEPS = 20;
/** Learn mode repeats the soloed message after this many seconds without one, so MIDI learn can catch it. */
export const LEARN_REPEAT_SIGNAL = 1;
export const LEARN_REPEAT_EVENT = 1.5;

const SIGNAL_SET: ReadonlySet<string> = new Set(SIGNALS);
const MAP = schema.midi as {
  cc: Record<string, number>;
  notes: Record<string, number>;
  programChange: { states: number[] };
};

/** Which signal an event comes from, to know when the event is lost. */
const EVENT_SOURCE: Partial<Record<EventName, SignalName>> = {
  heartbeat: 'bpm',
  'breath.in': 'breath',
  'breath.out': 'breath',
  'eda.burst': 'eda.phasic',
};

/** In the GM profile the held pad carries these: soloing one of them keeps the pad sounding. */
const GM_PAD_NAMES: ReadonlySet<Name> = new Set<Name>(['breath', 'calm', 'beta', 'coherence', 'breath.out', 'state.change']);

const MAP_EVENTS: readonly EventName[] = ['heartbeat', 'breath.in', 'breath.out', 'eda.burst', 'artifact.on', 'state.change'];
const GM_SIGNALS: readonly SignalName[] = ['breath', 'calm', 'beta', 'coherence'];
const GM_EVENTS: readonly EventName[] = ['heartbeat', 'breath.out', 'state.change', 'eda.burst'];

/** The signals and events a profile sends, in display order. */
export function profileNames(profile: MidiProfile): { signals: readonly SignalName[]; events: readonly EventName[] } {
  return profile === 'gm'
    ? { signals: GM_SIGNALS, events: GM_EVENTS }
    : { signals: SIGNALS.filter((s) => MAP.cc[s] !== undefined), events: MAP_EVENTS };
}

/** A continuous output: one controller (or pitch bend) driven by one signal. */
interface ContinuousOutput {
  name: SignalName;
  key: string;
  value(): number;
  message(value: number): number[][];
}

export function checkChannel(channel: number): number {
  if (!Number.isInteger(channel) || channel < 1 || channel > 16) {
    throw new RangeError(`blueprint-sound: MIDI channel must be a whole number from 1 to 16 (got ${channel})`);
  }
  return channel;
}

export class MidiBridgeImpl implements MidiBridge {
  private profile: MidiProfile;
  private readonly channel: number;
  private readonly only: ReadonlySet<Name> | null;
  private soloName: Name | null = null;
  private stopped = false;
  private readonly subscriptions: Unsubscribe[];
  private outputs: ContinuousOutput[] = [];
  private allLost: boolean;
  private warned = false;

  /** Last value and send time of each controller (key = 'cc:<ch>:<num>' or 'pb:<ch>'). */
  private readonly lastValue = new Map<string, number>();
  private readonly lastSentAt = new Map<string, number>();
  /** Last time anything was sent for a name (learn repeat). */
  private readonly lastNameAt = new Map<Name, number>();

  // GM profile state
  private gmState: GmStateId = 0;
  private gmStep = 0;
  private gmProgramSent = false;
  /** Notes held by the pad, or null when the pad is silent. */
  private pad: number[] | null = null;
  private fadeTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly bio: Bio,
    private readonly output: MidiSink,
    private readonly options: MidiBridgeOptions,
  ) {
    this.profile = options.profile ?? 'map';
    this.channel = checkChannel(options.channel ?? MAP_CHANNEL);
    this.only = options.only ? new Set(options.only) : null;
    this.allLost = isAllLost(bio.status);
    this.buildOutputs();
    this.subscriptions = [
      bio.onFrame(() => this.update()),
      bio.onStatus((status) => this.onStatus(status)),
      bio.on('heartbeat', (e) => this.onHeartbeat(e)),
      bio.on('breath.in', (e) => this.onBreath('breath.in', e.time)),
      bio.on('breath.out', (e) => this.onBreath('breath.out', e.time)),
      bio.on('eda.burst', (e) => this.onEdaBurst(e)),
      bio.on('artifact.on', (e) => this.onArtifact(e.time)),
      bio.on('state.change', (e) => this.onStateChange(e)),
    ];
    if (bio.frame) this.update();
  }

  // ------------------------------------------------------------- public API

  setProfile(profile: MidiProfile): void {
    if (this.stopped || profile === this.profile) return;
    this.silence();
    this.profile = profile;
    this.soloName = null;
    this.lastValue.clear();
    this.lastSentAt.clear();
    this.lastNameAt.clear();
    this.gmProgramSent = false;
    this.gmStep = 0;
    this.buildOutputs();
    if (this.bio.frame) this.update();
  }

  solo(name: SignalName | EventName | null): void {
    if (this.stopped || name === this.soloName) return;
    this.soloName = name;
    // Learn mode: send the soloed message on the next frame, without waiting for a change.
    if (name) this.lastNameAt.delete(name);
    this.reconcilePad();
  }

  stop(): void {
    if (this.stopped) return;
    this.silence();
    this.stopped = true;
    for (const unsubscribe of this.subscriptions) unsubscribe();
  }

  // ------------------------------------------------------------- gates

  private passesOnly(name: Name): boolean {
    return this.only === null || this.only.has(name);
  }

  private allowed(name: Name): boolean {
    return !this.stopped && this.passesOnly(name) && (this.soloName === null || this.soloName === name);
  }

  private isLost(name: Name): boolean {
    if (this.allLost) return true;
    if (SIGNAL_SET.has(name)) return this.bio.lost(name as SignalName) !== null;
    const source = EVENT_SOURCE[name as EventName];
    return source ? this.bio.lost(source) !== null : false;
  }

  // ------------------------------------------------------------- sending

  private send(name: Name | null, data: number[], timestamp?: number): void {
    try {
      if (timestamp === undefined) this.output.send(data);
      else this.output.send(data, timestamp);
    } catch (error) {
      // A device unplugged mid-stream throws. Keep going: the page picks another output.
      if (!this.warned) console.warn('blueprint-sound: a MIDI message could not be sent', error);
      this.warned = true;
      return;
    }
    if (name) {
      this.lastNameAt.set(name, this.bio.clock());
      this.options.onSend?.(name, data);
    }
  }

  /** Web MIDI time (performance.now() ms) for a bio-clock time, or undefined for "now". */
  private midiTime(time: number): number | undefined {
    const ahead = time - this.bio.clock();
    if (!(ahead > 0.001) || ahead > 1) return undefined;
    return performance.now() + ahead * 1000;
  }

  private playNote(name: Name, channel: number, note: number, velocity: number, time: number): void {
    const at = this.midiTime(time);
    this.send(name, noteOn(channel, note, velocity), at);
    this.send(null, noteOff(channel, note), (at ?? performance.now()) + NOTE_LENGTH_MS);
  }

  private sendContinuous(output: ContinuousOutput, value: number): void {
    for (const data of output.message(value)) this.send(output.name, data);
    this.lastValue.set(output.key, value);
    this.lastSentAt.set(output.key, this.bio.clock());
  }

  // ------------------------------------------------------------- frames

  private buildOutputs(): void {
    const bio = this.bio;
    if (this.profile === 'map') {
      const ch = this.channel;
      this.outputs = SIGNALS.filter((s) => MAP.cc[s] !== undefined).map((name) => {
        const cc = MAP.cc[name]!;
        return { name, key: `cc:${ch}:${cc}`, value: () => to7bit(bio.n(name)), message: (v) => [controlChange(ch, cc, v)] };
      });
      return;
    }
    const pads = gmPadChannels(this.channel);
    const [, copy] = pads;
    const ccOutput = (name: SignalName, cc: number, range: readonly [number, number]): ContinuousOutput => ({
      name,
      key: `cc:${cc}`,
      value: () => Math.round(scaleTo(bio.n(name), range)),
      message: (v) => pads.map((ch) => controlChange(ch, cc, v)),
    });
    this.outputs = [
      ccOutput('breath', CC_EXPRESSION, GM_RANGES.expression),
      ccOutput('calm', CC_REVERB, GM_RANGES.reverb),
      ccOutput('beta', CC_BRIGHTNESS, GM_RANGES.brightness),
      ccOutput('beta', CC_MODULATION, GM_RANGES.modulation),
      {
        name: 'coherence',
        key: 'pb',
        // Pure at coherence 1, up to GM_DETUNE_CENTS sharp at 0 (bend range ±200 cents).
        value: () => Math.round(PITCH_BEND_CENTRE + (1 - scaleTo(bio.n('coherence'), [0, 1])) * (GM_DETUNE_CENTS / 200) * 8191),
        message: (v) => [pitchBend(copy, v)],
      },
    ];
  }

  /** Runs on every frame: controllers, learn repeat, GM setup. */
  private update(): void {
    if (this.stopped) return;
    const now = this.bio.clock();
    if (this.profile === 'gm') this.gmSetup();
    for (const output of this.outputs) {
      if (!this.allowed(output.name) || this.isLost(output.name)) continue;
      const value = output.value();
      if (value === this.lastValue.get(output.key)) continue;
      const last = this.lastSentAt.get(output.key);
      if (last !== undefined && now - last < MIN_INTERVAL) continue;
      this.sendContinuous(output, value);
    }
    if (this.profile === 'map') this.learnRepeat(now);
    this.reconcilePad();
  }

  /** Learn mode (map profile): repeat the soloed message so a DAW's MIDI learn can catch it. */
  private learnRepeat(now: number): void {
    const name = this.soloName;
    if (!name || !this.passesOnly(name) || this.isLost(name)) return;
    const isSignal = SIGNAL_SET.has(name);
    const last = this.lastNameAt.get(name);
    if (last !== undefined && now - last < (isSignal ? LEARN_REPEAT_SIGNAL : LEARN_REPEAT_EVENT)) return;
    if (isSignal) {
      const output = this.outputs.find((o) => o.name === name);
      if (output) this.sendContinuous(output, output.value());
    } else if (name === 'state.change') {
      const id = this.bio.frame?.stateId ?? 0;
      this.send(name, programChange(this.channel, id <= 3 ? id : 0));
    } else {
      const note = MAP.notes[name];
      if (note !== undefined) this.playNote(name, this.channel, note, 100, now);
    }
  }

  // ------------------------------------------------------------- status

  private onStatus(status: BioStatus): void {
    if (this.stopped) return;
    const wasAllLost = this.allLost;
    this.allLost = isAllLost(status);
    if (wasAllLost && !this.allLost) {
      // Back from Signal lost: send every controller again on the next frame.
      this.lastValue.clear();
      this.lastSentAt.clear();
    }
    this.reconcilePad();
  }

  // ------------------------------------------------------------- events

  private onHeartbeat(e: BioEventMap['heartbeat']): void {
    if (!this.allowed('heartbeat')) return;
    if (this.profile === 'gm') {
      this.playNote('heartbeat', GM_DRUM_CHANNEL, GM_KICK, scaleTo(e.strength, GM_RANGES.heartbeat), e.time);
    } else {
      this.playNote('heartbeat', this.channel, MAP.notes.heartbeat!, scaleTo(e.strength, [40, 127]), e.time);
    }
  }

  private onBreath(name: 'breath.in' | 'breath.out', time: number): void {
    if (!this.allowed(name)) return;
    if (this.profile === 'map') {
      this.playNote(name, this.channel, MAP.notes[name]!, 100, time);
    } else if (name === 'breath.out' && this.pad && !this.fadeTimer) {
      this.gmStep += 1;
      this.playChord('breath.out', time);
    }
  }

  private onEdaBurst(e: BioEventMap['eda.burst']): void {
    if (!this.allowed('eda.burst')) return;
    const level = normalise('eda.phasic', e.level);
    if (this.profile === 'gm') {
      this.playNote('eda.burst', GM_DRUM_CHANNEL, GM_CRASH, scaleTo(level, GM_RANGES.crash), e.time);
    } else {
      this.playNote('eda.burst', this.channel, MAP.notes['eda.burst']!, scaleTo(level, [40, 127]), e.time);
    }
  }

  private onArtifact(time: number): void {
    if (this.profile !== 'map' || !this.allowed('artifact.on')) return;
    this.playNote('artifact.on', this.channel, MAP.notes['artifact.on']!, 100, time);
  }

  private onStateChange(e: BioEventMap['state.change']): void {
    if (this.profile === 'map') {
      if (this.allowed('state.change') && MAP.programChange.states.includes(e.toId)) {
        this.send('state.change', programChange(this.channel, e.toId), this.midiTime(e.time));
      }
      return;
    }
    if (e.toId > 3 || e.toId === this.gmState) return; // other states keep the current sound
    this.gmState = e.toId as GmStateId;
    this.gmStep = 0;
    if (this.stopped || !this.passesOnly('state.change')) return;
    // A program change makes no sound by itself, so it ignores solo: the keyboard always has the right sound.
    this.sendPrograms(this.midiTime(e.time));
    // The pad moves to the new state's scale right away.
    if (this.pad && !this.fadeTimer && this.allowed('state.change')) this.playChord('state.change', e.time);
  }

  // ------------------------------------------------------------- GM pad

  private sendPrograms(at?: number): void {
    const program = GM_STATES[this.gmState].program;
    for (const ch of gmPadChannels(this.channel)) this.send('state.change', programChange(ch, program), at);
  }

  /** Once, on the first frame of the GM profile: pick the state's sound. */
  private gmSetup(): void {
    if (this.gmProgramSent || !this.bio.frame) return;
    this.gmProgramSent = true;
    const id = this.bio.frame.stateId;
    if (id <= 3) this.gmState = id as GmStateId;
    if (this.passesOnly('state.change')) this.sendPrograms();
  }

  private padWanted(): boolean {
    return (
      !this.stopped &&
      this.profile === 'gm' &&
      !this.allLost &&
      this.bio.frame !== null &&
      this.passesOnly('breath.out') &&
      (this.soloName === null || GM_PAD_NAMES.has(this.soloName))
    );
  }

  /** Start, keep, fade or release the held pad so it matches the current situation. */
  private reconcilePad(): void {
    if (this.profile !== 'gm' || this.stopped) return;
    if (this.padWanted()) {
      if (this.fadeTimer) this.cancelFade();
      if (!this.pad) this.playChord('breath.out', this.bio.clock());
    } else if (this.pad) {
      if (this.allLost) {
        if (!this.fadeTimer) this.startFade();
      } else {
        this.cancelFade();
        this.releasePad();
      }
    }
  }

  private playChord(name: Name, time: number): void {
    const at = this.midiTime(time);
    const chord = gmChord(this.gmState, this.gmStep, this.pad ?? []);
    const channels = gmPadChannels(this.channel);
    const old = this.pad ?? [];
    for (const ch of channels) {
      for (const note of old) if (!chord.includes(note)) this.send(null, noteOff(ch, note), at);
    }
    for (const ch of channels) {
      for (const note of chord) if (!old.includes(note)) this.send(name, noteOn(ch, note, GM_PAD_VELOCITY), at);
    }
    this.pad = chord;
  }

  private releasePad(): void {
    if (!this.pad) return;
    for (const ch of gmPadChannels(this.channel)) for (const note of this.pad) this.send(null, noteOff(ch, note));
    this.pad = null;
  }

  /** Signal lost: bring CC 11 down over about 2 seconds, then release the pad. Never a jump to silence. */
  private startFade(): void {
    const key = `cc:${CC_EXPRESSION}`;
    const from = this.lastValue.get(key) ?? 100;
    const pads = gmPadChannels(this.channel);
    let step = 0;
    this.fadeTimer = setInterval(() => {
      step += 1;
      const value = Math.round(from * (1 - step / FADE_STEPS));
      for (const ch of pads) this.send(null, controlChange(ch, CC_EXPRESSION, value));
      this.lastValue.set(key, value);
      if (step >= FADE_STEPS) {
        this.cancelFade();
        this.releasePad();
      }
    }, (LOST_FADE_SECONDS * 1000) / FADE_STEPS);
  }

  private cancelFade(): void {
    if (this.fadeTimer) clearInterval(this.fadeTimer);
    this.fadeTimer = null;
  }

  // ------------------------------------------------------------- stop

  /** Release held notes, then all notes off and reset controllers on this profile's channels. */
  private silence(): void {
    this.cancelFade();
    this.releasePad();
    const channels = this.profile === 'gm' ? [...gmPadChannels(this.channel), GM_DRUM_CHANNEL] : [this.channel];
    for (const ch of channels) {
      this.send(null, controlChange(ch, CC_ALL_NOTES_OFF, 0));
      this.send(null, controlChange(ch, CC_RESET_CONTROLLERS, 0));
    }
  }
}

const MAP_CHANNEL: number = (schema.midi as { channel: number }).channel;

function isAllLost(status: BioStatus): boolean {
  return SIGNALS.every((name) => status.lost[name] !== undefined);
}
