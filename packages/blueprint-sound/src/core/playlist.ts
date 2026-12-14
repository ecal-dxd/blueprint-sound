// Playlists: SimData plays recordings one after the other, each for a while
// (a step), and says where it is in every frame (`playlist_state`). These
// helpers read that, tell when a step starts, and move SimData to a step, on
// any Bio (docs/simdata-protocol.md §3).
//
// Contract change requested: PlaylistInfo, `Bio.playlist`, the
// 'playlist.step' event and the playlist commands belong in contracts.ts.
// Until they land there, they live here, and the commands reach SimData
// through bio.send() with a cast (the core sends any command as JSON).
import type { Bio, SimDataCommand, SimDataFrame, SimDataMode, Unsubscribe } from '../contracts.js';
import { DEMO_PLAYLISTS } from '../fake/playlists.js';

/** `playlist_state` in each frame while SimData plays a playlist. */
export type SimDataPlaylistState = {
  isActive: boolean;
  playlistId: string;
  playlistName: string;
  /** Counted from 0. */
  currentStepIndex: number;
  totalSteps: number;
  currentStepName: string;
  recordingFile: string;
  /** Seconds, rounded to 0.1. They run at SimData's speed. */
  stepElapsedSeconds: number;
  stepDurationSeconds: number;
  /** Seconds since the playlist started. It keeps counting when a step plays again. */
  playlistElapsedSeconds: number;
  totalPlaylistSeconds: number;
  /** A smooth playlist crossfades into each step: true during that fade. */
  isTransitioning: boolean;
  /** 0–1 during the fade, else 0. */
  transitionProgress: number;
};

/** One step of a SimData playlist: a recording, played for a while. */
export interface SimDataPlaylistStep {
  id: string;
  name: string;
  /** A recording in SimData's recordings folder, e.g. "meditation_deep_flow.json". */
  recordingFile: string;
  durationSeconds: number;
}

/** A SimData playlist, as `GET /api/playlists` lists it and SET_PLAYLIST sends it. */
export interface SimDataPlaylist {
  id: string;
  name: string;
  description?: string;
  /** Start again after the last step. */
  loop: boolean;
  /** 'smooth' crossfades into each step over `transitionDuration` seconds. */
  transitionType: 'smooth' | 'cut';
  transitionDuration: number;
  steps: SimDataPlaylistStep[];
}

/** The playlist commands SimData 1.3.0 accepts (not yet in SimDataCommand). */
export type PlaylistCommand =
  | { type: 'SET_MODE'; mode: SimDataMode }
  | { type: 'SET_PLAYLIST'; playlist: SimDataPlaylist }
  | { type: 'PLAYLIST_NEXT' }
  | { type: 'PLAYLIST_PREV' }
  | { type: 'PLAYLIST_SEEK'; stepIndex: number };

/** The playlist SimData is playing, and where it is (CONTEXT.md: Playlist, Step). */
export interface PlaylistInfo {
  id: string;
  name: string;
  /** The step playing now, counted from 0. */
  step: number;
  /** Its name, e.g. "Baseline Rest". */
  stepName: string;
  /** How many steps the playlist has. */
  steps: number;
  /** Seconds since this step started, and how long it lasts. */
  stepTime: number;
  stepDuration: number;
  /** Seconds since the playlist started (it keeps counting when a step plays again), and its length. */
  time: number;
  duration: number;
  /** 0–1 while SimData crossfades into this step, null once the step plays on its own. */
  transition: number | null;
  /** The recording this step plays. */
  recording: string;
}

/** A playlist step starts. */
export interface PlaylistStepEvent {
  /** When the frame that shows the new step arrived, on the bio clock (seconds). */
  time: number;
  /** The step that starts, counted from 0. */
  step: number;
  /** Its name, e.g. "Baseline Rest". */
  name: string;
  /** The step before, or null when the playlist has just started. */
  from: number | null;
  /** The playlist's id. */
  playlist: string;
}

