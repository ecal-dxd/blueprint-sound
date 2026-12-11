// Ticket T07: the MIDI bridge. Send SimData's body as MIDI from Chrome or Edge,
// to music software (the toolkit MIDI map) or to a keyboard with built-in
// sounds (the General MIDI profile, docs/gm-profile.md).
import type { Bio, EventName, SignalName, Unsubscribe } from '../contracts.js';
import { schema } from '../schema/index.js';
import { MidiBridgeImpl, checkChannel, profileNames } from './bridge.js';
import { gmPadChannels, GM_DRUM_CHANNEL } from './gm.js';
import { CC_ALL_NOTES_OFF, CC_ALL_SOUND_OFF, CC_RESET_CONTROLLERS, controlChange } from './messages.js';
import type { MidiBridge, MidiBridgeOptions, MidiProfile, MidiRoute, MidiSink } from './types.js';

export type { MidiBridge, MidiBridgeOptions, MidiProfile, MidiRoute, MidiSink };

/**
 * Send the stream as MIDI to one output.
 *
 * ```js
 * const access = await navigator.requestMIDIAccess();
 * const output = [...access.outputs.values()][0];
 * const bridge = createMidiBridge(connect(), output, { profile: 'map' });
 * bridge.solo('alpha'); // learn mode: only alpha (CC 22) goes out
 * bridge.solo(null);    // everything again
 * bridge.stop();        // all notes off
 * ```
 *
 * - 'map' profile: every signal as a CC (bio-schema.json → midi), events as
 *   short notes, state changes as program changes 0–3.
 * - 'gm' profile: a held pad, a kick on heartbeats, reverb, brightness and
 *   detune from the body, for keyboards with built-in sounds.
 * - Signal lost: a lost signal's CC stops (it never drops to 0). When every
 *   signal is lost, the GM pad fades out over 2 seconds and is released.
 */
export function createMidiBridge(bio: Bio, output: MidiSink, options: MidiBridgeOptions = {}): MidiBridge {
  return new MidiBridgeImpl(bio, output, options);
}

const MAP = schema.midi as { cc: Record<string, number>; notes: Record<string, number> };

const GM_MESSAGES: Record<string, (pad: string, copy: number) => string> = {
  breath: (pad) => `CC 11 expression · ch ${pad}`,
  calm: (pad) => `CC 91 reverb · ch ${pad}`,
  beta: (pad) => `CC 74 brightness and CC 1 modulation · ch ${pad}`,
  coherence: (_pad, copy) => `Pitch bend (detune) · ch ${copy}`,
  heartbeat: () => `Kick, note 36 · ch ${GM_DRUM_CHANNEL}`,
  'breath.out': (pad) => `New pad chord · ch ${pad}`,
  'state.change': (pad) => `Program change (sound) · ch ${pad}`,
  'eda.burst': () => `Crash, note 49 · ch ${GM_DRUM_CHANNEL}`,
};

/** What each signal and event of a profile becomes in MIDI, in display order. */
export function describeMidiProfile(profile: MidiProfile, channel = 1): MidiRoute[] {
  checkChannel(channel);
  const { signals, events } = profileNames(profile);
  const names: { name: SignalName | EventName; kind: 'signal' | 'event' }[] = [
    ...signals.map((name) => ({ name, kind: 'signal' as const })),
    ...events.map((name) => ({ name, kind: 'event' as const })),
  ];
  if (profile === 'gm') {
    const [pad, copy] = gmPadChannels(channel);
    return names.map((r) => ({ ...r, message: GM_MESSAGES[r.name]!(`${pad} and ${copy}`, copy) }));
  }
  return names.map((r) => {
    if (r.kind === 'signal') return { ...r, message: `CC ${MAP.cc[r.name]} · ch ${channel}` };
    if (r.name === 'state.change') return { ...r, message: `Program change 0–3 · ch ${channel}` };
    return { ...r, message: `Note ${MAP.notes[r.name]} · ch ${channel}` };
  });
}

/** Panic: all sound off, all notes off and reset controllers on all 16 channels. */
export function midiPanic(output: MidiSink): void {
  for (let ch = 1; ch <= 16; ch++) {
    output.send(controlChange(ch, CC_ALL_SOUND_OFF, 0));
    output.send(controlChange(ch, CC_ALL_NOTES_OFF, 0));
    output.send(controlChange(ch, CC_RESET_CONTROLLERS, 0));
  }
}

export type { Unsubscribe };
