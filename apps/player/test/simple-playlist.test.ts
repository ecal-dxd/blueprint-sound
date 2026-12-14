// @vitest-environment happy-dom
// Playlists in the player: the loop over a part of a playlist (PlaylistLoop),
// the control that follows SimData's playlist, the steps bar and the
// Playlist button in the top bar.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_PLAYLISTS } from 'blueprint-sound';
import type { Bio, BioFrame, BioStatus, PlaylistInfo, SimDataFrame, SimDataPlaylist } from 'blueprint-sound';
import { LOOP_LEAD, PlaylistLoop, SEEK_WAIT } from '../src/logic/playlist-loop.js';
import { PlaylistControl, type PlaylistSnapshot } from '../src/simple/playlist.js';
import { clock, describePlaylist, mountPlaylist, playlistHint } from '../src/simple/ui/playlist.js';
import { currentPreset } from '../src/ui/signals.js';
import type { SimplePlayer } from '../src/simple/simple-player.js';
import type { Menu } from '../src/simple/ui/menu.js';

const info = (over: Partial<PlaylistInfo> = {}): PlaylistInfo => ({
  id: 'p',
  name: 'Stress and recovery',
  step: 0,
  stepName: 'Rest',
  steps: 3,
  stepTime: 1,
  stepDuration: 20,
  time: 1,
  duration: 75,
  transition: null,
  recording: 'baseline_rest.json',
  ...over,
});

describe('PlaylistLoop', () => {
  let t = 0;
  const loop = () => new PlaylistLoop(() => t);
  beforeEach(() => {
    t = 0;
  });

  it('goes to the first looped step at once when SimData plays another one', () => {
    const l = loop();
    expect(l.set({ from: 1, to: 2 }, info({ step: 0 }))).toBe(1);
    expect(l.current).toEqual({ from: 1, to: 2 });
    expect(loop().set({ from: 2, to: 1 }, info({ step: 1 }))).toBeNull(); // inside, ends in any order
    expect(loop().set({ from: 5, to: 9 }, info({ step: 0 }))).toBe(2); // kept inside the playlist
  });

  it('jumps back just before the last looped step ends, then waits for SimData to get there', () => {
    const l = loop();
    l.set({ from: 1, to: 2 }, info({ step: 1 }));
    expect(l.update(info({ step: 1, stepTime: 24.9, stepDuration: 25 }))).toBeNull(); // not the last looped step
    expect(l.update(info({ step: 2, stepTime: 0 }))).toBeNull();
    expect(l.update(info({ step: 2, stepTime: 29, stepDuration: 30 }))).toBeNull();
    expect(l.update(info({ step: 2, stepTime: 30 - LOOP_LEAD, stepDuration: 30 }))).toEqual({ seek: 1 });
    t += 0.05;
    // SimData went on before the message arrived: wait, don't fight it.
    expect(l.update(info({ step: 0, stepTime: 0 }))).toBeNull();
    t += 0.05;
    expect(l.update(info({ step: 1, stepTime: 0.1 }))).toBeNull(); // arrived
    expect(l.update(info({ step: 1, stepTime: 0.2 }))).toBeNull();
    expect(l.current).toEqual({ from: 1, to: 2 });
  });

  it('loops one step: back to its start each time it ends', () => {
    const l = loop();
    l.set({ from: 0, to: 0 }, info({ step: 0 }));
    expect(l.update(info({ stepTime: 19.85 }))).toEqual({ seek: 0 });
    expect(l.update(info({ stepTime: 19.9 }))).toBeNull(); // waiting
    expect(l.update(info({ stepTime: 0.05 }))).toBeNull(); // there again
    expect(l.update(info({ stepTime: 19.9 }))).toEqual({ seek: 0 });
  });

  it('catches a step that ended between two frames (fast SimData)', () => {
    const l = loop();
    l.set({ from: 0, to: 1 }, info({ step: 0 }));
    expect(l.update(info({ step: 1, stepTime: 23.9, stepDuration: 25 }))).toBeNull();
    expect(l.update(info({ step: 2, stepTime: 0.6 }))).toEqual({ seek: 0 });
  });

  it('sends the step again when SimData did not get there in time', () => {
    const l = loop();
    l.set({ from: 0, to: 1 }, info({ step: 1, stepTime: 3, stepDuration: 25 }));
    expect(l.update(info({ step: 1, stepTime: 24.9, stepDuration: 25 }))).toEqual({ seek: 0 });
    t += SEEK_WAIT / 2;
    expect(l.update(info({ step: 2, stepTime: 0.5 }))).toBeNull();
    t += SEEK_WAIT;
    expect(l.update(info({ step: 2, stepTime: 2 }))).toEqual({ seek: 0 });
  });

  it('ends when someone chooses another step, or another playlist, or a Preset', () => {
    const l = loop();
    l.set({ from: 1, to: 2 }, info({ step: 1 }));
    expect(l.update(info({ step: 1, stepTime: 5, stepDuration: 25 }))).toBeNull();
    expect(l.update(info({ step: 0, stepTime: 0 }))).toEqual({ ended: 'left' });
    expect(l.current).toBeNull();
    expect(l.update(info({ step: 0 }))).toBeNull();

    l.set({ from: 0, to: 0 }, info());
    expect(l.update(info({ id: 'other' }))).toEqual({ ended: 'playlist' });
    l.set({ from: 0, to: 0 }, info());
    expect(l.update(null)).toEqual({ ended: 'playlist' });
  });
});

