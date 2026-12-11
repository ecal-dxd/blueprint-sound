// DEV STAND-IN for T05 (runScene, parseScene, sceneToJSON, downloadScene,
// loadSceneFile) and T04's loadPack. Delete when they land on main.
import { EVENTS, INSTRUMENT_IDS } from 'blueprint-sound';
import type {
  Bio,
  Instrument,
  LoadedPackRef,
  PackManifest,
  ReadableName,
  Scene,
  SceneRunner,
  SignalName,
  Unsubscribe,
} from 'blueprint-sound';
import { mapValue } from '../logic/mapping-preview.js';
import { isReadable, READABLE } from '../logic/signal-info.js';

const sourceOf = (name: ReadableName): SignalName =>
  name === 'heart.phase' ? 'bpm' : name.startsWith('breath.') ? 'breath' : (name as SignalName);

export function runScene(bio: Bio, instrument: Instrument, initial: Scene): SceneRunner {
  let current = initial;
  let eventSubs: Unsubscribe[] = [];
  const lostInputs = new Set<string>();
  const inputNames = new Set(instrument.inputs.map((i) => i.name));

  const bindEvents = () => {
    eventSubs.forEach((u) => u());
    eventSubs = current.events
      .filter((e) => e.enabled !== false)
      .map((e) =>
        bio.on(e.from, (ev) => instrument.trigger(e.to, ev.time, 'strength' in ev ? (ev.strength as number) : 1)),
      );
  };

  const drive = () => {
    const nowLost = new Set<string>();
    for (const m of current.mappings) {
      if (m.enabled === false || !inputNames.has(m.to)) continue;
      if (bio.lost(sourceOf(m.from))) {
        nowLost.add(m.to);
        continue;
      }
      instrument.set(m.to, mapValue(bio.n(m.from), m), bio.clock());
    }
    for (const to of nowLost) if (!lostInputs.has(to)) instrument.setLost(to, true, bio.clock());
    for (const to of lostInputs) if (!nowLost.has(to)) instrument.setLost(to, false, bio.clock());
    lostInputs.clear();
    nowLost.forEach((to) => lostInputs.add(to));
  };

  const offFrame = bio.onFrame(drive);
  const offStatus = bio.onStatus(drive);
  bindEvents();
  return {
    get scene() {
      return current;
    },
    update(scene) {
      current = scene;
      bindEvents();
      drive();
    },
    stop() {
      offFrame();
      offStatus();
      eventSubs.forEach((u) => u());
    },
  };
}

export function parseScene(json: unknown): Scene {
  const s = json as Partial<Scene> | null;
  if (!s || typeof s !== 'object') throw new Error('This is not a Scene file.');
  if (s.format !== 'blueprint-sound/scene') throw new Error('This file is not a Blueprint Sound Scene.');
  if (s.version !== 1) throw new Error(`Scene version ${String(s.version)} is not supported.`);
  if (!INSTRUMENT_IDS.includes(s.instrument!)) throw new Error(`Unknown instrument '${String(s.instrument)}'.`);
  if (!Array.isArray(s.mappings) || !Array.isArray(s.events)) throw new Error('A Scene needs mappings and events.');
  s.mappings.forEach((m, i) => {
    if (!isReadable(m.from)) {
      throw new Error(`Mapping ${i + 1} reads '${m.from}', which is not a signal. Signals are: ${READABLE.join(', ')}.`);
    }
  });
  s.events.forEach((e, i) => {
    if (!(EVENTS as readonly string[]).includes(e.from)) {
      throw new Error(`Event ${i + 1} listens to '${e.from}', which is not an event. Events are: ${EVENTS.join(', ')}.`);
    }
  });
  return s as Scene;
}

export function sceneToJSON(scene: Scene): string {
  return `${JSON.stringify(scene, null, 2)}\n`;
}

export function downloadScene(scene: Scene): void {
  const blob = new Blob([sceneToJSON(scene)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${scene.name.replace(/[\\/:*?"<>|]+/g, '-')}.scene.json`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export async function loadSceneFile(file: File): Promise<Scene> {
  let json: unknown;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new Error(`${file.name} is not a JSON file.`);
  }
  return parseScene(json);
}

export async function loadPack(baseUrl: string): Promise<LoadedPackRef> {
  const res = await fetch(new URL('pack.json', baseUrl));
  if (!res.ok) throw new Error(`No pack at ${baseUrl} (${res.status})`);
  return { manifest: (await res.json()) as PackManifest, baseUrl };
}
