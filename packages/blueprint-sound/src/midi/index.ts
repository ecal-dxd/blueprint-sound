// Ticket T07 (bridge page and MIDI) replaces this stub. Keep the exported names and signatures.
import type { Bio, SignalName, EventName, Unsubscribe } from '../contracts.js';

export type MidiProfile = 'map' | 'gm';

/** The minimum of a Web MIDI output the bridge needs (MIDIOutput satisfies it). */
export interface MidiSink {
  send(data: number[] | Uint8Array, timestamp?: number): void;
}

export interface MidiBridgeOptions {
  /** 'map': the toolkit MIDI map (CCs and notes, for software). 'gm': General MIDI profile for keyboards with built-in sounds. */
  profile?: MidiProfile;
  /** 1–16. Default 1. */
  channel?: number;
  /** Signals and events to send. Default: all in the profile. */
  only?: (SignalName | EventName)[];
}

export interface MidiBridge {
  setProfile(profile: MidiProfile): void;
  /** Learn mode: send only this signal or event (so a DAW's MIDI learn picks the right one), or null for all. */
  solo(name: SignalName | EventName | null): void;
  /** Send all notes off and stop. */
  stop(): void;
}

/** Send the stream as MIDI to one output. */
export function createMidiBridge(_bio: Bio, _output: MidiSink, _options: MidiBridgeOptions = {}): MidiBridge {
  throw new Error('blueprint-sound: createMidiBridge() is not built yet (ticket T07)');
}

export type { Unsubscribe };
