// Ticket T02 (audio and phones) replaces this stub. Keep the exported names and signatures.
import type { AudioKit, StartAudioOptions } from '../contracts.js';

/** Start sound. Call it from a tap or click: browsers and phones require a user gesture. */
export async function startAudio(_options: StartAudioOptions = {}): Promise<AudioKit> {
  throw new Error('blueprint-sound: startAudio() is not built yet (ticket T02)');
}
