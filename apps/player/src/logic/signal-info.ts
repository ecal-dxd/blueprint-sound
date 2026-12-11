// How the player names, groups and prints signals. Words follow CONTEXT.md.
import { DERIVED, EVENTS, SIGNALS } from 'blueprint-sound';
import type { EventName, ReadableName } from 'blueprint-sound';

export interface SignalInfo {
  name: ReadableName;
  /** A few plain words next to the code name. */
  hint: string;
  unit: string;
  digits: number;
}

export interface SignalGroup {
  label: string;
  names: ReadableName[];
}

export const FOCUS_WARNING =
  'Focus measures activation, not good concentration: it is highest under Stress and lowest in Drowsiness.';

const INFO: Record<ReadableName, Omit<SignalInfo, 'name'>> = {
  breath: { hint: 'lungs empty to full', unit: '', digits: 2 },
  bpm: { hint: 'heart rate', unit: 'BPM', digits: 0 },
  rmssd: { hint: 'heart rate variability', unit: 'ms', digits: 0 },
  coherence: { hint: 'heart–breath coherence', unit: '', digits: 2 },
  delta: { hint: 'EEG, deep sleep band', unit: '', digits: 2 },
  theta: { hint: 'EEG, drowsy band', unit: '', digits: 2 },
  alpha: { hint: 'EEG, relaxed band', unit: '', digits: 2 },
  smr: { hint: 'EEG, still and alert', unit: '', digits: 2 },
  beta: { hint: 'EEG, busy thinking', unit: '', digits: 2 },
  gamma: { hint: 'EEG, fastest band', unit: '', digits: 2 },
  'eda.tonic': { hint: 'skin, slow level', unit: 'µS', digits: 1 },
  'eda.phasic': { hint: 'skin, quick bursts', unit: 'µS', digits: 2 },
  calm: { hint: 'calm index', unit: '', digits: 2 },
  focus: { hint: 'activation, not concentration', unit: '', digits: 2 },
  'heart.phase': { hint: 'position inside one beat', unit: '', digits: 2 },
  'breath.phase': { hint: 'position inside one breath', unit: '', digits: 2 },
  'breath.rate': { hint: 'breaths per minute', unit: '/min', digits: 1 },
};

export function signalInfo(name: ReadableName): SignalInfo {
  return { name, ...INFO[name] };
}

export const SIGNAL_GROUPS: SignalGroup[] = [
  { label: 'Heart and breath', names: ['breath', 'bpm', 'rmssd', 'coherence'] },
  { label: 'Brain (EEG)', names: ['delta', 'theta', 'alpha', 'smr', 'beta', 'gamma'] },
  { label: 'Skin (EDA)', names: ['eda.tonic', 'eda.phasic'] },
  { label: 'States', names: ['calm', 'focus'] },
  { label: 'Rhythms (computed)', names: [...DERIVED] },
];

/** Every name a mapping can read, in display order. */
export const READABLE: ReadableName[] = SIGNAL_GROUPS.flatMap((g) => g.names);

/** The events the signals panel shows as pulses. */
export const PULSE_EVENTS: EventName[] = ['heartbeat', 'breath.in', 'breath.out', 'eda.burst'];

const EVENT_HINTS: Record<EventName, string> = {
  heartbeat: 'every heartbeat',
  'breath.in': 'the inhale starts',
  'breath.out': 'the exhale starts',
  'eda.burst': 'a skin response starts',
  'state.change': "SimData's state changes",
  'stage.change': "SimData's stage changes",
  'artifact.on': 'a sensor artifact starts',
  'artifact.off': 'the artifact ends',
};

export function eventHint(name: EventName): string {
  return EVENT_HINTS[name];
}

export function isReadable(name: string): name is ReadableName {
  return (SIGNALS as readonly string[]).includes(name) || (DERIVED as readonly string[]).includes(name);
}

export function isEvent(name: string): name is EventName {
  return (EVENTS as readonly string[]).includes(name);
}

/** "72 BPM", "0.43", "5.1 µS". Not-a-number prints as "–". */
export function formatValue(name: ReadableName, value: number): string {
  if (!Number.isFinite(value)) return '–';
  const { unit, digits } = INFO[name];
  const text = value.toFixed(digits);
  return unit ? `${text} ${unit}` : text;
}
