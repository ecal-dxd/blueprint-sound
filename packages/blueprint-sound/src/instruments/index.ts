// The instrument registry. Tickets T03 and T04 fill the four files below;
// this file stays as it is so they never edit the same lines.
import type { InstrumentDefinition, InstrumentId } from '../contracts.js';
import { heartBreath } from './heart-breath.js';
import { bandChoir } from './band-choir.js';
import { moodPad } from './mood-pad.js';
import { dronePack } from './drone-pack.js';

export const instruments: Record<InstrumentId, InstrumentDefinition> = {
  'heart-breath': heartBreath,
  'band-choir': bandChoir,
  'mood-pad': moodPad,
  'drone-pack': dronePack,
};

export const INSTRUMENT_IDS = Object.keys(instruments) as InstrumentId[];