const num = (v: unknown, fallback = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

/** Reads a frame's `playlist_state`. Null when SimData plays no playlist. */
export function playlistOfFrame(raw: SimDataFrame | null | undefined): PlaylistInfo | null {
  if (!raw || raw.mode !== 'playlist') return null;
  const s = raw.playlist_state as Partial<SimDataPlaylistState> | undefined;
  if (!s || typeof s !== 'object' || s.isActive === false) return null;
  const steps = Math.max(1, Math.round(num(s.totalSteps, 1)));
  const step = Math.min(steps - 1, Math.max(0, Math.round(num(s.currentStepIndex))));
  return {
    id: str(s.playlistId),
    name: str(s.playlistName, 'Playlist'),
    step,
    stepName: str(s.currentStepName) || `Step ${step + 1}`,
    steps,
    stepTime: Math.max(0, num(s.stepElapsedSeconds)),
    stepDuration: Math.max(0, num(s.stepDurationSeconds, 30)),
    time: Math.max(0, num(s.playlistElapsedSeconds)),
    duration: Math.max(0, num(s.totalPlaylistSeconds)),
    transition: s.isTransitioning ? Math.min(1, Math.max(0, num(s.transitionProgress))) : null,
    recording: str(s.recordingFile),
  };
}

/**
 * The playlist SimData is playing now, or null when it plays none (a Preset,
 * generative, one recording).
 *
 * ```js
 * const p = playlistOf(bio);
 * if (p) label.textContent = `${p.stepName} (${p.step + 1}/${p.steps})`;
 * ```
 */
export function playlistOf(bio: Bio): PlaylistInfo | null {
  return playlistOfFrame(bio.frame?.raw);
}

/**
 * Calls back each time a playlist step starts: the next step, a step chosen in
 * SimData, the first step of a playlist that starts. Nothing fires for the
 * step already playing when you start listening: read playlistOf(bio) for it.
 *
 * ```js
 * onPlaylistStep(bio, (e) => console.log('now', e.name));
 * ```
 */
export function onPlaylistStep(bio: Bio, callback: (event: PlaylistStepEvent) => void): Unsubscribe {
  let seen = bio.frame !== null;
  let last = playlistOf(bio);
  return bio.onFrame((frame) => {
    const now = playlistOfFrame(frame.raw);
    const before = last;
    const first = !seen;
    seen = true;
    last = now;
    if (!now || first) return;
    if (before && before.id === now.id && before.step === now.step) return;
    callback({
      time: frame.time,
      step: now.step,
      name: now.stepName,
      from: before && before.id === now.id ? before.step : null,
      playlist: now.id,
    });
  });
}

const sendPlaylist = (bio: Bio, command: PlaylistCommand) => bio.send(command as unknown as SimDataCommand);

/** Start a playlist from its first step. It changes SimData for every page connected to it. */
export function startPlaylist(bio: Bio, playlist: SimDataPlaylist): void {
  sendPlaylist(bio, { type: 'SET_PLAYLIST', playlist });
}

/** Go to a step of the playing playlist (counted from 0). SimData crossfades into it like into any step. */
export function seekPlaylistStep(bio: Bio, step: number): void {
  sendPlaylist(bio, { type: 'PLAYLIST_SEEK', stepIndex: Math.max(0, Math.round(step)) });
}

/** The next step (after the last one, the first). */
export function nextPlaylistStep(bio: Bio): void {
  sendPlaylist(bio, { type: 'PLAYLIST_NEXT' });
}

/** The step before (before the first one, the last). */
export function prevPlaylistStep(bio: Bio): void {
  sendPlaylist(bio, { type: 'PLAYLIST_PREV' });
}

/**
 * Where SimData lists its playlists (`GET /api/playlists`), from the address
 * the Bio uses: ws://127.0.0.1:8081 → http://127.0.0.1:8081/api/playlists, and
 * ws://<laptop>/simdata (a phone on `npx blueprint-sound serve`) →
 * http://<laptop>/simdata/api/playlists. Null for the demo body.
 */
export function playlistsUrl(wsUrl: string): string | null {
  let u: URL;
  try {
    u = new URL(wsUrl);
  } catch {
    return null;
  }
  if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return null;
  u.protocol = u.protocol === 'wss:' ? 'https:' : 'http:';
  u.pathname = `${u.pathname.replace(/\/+$/, '')}/api/playlists`;
  u.search = '';
  u.hash = '';
  return u.href;
}

/** Checks one playlist from SimData's list. Null when it can't be played. */
export function parsePlaylist(raw: unknown): SimDataPlaylist | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  if (!Array.isArray(p.steps)) return null;
  const steps: SimDataPlaylistStep[] = [];
  for (const [i, s] of (p.steps as unknown[]).entries()) {
    if (!s || typeof s !== 'object') return null;
    const step = s as Record<string, unknown>;
    if (typeof step.recordingFile !== 'string') return null;
    steps.push({
      id: str(step.id, `step_${i + 1}`),
      name: str(step.name) || `Step ${i + 1}`,
      recordingFile: step.recordingFile,
      durationSeconds: num(step.durationSeconds, 30) > 0 ? num(step.durationSeconds, 30) : 30,
    });
  }
  if (!steps.length) return null;
  const id = str(p.id) || str(p.name);
  if (!id) return null;
  return {
    id,
    name: str(p.name) || id,
    ...(typeof p.description === 'string' ? { description: p.description } : {}),
    loop: p.loop !== false,
    transitionType: p.transitionType === 'cut' ? 'cut' : 'smooth',
    transitionDuration: num(p.transitionDuration, 3),
    steps,
  };
}

/**
 * The playlists SimData has, from `GET /api/playlists`; for the demo body, its
 * own few. Rejects with a short sentence when SimData can't be asked.
 */
export async function listPlaylists(bio: Bio, fetcher: typeof fetch = globalThis.fetch): Promise<SimDataPlaylist[]> {
  if (bio.status.source === 'demo') return DEMO_PLAYLISTS.map((p) => structuredClone(p));
  const url = playlistsUrl(bio.status.url);
  if (!url) throw new Error("This address can't list SimData's playlists.");
  let body: unknown;
  try {
    const res = await fetcher(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(String(res.status));
    body = await res.json();
  } catch {
    throw new Error("Can't ask SimData for its playlists. Choose one in SimData's own window.");
  }
  const list = (body as { playlists?: unknown } | null)?.playlists;
  if (!Array.isArray(list)) throw new Error("SimData's answer has no playlists.");
  return list.map(parsePlaylist).filter((p): p is SimDataPlaylist => p !== null);
}
