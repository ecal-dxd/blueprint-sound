// What the player remembers between visits, in localStorage (works on plain http).
import type { InstrumentId, Scene } from 'blueprint-sound';
import { INSTRUMENT_IDS } from 'blueprint-sound';

export interface Prefs {
  instrument: InstrumentId;
  /** Master volume 0–1. */
  volume: number;
  demo: boolean;
  /** The scene being edited for each instrument (unparsed: check it before use). */
  scenes: Partial<Record<InstrumentId, unknown>>;
}

export const PREFS_KEY = 'blueprint-sound/player/v1';

export const DEFAULT_PREFS: Prefs = { instrument: 'heart-breath', volume: 0.8, demo: false, scenes: {} };

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function loadPrefs(storage: StorageLike | null): Prefs {
  let raw: unknown = null;
  try {
    raw = JSON.parse(storage?.getItem(PREFS_KEY) ?? 'null');
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS, scenes: {} };
  const r = raw as Record<string, unknown>;
  const instrument = INSTRUMENT_IDS.includes(r.instrument as InstrumentId)
    ? (r.instrument as InstrumentId)
    : DEFAULT_PREFS.instrument;
  const volume = typeof r.volume === 'number' && r.volume >= 0 && r.volume <= 1 ? r.volume : DEFAULT_PREFS.volume;
  const demo = r.demo === true;
  const scenes: Prefs['scenes'] = {};
  if (r.scenes && typeof r.scenes === 'object') {
    for (const id of INSTRUMENT_IDS) {
      const s = (r.scenes as Record<string, unknown>)[id];
      if (s) scenes[id] = s;
    }
  }
  return { instrument, volume, demo, scenes };
}

export function savePrefs(storage: StorageLike | null, prefs: Prefs): void {
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or full storage: the player still works, it just forgets.
  }
}

/** Keep a scene only when it parses and belongs to the instrument it is filed under. */
export function sceneFromPrefs(
  value: unknown,
  id: InstrumentId,
  parse: (json: unknown) => Scene,
): Scene | null {
  if (!value) return null;
  try {
    const scene = parse(value);
    return scene.instrument === id ? scene : null;
  } catch {
    return null;
  }
}

/** `?demo` in the page address starts the player in Demo. */
export function demoFromQuery(search: string): boolean {
  return new URLSearchParams(search).has('demo');
}
