/**
 * blueprint-sound: turn SimData's simulated body into sound.
 *
 * ESM:  import { connect, startAudio, play } from 'blueprint-sound'
 * CDN:  <script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script> → window.BlueprintSound
 *
 * Each module below belongs to one ticket (docs/tickets/). Only add exports
 * here through a module's own index.ts.
 */
export * from './contracts.js';
export { schema, rangeOf, normalise, stateIdOf, LOST_ON_DETACH } from './schema/index.js';
export * from './fake/index.js';
export * from './core/index.js';
export * from './audio/index.js';
export * from './instruments/index.js';
export * from './packs/index.js';
export * from './scene/index.js';
export * from './midi/index.js';
export * from './layers/index.js';
