// The one place the player gets the toolkit from.
//
// During the v1 sprint, other tickets land their pieces on main one by one.
// Until a piece lands, its export in 'blueprint-sound' is a stub that throws
// "… is not built yet", and the player uses a stand-in from ./dev/ instead.
// Once every piece is on main, delete ./dev/ and turn this file into plain
// re-exports from 'blueprint-sound'.
import * as pkg from 'blueprint-sound';
import type {
  AudioKit,
  Bio,
  ConnectOptions,
  Instrument,
  InstrumentDefinition,
  InstrumentId,
  LoadedPackRef,
  Scene,
  SceneRunner,
  StartAudioOptions,
} from 'blueprint-sound';
import * as dev from './dev/index.js';

/** Pieces that still come from ./dev/, for the console and the footer. */
export const standIns: string[] = [];

const isStub = (value: unknown) => typeof value !== 'function' || String(value).includes('not built yet');

function pick<T>(name: string, fallback: T, ticket: string): T {
  const real = Reflect.get(pkg, name) as unknown;
  if (!isStub(real)) return real as T;
  standIns.push(`${name} (${ticket})`);
  return fallback;
}

export type TapToStartOptions = StartAudioOptions & { label?: string; container?: HTMLElement };

export const connect: (options?: ConnectOptions) => Bio = pkg.connect;
export const tapToStart: (options?: TapToStartOptions) => Promise<AudioKit> = pick('tapToStart', dev.tapToStart, 'T02');
export const runScene: (bio: Bio, instrument: Instrument, scene: Scene) => SceneRunner = pick('runScene', dev.runScene, 'T05');
export const parseScene: (json: unknown) => Scene = pick('parseScene', dev.parseScene, 'T05');
export const sceneToJSON: (scene: Scene) => string = pick('sceneToJSON', dev.sceneToJSON, 'T05');
export const downloadScene: (scene: Scene) => void = pick('downloadScene', dev.downloadScene, 'T05');
export const loadSceneFile: (file: File) => Promise<Scene> = pick('loadSceneFile', dev.loadSceneFile, 'T05');
export const loadPack: (baseUrl: string) => Promise<LoadedPackRef> = pick('loadPack', dev.loadPack, 'T04');

export const instruments = {} as Record<InstrumentId, InstrumentDefinition>;
for (const id of pkg.INSTRUMENT_IDS) {
  const real = pkg.instruments[id];
  const stub = real.description.startsWith('Not built yet');
  instruments[id] = (stub && dev.instruments[id]) || real;
  if (stub) standIns.push(`${real.label} (${id === 'heart-breath' || id === 'band-choir' ? 'T03' : 'T04'})`);
}

export const INSTRUMENT_IDS: InstrumentId[] = pkg.INSTRUMENT_IDS;

if (standIns.length) {
  console.info(`[player] Using dev stand-ins for: ${standIns.join(', ')}`);
}