describe('words', () => {
  const snap = (over: Partial<PlaylistSnapshot> = {}): PlaylistSnapshot => ({
    playlist: info(),
    steps: [
      { index: 0, name: 'Rest', duration: 20 },
      { index: 1, name: 'Stress', duration: 25 },
      { index: 2, name: 'Recovery', duration: 30 },
    ],
    loop: null,
    ended: null,
    ...over,
  });

  it('says what the loop does, plainly', () => {
    expect(playlistHint(snap())).toBe('Tap a step to go there. Drag across steps to loop them.');
    expect(playlistHint(snap({ loop: { from: 1, to: 1 } }))).toBe('Looping Stress: SimData plays it again each time it ends.');
    expect(playlistHint(snap({ loop: { from: 1, to: 2 } }))).toBe('Looping Stress to Recovery: SimData goes back to Stress after Recovery.');
    expect(playlistHint(snap({ ended: 'left' }))).toBe('The loop stopped: SimData went to another step.');
  });

  it('clock and playlist lines', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(9.7)).toBe('0:09');
    expect(clock(135)).toBe('2:15');
    expect(describePlaylist(DEMO_PLAYLISTS[0]!)).toBe('3 steps, 1:15');
  });

  it("a playlist step is not a Preset, even one named 'Stress'", () => {
    const frame = (mode: string, state: string) =>
      ({ frame: { raw: { mode } as SimDataFrame, state } as BioFrame }) as unknown as Bio;
    expect(currentPreset(frame('preset', 'Cognitive Stress / Overload'))).toBe('stress');
    expect(currentPreset(frame('playlist', 'Cognitive Stress Surge'))).toBeNull();
  });
});

// ---------------------------------------------------------------- the control and the page

type FrameCb = (f: BioFrame) => void;

/** A Bio that delivers frames from playlist infos, and records what it sends. */
class PlaylistBio {
  frame: BioFrame | null = null;
  status: BioStatus = { connection: 'live', source: 'demo', url: 'demo:baseline', paused: false, detached: false, lost: {} };
  sent: unknown[] = [];
  private cbs = new Set<FrameCb>();
  onFrame(cb: FrameCb) {
    this.cbs.add(cb);
    return () => this.cbs.delete(cb);
  }
  send(cmd: unknown) {
    this.sent.push(cmd);
  }
  deliver(p: PlaylistInfo | null) {
    const raw = {
      mode: p ? 'playlist' : 'preset',
      ...(p
        ? {
            playlist_state: {
              isActive: true,
              playlistId: p.id,
              playlistName: p.name,
              currentStepIndex: p.step,
              totalSteps: p.steps,
              currentStepName: p.stepName,
              recordingFile: p.recording,
              stepElapsedSeconds: p.stepTime,
              stepDurationSeconds: p.stepDuration,
              playlistElapsedSeconds: p.time,
              totalPlaylistSeconds: p.duration,
              isTransitioning: false,
              transitionProgress: 0,
            },
          }
        : {}),
    } as unknown as SimDataFrame;
    this.frame = { time: 0, raw } as BioFrame;
    for (const cb of [...this.cbs]) cb(this.frame);
  }
}

