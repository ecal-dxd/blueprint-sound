// Small pure helpers for the bridge page, kept out of main.ts so they can be tested.
import type { Bio, EventName, MidiProfile, SignalName } from 'blueprint-sound';
import { SIGNALS } from 'blueprint-sound';

export interface BridgeSettings {
  profile: MidiProfile;
  channel: number;
  outputId: string;
  outputName: string;
}

const PREFIX = 'blueprint-sound.bridge.';

/** The choices the page remembers between visits (profile, channel, output). */
export function loadSettings(storage: Pick<Storage, 'getItem'> | null): BridgeSettings {
  const get = (key: string) => {
    try {
      return storage?.getItem(PREFIX + key) ?? null;
    } catch {
      return null;
    }
  };
  const channel = Number(get('channel'));
  return {
    profile: get('profile') === 'gm' ? 'gm' : 'map',
    channel: Number.isInteger(channel) && channel >= 1 && channel <= 16 ? channel : 1,
    outputId: get('outputId') ?? '',
    outputName: get('outputName') ?? '',
  };
}

export function saveSetting(storage: Pick<Storage, 'setItem'> | null, key: keyof BridgeSettings, value: string): void {
  try {
    storage?.setItem(PREFIX + key, value);
  } catch {
    // Private browsing or storage full: the page still works, it just forgets.
  }
}

const SIGNAL_SET: ReadonlySet<string> = new Set(SIGNALS);
const EVENT_SOURCE: Partial<Record<EventName, SignalName>> = {
  heartbeat: 'bpm',
  'breath.in': 'breath',
  'breath.out': 'breath',
  'eda.burst': 'eda.phasic',
};

/** Is this row's signal (or the signal its event comes from) lost right now? */
export function isRouteLost(bio: Pick<Bio, 'lost' | 'status'>, name: SignalName | EventName): boolean {
  if (SIGNAL_SET.has(name)) return bio.lost(name as SignalName) !== null;
  const source = EVENT_SOURCE[name as EventName];
  if (source) return bio.lost(source) !== null;
  return SIGNALS.every((s) => bio.status.lost[s] !== undefined);
}
