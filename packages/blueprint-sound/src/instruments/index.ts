// The instrument registry. Tickets T03 and T04 fill the four ready-made
// instruments; Layers (./layers.ts) plays the student's own sounds.
import type { InstrumentDefinition, InstrumentId } from '../contracts.js';
import { heartBreath } from './heart-breath.js';
import { bandChoir } from './band-choir.js';
import { moodPad } from './mood-pad.js';
import { dronePack } from './drone-pack.js';
import { layers } from './layers.js';

export const instruments: Record<InstrumentId, InstrumentDefinition> = {
  'heart-breath': heartBreath,
  'band-choir': bandChoir,
  'mood-pad': moodPad,
  'drone-pack': dronePack,
  layers,
};

export const INSTRUMENT_IDS = Object.keys(instruments) as InstrumentId[];
