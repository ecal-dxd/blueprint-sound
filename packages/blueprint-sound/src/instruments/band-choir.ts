// Ticket T03 replaces this stub. Keep the export name and the InstrumentDefinition shape.
import type { InstrumentDefinition } from '../contracts.js';

export const bandChoir: InstrumentDefinition = {
  id: 'band-choir',
  label: 'Band Choir',
  description: 'Not built yet (ticket T03).',
  async create() {
    throw new Error('blueprint-sound: the Band Choir instrument is not built yet (ticket T03)');
  },
  defaultScene: {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Band Choir',
    instrument: 'band-choir',
    mappings: [],
    events: [],
  },
};
