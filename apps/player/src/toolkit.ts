// The one place the player gets the toolkit from.
//
// Heart & Breath and Band Choir (ticket T03) are not on main yet. Until they
// land, their definitions are stubs ("Not built yet") and the player uses the
// stand-ins in ./dev/. Once T03 is on main, delete ./dev/ and the fallback
// below, so `instruments` is the package's own registry.
import { instruments as registry, INSTRUMENT_IDS } from 'blueprint-sound';
import type { InstrumentDefinition, InstrumentId } from 'blueprint-sound';
import { standInInstruments } from './dev/index.js';

export {
  connect,
  downloadScene,
  INSTRUMENT_IDS,
  loadPack,
  loadSceneFile,
  parseScene,
  runScene,
  sceneToJSON,
  tapToStart,
} from 'blueprint-sound';

/** Pieces that still come from ./dev/, for the console and the footer. */
export const standIns: string[] = [];

export const instruments = {} as Record<InstrumentId, InstrumentDefinition>;
for (const id of INSTRUMENT_IDS) {
  const real = registry[id];
  const standIn = standInInstruments[id];
  if (standIn && real.description.startsWith('Not built yet')) {
    instruments[id] = standIn;
    standIns.push(`${real.label} (T03)`);
  } else {
    instruments[id] = real;
  }
}

if (standIns.length) {
  console.info(`[player] Using dev stand-ins for: ${standIns.join(', ')}`);
}
