// Student-facing words for the bridge page. Short and plain; CONTEXT.md vocabulary.
import type { BioStatus, EventName, LostReason, SignalName } from 'blueprint-sound';

/** What each signal or event is, in a few words. */
export const ABOUT: Record<SignalName | EventName, string> = {
  breath: 'breathing, lungs empty to full',
  bpm: 'heart rate',
  rmssd: 'heart rate variability',
  coherence: 'heart coherence',
  delta: 'EEG band, deep sleep',
  theta: 'EEG band, drowsy, dreamy',
  alpha: 'EEG band, relaxed, eyes closed',
  smr: 'EEG band, calm and still',
  beta: 'EEG band, busy thinking',
  gamma: 'EEG band, very fast',
  'eda.tonic': 'skin conductance, slow level',
  'eda.phasic': 'skin conductance, quick responses',
  calm: 'calm index',
  focus: 'measures activation, not good concentration',
  heartbeat: 'each heartbeat',
  'breath.in': 'the inhale starts',
  'breath.out': 'the exhale starts',
  'eda.burst': 'a skin response starts',
  'state.change': 'SimData’s state changes',
  'stage.change': 'SimData’s stage changes',
  'artifact.on': 'a sensor artifact (blink, clench, detach)',
  'artifact.off': 'the artifact ends',
};

export function connectionText(status: BioStatus): string {
  if (status.source === 'demo') {
    const preset = status.url.startsWith('demo:') && status.url.length > 5 ? ` (${status.url.slice(5)})` : '';
    return `Demo: the built-in fake SimData${preset}.`;
  }
  switch (status.connection) {
    case 'live':
      return `Live: SimData at ${status.url}.`;
    case 'connecting':
      return `Connecting to SimData at ${status.url}…`;
    default:
      return `Can’t reach SimData at ${status.url}. Is SimData running? Trying again…`;
  }
}

const LOST_WORDS: Record<LostReason, string> = {
  paused: 'SimData is paused.',
  detached: 'A sensor is detached: EEG and EDA are lost.',
  disconnected: 'Can’t reach SimData.',
};

/** Signal lost in plain words, or '' when every signal is live. */
export function lostText(status: BioStatus): string {
  const reasons = new Set(Object.values(status.lost));
  if (reasons.size === 0) return '';
  const order: LostReason[] = ['disconnected', 'paused', 'detached'];
  const words = order.filter((r) => reasons.has(r)).map((r) => LOST_WORDS[r]);
  return `Signal lost. ${words.join(' ')} Lost signals stop sending MIDI; nothing jumps to zero.`;
}

export function learnText(name: SignalName | EventName, message: string, profile: 'map' | 'gm'): string {
  return profile === 'map'
    ? `Learn: only ${name} goes out (${message}), about once a second. In your software, turn on MIDI learn and click the control to map. Press Learn again to send everything.`
    : `Learn: you hear only ${name} (${message}). Press Learn again to hear everything.`;
}

export const PROFILE_HINT = {
  map: 'Software (map): every signal as a CC and every event as a note, for GarageBand, Logic, Ableton and other music software.',
  gm: 'Keyboard (GM): General MIDI sounds for a keyboard with built-in sounds, or a GM synth: a pad that breathes, a kick on each heartbeat.',
} as const;
