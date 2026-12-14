// Loop a part of a SimData playlist while prototyping: one step, or a run of
// steps. SimData has no such loop, so the player asks it to go back to the
// first looped step (PLAYLIST_SEEK) just before the last looped step ends.
// SimData crossfades into that step exactly as into any next step, so the
// jump back sounds like the playlist going on.
//
// Pure: feed it the playlist on each frame (update), it says when to jump.
import type { PlaylistInfo } from 'blueprint-sound';

/** Steps to loop, counted from 0, both ends included. */
export interface LoopRange {
  from: number;
  to: number;
}

/** How long before the end of the last looped step the loop jumps back, in step seconds. */
export const LOOP_LEAD = 0.2;
/** How long to wait for SimData to reach the step it was sent to before sending it again, in seconds. */
export const SEEK_WAIT = 1.5;
/** A step left within this many seconds of its end ended by itself (SimData went on to the next one). */
const NEAR_END = 1.5;

/** What the loop wants done after a frame: jump to a step, or nothing. When it ends by itself it says why. */
export type LoopAction = { seek: number } | { ended: 'left' | 'playlist' } | null;

export class PlaylistLoop {
  private range: LoopRange | null = null;
  private playlistId: string | null = null;
  private pending: { step: number; at: number } | null = null;
  private last: PlaylistInfo | null = null;

  /** `now`: seconds on any steady clock (the page's). */
  constructor(private readonly now: () => number = () => performance.now() / 1000) {}

  /** The steps looping now, or null. */
  get current(): LoopRange | null {
    return this.range;
  }

  /**
   * Loop these steps of this playlist. Returns the step to go to now when
   * SimData plays a step outside them, else null.
   */
  set(range: LoopRange, playlist: PlaylistInfo): number | null {
    const top = playlist.steps - 1;
    const a = Math.max(0, Math.min(top, Math.round(Math.min(range.from, range.to))));
    const b = Math.max(0, Math.min(top, Math.round(Math.max(range.from, range.to))));
    this.range = { from: a, to: b };
    this.playlistId = playlist.id;
    this.pending = null;
    this.last = playlist;
    return playlist.step < a || playlist.step > b ? this.ask(a) : null;
  }

  stop(): void {
    this.range = null;
    this.playlistId = null;
    this.pending = null;
  }

  /** Read the playlist of each frame (null when SimData plays none). */
  update(p: PlaylistInfo | null): LoopAction {
    const before = this.last;
    this.last = p;
    const r = this.range;
    if (!r) return null;
    // Another playlist, a Preset, or no playlist at all: the loop is over.
    if (!p || p.id !== this.playlistId) {
      this.stop();
      return { ended: 'playlist' };
    }
    const inside = p.step >= r.from && p.step <= r.to;

    if (this.pending) {
      const { step, at } = this.pending;
      const arrived = p.step === step && p.stepTime < Math.min(1, p.stepDuration / 2);
      if (arrived) {
        this.pending = null;
      } else if (this.now() - at < SEEK_WAIT) {
        return null; // SimData has not got there yet
      } else {
        this.pending = null;
        if (!inside || p.step === r.to) return { seek: this.ask(step) }; // the message was lost: send it again
      }
    }

    if (inside) {
      // Just before the last looped step ends (SimData would go on to the next one), go back.
      if (p.step === r.to && p.stepTime >= p.stepDuration - LOOP_LEAD) return { seek: this.ask(r.from) };
      return null;
    }
    // Outside. SimData went on from the last looped step by itself (a frame came
    // too late to jump before): go back. Anything else means someone chose
    // another step, in SimData or in another page: the loop ends.
    if (before && before.id === p.id && before.step === r.to && before.stepTime >= before.stepDuration - NEAR_END) {
      return { seek: this.ask(r.from) };
    }
    this.stop();
    return { ended: 'left' };
  }

  /** Send SimData to a step, and wait for it there. */
  private ask(step: number): number {
    this.pending = { step, at: this.now() };
    return step;
  }
}
