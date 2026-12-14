// The playlist SimData plays, as the player follows it: which step plays, all
// the steps' names and lengths (from SimData's list, or learnt as they play),
// and the loop over a part of it (logic/playlist-loop.ts) while prototyping.
import {
  listPlaylists,
  playlistOfFrame,
  seekPlaylistStep,
  startPlaylist,
} from 'blueprint-sound';
import type { Bio, PlaylistInfo, SimDataPlaylist } from 'blueprint-sound';
import { PlaylistLoop, type LoopRange } from '../logic/playlist-loop.js';
import type { SimplePlayer } from './simple-player.js';

export type { LoopRange } from '../logic/playlist-loop.js';

/** One step as the steps bar draws it. */
export interface StepView {
  index: number;
  name: string;
  /** Seconds. */
  duration: number;
}

export interface PlaylistSnapshot {
  /** Null when SimData plays no playlist. */
  playlist: PlaylistInfo | null;
  /** Every step of it, in order. Names not known yet read "Step 3". */
  steps: StepView[];
  /** The steps looping now. */
  loop: LoopRange | null;
  /** Why the last loop ended by itself, until a new one starts. */
  ended: 'left' | 'playlist' | null;
}

/** How often the steps bar redraws while nothing but the time changes, in ms. */
const REDRAW_MS = 200;

export class PlaylistControl {
  private bio: Bio;
  private info: PlaylistInfo | null = null;
  private readonly loop: PlaylistLoop;
  private ended: PlaylistSnapshot['ended'] = null;
  /** What is known of each playlist's steps, by playlist id. */
  private readonly known = new Map<string, Map<number, { name: string; duration: number }>>();
  private listCache: Promise<SimDataPlaylist[]> | null = null;
  /** Playlists whose steps were asked from SimData's list once already (on this connection). */
  private readonly asked = new Set<string>();
  private offFrame: (() => void) | null = null;
  private readonly listeners = new Set<(s: PlaylistSnapshot) => void>();
  private lastKey = '';
  private lastEmit = 0;

  constructor(
    private readonly player: SimplePlayer,
    private readonly now: () => number = () => performance.now() / 1000,
  ) {
    this.loop = new PlaylistLoop(now);
    this.bio = player.bio;
    this.bind(player.bio);
    player.on('bio', (bio) => this.bind(bio));
  }

  get snapshot(): PlaylistSnapshot {
    return { playlist: this.info, steps: this.stepsOf(this.info), loop: this.loop.current, ended: this.ended };
  }

  onChange(listener: (s: PlaylistSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** SimData's playlists (the demo body's own when it plays). Asked once per connection; `fresh` asks again. */
  list(fresh = false): Promise<SimDataPlaylist[]> {
    if (!this.listCache || fresh) {
      const bio = this.bio;
      this.listCache = listPlaylists(bio).then((list) => {
        for (const p of list) this.learnPlaylist(p);
        return list;
      });
      // A failure is not kept: the next open asks again.
      this.listCache.catch(() => {
        if (this.bio === bio) this.listCache = null;
      });
    }
    return this.listCache;
  }

  /** Start a playlist from its first step, for every page connected to SimData. */
  start(playlist: SimDataPlaylist): void {
    this.learnPlaylist(playlist);
    this.loop.stop();
    this.ended = null;
    startPlaylist(this.bio, playlist);
    this.emit(true);
  }

  /** Go to a step. While a loop plays, that step becomes the loop. */
  goTo(step: number): void {
    const p = this.info;
    if (!p) return;
    if (this.loop.current) {
      this.setLoop({ from: step, to: step });
      return;
    }
    seekPlaylistStep(this.bio, step);
  }

  /** Loop these steps (null stops the loop). SimData goes there now if it plays another step. */
  setLoop(range: LoopRange | null): void {
    const p = this.info;
    if (!range || !p) {
      this.loop.stop();
    } else {
      this.ended = null;
      const go = this.loop.set(range, p);
      if (go !== null) seekPlaylistStep(this.bio, go);
    }
    this.emit(true);
  }

  // ---------------------------------------------------------------- frames

  private bind(bio: Bio) {
    this.offFrame?.();
    this.bio = bio;
    this.listCache = null;
    this.asked.clear();
    this.loop.stop();
    this.info = playlistOfFrame(bio.frame?.raw);
    this.offFrame = bio.onFrame((frame) => this.onFrame(playlistOfFrame(frame.raw)));
    this.emit(true);
  }

  private onFrame(info: PlaylistInfo | null) {
    this.info = info;
    if (info) {
      this.learnStep(info);
      this.fillSteps(info);
    }
    const action = this.loop.update(info);
    if (action && 'seek' in action) seekPlaylistStep(this.bio, action.seek);
    if (action && 'ended' in action) this.ended = action.ended;
    this.emit(false);
  }

  /**
   * A playlist started in SimData's own window: frames name only the step
   * playing, so ask SimData's list once for all its steps' names and lengths.
   */
  private fillSteps(p: PlaylistInfo) {
    if ((this.known.get(p.id)?.size ?? 0) >= p.steps || this.asked.has(p.id)) return;
    this.asked.add(p.id);
    const bio = this.bio;
    this.list(true).then(
      () => {
        if (this.bio === bio) this.emit(true);
      },
      () => undefined, // SimData can't list them: steps are learnt as they play.
    );
  }

  private learnPlaylist(p: SimDataPlaylist) {
    const steps = new Map<number, { name: string; duration: number }>();
    p.steps.forEach((s, i) => steps.set(i, { name: s.name, duration: s.durationSeconds }));
    this.known.set(p.id, steps);
  }

  private learnStep(p: PlaylistInfo) {
    let steps = this.known.get(p.id);
    if (!steps) this.known.set(p.id, (steps = new Map()));
    steps.set(p.step, { name: p.stepName, duration: p.stepDuration });
  }

  private stepsOf(p: PlaylistInfo | null): StepView[] {
    if (!p) return [];
    const known = this.known.get(p.id);
    // Steps not seen yet share what is left of the playlist's length.
    const seen = [...(known?.values() ?? [])];
    const unknown = p.steps - seen.length;
    const left = Math.max(0, p.duration - seen.reduce((sum, s) => sum + s.duration, 0));
    const guess = unknown > 0 && left > 0 ? left / unknown : p.stepDuration || 30;
    return Array.from({ length: p.steps }, (_, index) => {
      const s = known?.get(index);
      return { index, name: s?.name ?? `Step ${index + 1}`, duration: s?.duration ?? guess };
    });
  }

  private emit(force: boolean) {
    const p = this.info;
    const loop = this.loop.current;
    const key = `${p?.id}|${p?.step}|${p?.steps}|${loop?.from}-${loop?.to}|${this.ended}|${p?.transition === null}`;
    const t = this.now();
    if (!force && key === this.lastKey && (t - this.lastEmit) * 1000 < REDRAW_MS) return;
    this.lastKey = key;
    this.lastEmit = t;
    const snap = this.snapshot;
    for (const l of this.listeners) l(snap);
  }
}
