// Ticket T04 replaces this stub. Keep the export name and the InstrumentDefinition shape.
import type { InstrumentDefinition } from '../contracts.js';

export const dronePack: InstrumentDefinition = {
  id: 'drone-pack',
  label: 'Drone Pack',
  description: 'Not built yet (ticket T04).',
  async create() {
    throw new Error('blueprint-sound: the Drone Pack instrument is not built yet (ticket T04)');
  },
  defaultScene: {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Drone Pack',
    instrument: 'drone-pack',
    mappings: [],
    events: [],
  },
};
