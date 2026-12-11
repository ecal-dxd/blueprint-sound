import type { EventName, SignalName } from '../contracts.js';

/** 'map': the toolkit MIDI map (CCs and notes, for software). 'gm': General MIDI profile for keyboards with built-in sounds. */
export type MidiProfile = 'map' | 'gm';

/** The minimum of a Web MIDI output the bridge needs (MIDIOutput satisfies it). */
export interface MidiSink {
  send(data: number[] | Uint8Array, timestamp?: number): void;
}

export interface MidiBridgeOptions {
  /** 'map': the toolkit MIDI map (CCs and notes, for software). 'gm': General MIDI profile for keyboards with built-in sounds. */
  profile?: MidiProfile;
  /**
   * 1–16. Default 1. The map profile sends everything on this channel. The GM
   * profile plays its pad on this channel and a detuned copy on the next one;
   * drums are always on channel 10.
   */
  channel?: number;
  /** Signals and events to send. Default: all in the profile. */
  only?: (SignalName | EventName)[];
  /** Called after each message the bridge sends for a signal or event (for meters and activity lights). */
  onSend?: (name: SignalName | EventName, data: number[]) => void;
}

export interface MidiBridge {
  setProfile(profile: MidiProfile): void;
  /** Learn mode: send only this signal or event (so a DAW's MIDI learn picks the right one), or null for all. */
  solo(name: SignalName | EventName | null): void;
  /** Send all notes off and stop. */
  stop(): void;
}

/** One line of a profile: what a signal or event becomes in MIDI. */
export interface MidiRoute {
  name: SignalName | EventName;
  kind: 'signal' | 'event';
  /** Short, plain description of the MIDI message, e.g. "CC 22 · ch 1". */
  message: string;
}