function fakePlayer(bio: PlaylistBio) {
  const listeners = new Map<string, Set<(v: unknown) => void>>();
  return {
    bio,
    get demo() {
      return bio.status.source === 'demo';
    },
    on(type: string, cb: (v: unknown) => void) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type)!.add(cb);
      return () => listeners.get(type)!.delete(cb);
    },
    emit(type: string, v: unknown) {
      for (const cb of listeners.get(type) ?? []) cb(v);
    },
  };
}

describe('PlaylistControl', () => {
  it('follows the playlist, knows its steps, and loops a part of it', async () => {
    let t = 0;
    const bio = new PlaylistBio();
    const player = fakePlayer(bio);
    const control = new PlaylistControl(player as unknown as SimplePlayer, () => t);
    expect(control.snapshot.playlist).toBeNull();

    const list = await control.list();
    expect(list.map((p) => p.id)).toEqual(DEMO_PLAYLISTS.map((p) => p.id));
    const demo = list[0]!;
    control.start(demo);
    expect(bio.sent.at(-1)).toEqual({ type: 'SET_PLAYLIST', playlist: demo });

    bio.deliver(info({ id: demo.id, step: 0, stepTime: 2 }));
    expect(control.snapshot.steps.map((s) => s.name)).toEqual(['Rest', 'Stress', 'Recovery']);

    control.goTo(2);
    expect(bio.sent.at(-1)).toEqual({ type: 'PLAYLIST_SEEK', stepIndex: 2 });

    control.setLoop({ from: 1, to: 1 });
    expect(bio.sent.at(-1)).toEqual({ type: 'PLAYLIST_SEEK', stepIndex: 1 });
    t += 0.1;
    bio.deliver(info({ id: demo.id, step: 1, stepName: 'Stress', stepTime: 0, stepDuration: 25 }));
    bio.deliver(info({ id: demo.id, step: 1, stepName: 'Stress', stepTime: 24.9, stepDuration: 25 }));
    expect(bio.sent.at(-1)).toEqual({ type: 'PLAYLIST_SEEK', stepIndex: 1 });
    expect(bio.sent).toHaveLength(4);

    // While looping, a step chosen in the bar becomes the loop.
    control.goTo(0);
    expect(control.snapshot.loop).toEqual({ from: 0, to: 0 });

    // A Preset ends it.
    bio.deliver(null);
    expect(control.snapshot.loop).toBeNull();
    expect(control.snapshot.playlist).toBeNull();
    expect(control.snapshot.ended).toBe('playlist');
  });

  it('guesses the lengths of steps it has not seen, from the playlist length', () => {
    const bio = new PlaylistBio();
    const control = new PlaylistControl(fakePlayer(bio) as unknown as SimplePlayer, () => 0);
    bio.deliver(info({ id: 'unknown', steps: 3, stepDuration: 20, duration: 80 }));
    expect(control.snapshot.steps).toEqual([
      { index: 0, name: 'Rest', duration: 20 },
      { index: 1, name: 'Step 2', duration: 30 },
      { index: 2, name: 'Step 3', duration: 30 },
    ]);
  });

  it("asks SimData's list for a playlist started in SimData's own window, once", async () => {
    const bio = new PlaylistBio();
    const control = new PlaylistControl(fakePlayer(bio) as unknown as SimplePlayer, () => 0);
    const list = vi.spyOn(control, 'list');
    const demo = DEMO_PLAYLISTS[1]!;
    bio.deliver(info({ id: demo.id, steps: demo.steps.length, step: 1, stepName: demo.steps[1]!.name, stepDuration: 30 }));
    expect(control.snapshot.steps[0]!.name).toBe('Step 1');
    await list.mock.results[0]!.value;
    expect(control.snapshot.steps.map((s) => [s.name, s.duration])).toEqual(demo.steps.map((s) => [s.name, s.durationSeconds]));
    bio.deliver(info({ id: demo.id, steps: demo.steps.length, step: 2, stepName: demo.steps[2]!.name }));
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('starts over with a new Bio (SimData or the demo body)', () => {
    const bio = new PlaylistBio();
    const player = fakePlayer(bio);
    const control = new PlaylistControl(player as unknown as SimplePlayer, () => 0);
    bio.deliver(info());
    control.setLoop({ from: 0, to: 0 });
    const other = new PlaylistBio();
    player.emit('bio', other);
    expect(control.snapshot.loop).toBeNull();
    bio.deliver(info({ step: 2 }));
    expect(control.snapshot.playlist).toBeNull(); // the old Bio is no longer heard
  });
});

const MARKUP = `
  <div id="menu" class="menu">
    <button id="playlist-button" type="button" aria-pressed="false" aria-expanded="false">Playlist</button>
    <button id="menu-button" type="button" aria-expanded="false"></button>
    <div id="playlist-panel" hidden>
      <p id="playlist-panel-note"></p>
      <ul id="playlist-choices"></ul>
      <p id="playlist-panel-error" hidden></p>
    </div>
  </div>
  <section id="playlist" hidden>
    <h2 id="playlist-name"></h2>
    <p id="playlist-time"></p>
    <button id="playlist-loop" type="button" aria-pressed="false">Loop</button>
    <ol id="playlist-steps"></ol>
    <p id="playlist-hint"></p>
  </section>
  <main id="outside"></main>`;

describe('the page', () => {
  let bio: PlaylistBio;
  let control: PlaylistControl;
  let menu: Menu;
  const demo: SimDataPlaylist = DEMO_PLAYLISTS[0]!;

  beforeEach(() => {
    document.body.innerHTML = MARKUP;
    bio = new PlaylistBio();
    const player = fakePlayer(bio);
    control = new PlaylistControl(player as unknown as SimplePlayer, () => 0);
    menu = { close: vi.fn(), setSceneOpen: vi.fn() };
    mountPlaylist(player as unknown as SimplePlayer, control, menu);
  });
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('Playlist lists the playlists and starts the one chosen', async () => {
    const button = document.getElementById('playlist-button')!;
    button.click();
    expect(menu.close).toHaveBeenCalled();
    expect(document.getElementById('playlist-panel')!.hidden).toBe(false);
    await vi.waitFor(() => expect(document.querySelectorAll('.playlist-choice')).toHaveLength(DEMO_PLAYLISTS.length));
    expect(document.querySelector('.playlist-choice-meta')!.textContent).toBe('3 steps, 1:15');
    (document.querySelector('.playlist-choice') as HTMLButtonElement).click();
    expect(bio.sent.at(-1)).toEqual({ type: 'SET_PLAYLIST', playlist: demo });
    expect(document.getElementById('playlist-panel')!.hidden).toBe(true);
    // A tap outside closes it too.
    button.click();
    document.getElementById('outside')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(document.getElementById('playlist-panel')!.hidden).toBe(true);
  });

  it('the steps bar shows while a playlist plays: its steps, the one playing, and the loop', () => {
    const section = document.getElementById('playlist')!;
    expect(section.hidden).toBe(true);
    control.start(demo);
    bio.deliver(info({ id: demo.id, name: demo.name, step: 1, stepName: 'Stress', stepTime: 5, stepDuration: 25 }));
    expect(section.hidden).toBe(false);
    expect(document.getElementById('playlist-button')!.getAttribute('aria-pressed')).toBe('true');
    expect(document.getElementById('playlist-name')!.textContent).toBe('Stress and recovery');
    expect(document.getElementById('playlist-time')!.textContent).toBe('0:25 / 1:15');
    const steps = [...document.querySelectorAll<HTMLButtonElement>('.playlist-step')];
    expect(steps.map((s) => s.querySelector('.playlist-step-name')!.textContent)).toEqual(['Rest', 'Stress', 'Recovery']);
    expect(steps[1]!.getAttribute('aria-current')).toBe('step');

    // Enter on a step: SimData goes there.
    steps[2]!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
    expect(bio.sent.at(-1)).toEqual({ type: 'PLAYLIST_SEEK', stepIndex: 2 });

    // Loop: the step playing loops; the others fade.
    document.getElementById('playlist-loop')!.click();
    expect(document.getElementById('playlist-loop')!.getAttribute('aria-pressed')).toBe('true');
    expect(section.dataset.looping).toBe('true');
    expect(steps.map((s) => s.dataset.loop)).toEqual(['false', 'true', 'false']);
    expect(document.getElementById('playlist-hint')!.textContent).toBe('Looping Stress: SimData plays it again each time it ends.');
    document.getElementById('playlist-loop')!.click();
    expect(section.dataset.looping).toBe('false');

    bio.deliver(null);
    expect(section.hidden).toBe(true);
  });
});
