// Ticket T04 replaces this stub. Keep the export name and the InstrumentDefinition shape.
import type { InstrumentDefinition } from '../contracts.js';

export const moodPad: InstrumentDefinition = {
  id: 'mood-pad',
  label: 'Mood Pad',
  description: 'Not built yet (ticket T04).',
  async create() {
    throw new Error('blueprint-sound: the Mood Pad instrument is not built yet (ticket T04)');
  },
  defaultScene: {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Mood Pad',
    instrument: 'mood-pad',
    mappings: [],
    events: [],
  },
};
