// Ticket T03 replaces this stub. Keep the export name and the InstrumentDefinition shape.
import type { InstrumentDefinition } from '../contracts.js';

export const heartBreath: InstrumentDefinition = {
  id: 'heart-breath',
  label: 'Heart & Breath',
  description: 'Not built yet (ticket T03).',
  async create() {
    throw new Error('blueprint-sound: the Heart & Breath instrument is not built yet (ticket T03)');
  },
  defaultScene: {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Heart & Breath',
    instrument: 'heart-breath',
    mappings: [],
    events: [],
  },
};
