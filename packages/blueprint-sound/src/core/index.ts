import type { Bio, ConnectOptions } from '../contracts.js';
import { BioCore } from './bio.js';

export { resolveUrl } from './url.js';
export { breathPhaseOf } from './bio.js';
export { CROSS_DIRECTIONS, CROSS_MARGIN, CrossDetector } from './cross.js';
export {
  listPlaylists,
  nextPlaylistStep,
  onPlaylistStep,
  parsePlaylist,
  playlistOf,
  playlistOfFrame,
  playlistsUrl,
  prevPlaylistStep,
  seekPlaylistStep,
  startPlaylist,
} from './playlist.js';
export type {
  PlaylistCommand,
  PlaylistInfo,
  PlaylistStepEvent,
  SimDataPlaylist,
  SimDataPlaylistState,
  SimDataPlaylistStep,
} from './playlist.js';

/**
 * Connect to SimData (or the built-in fake) and get signals, events and status.
 *
 * ```js
 * const bio = connect();                       // SimData on this laptop, or the laptop that served this page
 * const demo = connect({ demo: 'meditation' }); // no SimData needed
 * bio.on('heartbeat', (beat) => kick(beat.time));
 * bio.onCross('calm', 0.7, (e) => bell(e.time)); // calm rises past 0.7
 * const swell = bio.n('breath');               // 0–1, smoothed
 * ```
 */
export function connect(options: ConnectOptions = {}): Bio {
  return new BioCore(options);
}
