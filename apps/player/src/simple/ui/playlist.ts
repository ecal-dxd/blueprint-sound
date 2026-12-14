// Playlists in the player. In the top bar, next to the Presets: Playlist opens
// SimData's playlists, to start one. In the studio, while one plays: its
// steps side by side (as long as they last), the step playing, and Loop, to
// hear a part of it again and again while making the Scene.
//
// Tap a step: SimData goes there. Drag across steps: they loop. Loop on its
// own loops the step playing; tap it again to stop.
import '../playlist.css';
import type { SimDataPlaylist } from 'blueprint-sound';
import { byId, h } from '../../ui/dom.js';
import type { Menu } from './menu.js';
import type { PlaylistControl, PlaylistSnapshot } from '../playlist.js';
import type { SimplePlayer } from '../simple-player.js';

/** "1:05"; "0:09". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "3 steps, 2:15". */
export function describePlaylist(p: SimDataPlaylist): string {
  const total = p.steps.reduce((sum, s) => sum + s.durationSeconds, 0);
  return `${p.steps.length} ${p.steps.length === 1 ? 'step' : 'steps'}, ${clock(total)}`;
}

/** What the line under the steps says. */
export function playlistHint(s: PlaylistSnapshot): string {
  const loop = s.loop;
  if (loop) {
    const a = s.steps[loop.from]?.name ?? `Step ${loop.from + 1}`;
    const b = s.steps[loop.to]?.name ?? `Step ${loop.to + 1}`;
    return loop.from === loop.to
      ? `Looping ${a}: SimData plays it again each time it ends.`
      : `Looping ${a} to ${b}: SimData goes back to ${a} after ${b}.`;
  }
  if (s.ended === 'left') return 'The loop stopped: SimData went to another step.';
  return 'Tap a step to go there. Drag across steps to loop them.';
}

export function mountPlaylist(player: SimplePlayer, control: PlaylistControl, menu: Menu): void {
  mountPlaylistMenu(player, control, menu);
  mountStepsBar(control);
}

// ------------------------------------------------------------ the top bar

function mountPlaylistMenu(player: SimplePlayer, control: PlaylistControl, menu: Menu) {
  const button = byId<HTMLButtonElement>('playlist-button');
  const panel = byId('playlist-panel');
  const note = byId('playlist-panel-note');
  const choices = byId('playlist-choices');
  const error = byId('playlist-panel-error');
  const menuButton = byId<HTMLButtonElement>('menu-button');
  const box = byId('menu');

  const isOpen = () => !panel.hidden;
  const setOpen = (open: boolean) => {
    panel.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) {
      menu.close();
      fill();
    }
  };
  button.addEventListener('click', () => setOpen(!isOpen()));
  // The circle's menu and this list take turns.
  menuButton.addEventListener('click', () => setOpen(false));
  document.addEventListener('pointerdown', (e) => {
    if (isOpen() && !box.contains(e.target as Node)) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    button.focus();
  });

  let filling = 0;
  const fill = () => {
    const token = ++filling;
    error.hidden = true;
    note.textContent = player.demo
      ? "The demo body's playlists. Each step moves it toward a body state."
      : 'SimData plays recordings one after the other. A playlist changes SimData for every page and phone connected to it.';
    choices.replaceChildren(h('li', { class: 'playlist-choice-wait', textContent: 'Asking SimData…' }));
    control.list(true).then(
      (list) => {
        if (token !== filling) return;
        const playing = control.snapshot.playlist?.id;
        choices.replaceChildren(
          ...list.map((p) => {
            const b = h(
              'button',
              { type: 'button', class: 'playlist-choice', attrs: { 'aria-pressed': String(p.id === playing) } },
              h('span', { class: 'playlist-choice-name', textContent: p.name }),
              h('span', { class: 'playlist-choice-meta', textContent: describePlaylist(p) }),
            );
            b.addEventListener('click', () => {
              control.start(p);
              setOpen(false);
            });
            return h('li', {}, b);
          }),
        );
        if (!list.length) choices.replaceChildren(h('li', { class: 'playlist-choice-wait', textContent: 'SimData has no playlists.' }));
      },
      (err: unknown) => {
        if (token !== filling) return;
        choices.replaceChildren();
        error.hidden = false;
        error.textContent = err instanceof Error ? err.message : String(err);
      },
    );
  };

  const render = (s: PlaylistSnapshot) => {
    button.setAttribute('aria-pressed', String(Boolean(s.playlist)));
  };
  control.onChange(render);
  render(control.snapshot);
  player.on('status', (s) => {
    button.disabled = s.connection !== 'live';
    if (button.disabled) setOpen(false);
  });
  button.disabled = player.bio.status.connection !== 'live';
}

// ---------------------------------------------------------- the steps bar

function mountStepsBar(control: PlaylistControl) {
  const section = byId('playlist');
  const name = byId('playlist-name');
  const time = byId('playlist-time');
  const loopButton = byId<HTMLButtonElement>('playlist-loop');
  const list = byId<HTMLOListElement>('playlist-steps');
  const hint = byId('playlist-hint');

  let stepButtons: { el: HTMLButtonElement; bar: HTMLElement }[] = [];
  let shape = '';
  /** Steps under a drag, while it lasts. */
  let drag: { from: number; to: number; pointer: number; moved: boolean } | null = null;

  const stepAt = (x: number, y: number): number | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('.playlist-step');
    return el && list.contains(el) ? Number(el.dataset.step) : null;
  };

  list.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const step = stepAt(e.clientX, e.clientY);
    if (step === null) return;
    drag = { from: step, to: step, pointer: e.pointerId, moved: false };
  });
  list.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const step = stepAt(e.clientX, e.clientY);
    if (step === null || step === drag.to) return;
    drag.to = step;
    drag.moved = true;
    if (!list.hasPointerCapture(e.pointerId)) list.setPointerCapture(e.pointerId);
    render(control.snapshot);
  });
  const tap = (step: number, shift: boolean) => {
    const loop = control.snapshot.loop;
    if (shift && loop) control.setLoop({ from: Math.min(loop.from, step), to: Math.max(loop.to, step) });
    else control.goTo(step);
  };
  list.addEventListener('pointerup', (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const d = drag;
    drag = null;
    if (list.hasPointerCapture(e.pointerId)) list.releasePointerCapture(e.pointerId);
    if (d.moved && d.from !== d.to) control.setLoop({ from: Math.min(d.from, d.to), to: Math.max(d.from, d.to) });
    else tap(d.from, e.shiftKey);
  });
  list.addEventListener('pointercancel', (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    drag = null;
    render(control.snapshot);
  });
  // Pointers act on pointerup (above); Enter or Space on a step gives a click with no pointer.
  list.addEventListener('click', (e) => {
    if (e.detail !== 0) return;
    const el = (e.target as HTMLElement).closest<HTMLElement>('.playlist-step');
    if (el) tap(Number(el.dataset.step), e.shiftKey);
  });

  loopButton.addEventListener('click', () => {
    const s = control.snapshot;
    if (!s.playlist) return;
    if (s.loop) control.setLoop(null);
    else control.setLoop({ from: s.playlist.step, to: s.playlist.step });
  });

  const build = (s: PlaylistSnapshot) => {
    const total = s.steps.reduce((sum, st) => sum + st.duration, 0) || 1;
    stepButtons = s.steps.map((st) => {
      const bar = h('span', { class: 'playlist-step-bar', attrs: { 'aria-hidden': 'true' } });
      const el = h(
        'button',
        { type: 'button', class: 'playlist-step', attrs: { 'data-step': st.index } },
        h('span', { class: 'playlist-step-name', textContent: st.name }),
        h('span', { class: 'playlist-step-meta', textContent: clock(st.duration) }),
        bar,
      );
      const li = h('li', { class: 'playlist-step-item' }, el);
      li.style.setProperty('--weight', String(Math.max(0.6, (st.duration / total) * s.steps.length)));
      return { el, bar };
    });
    list.replaceChildren(...stepButtons.map(({ el }) => el.parentElement!));
  };

  const render = (s: PlaylistSnapshot) => {
    const p = s.playlist;
    section.hidden = !p;
    if (!p) {
      shape = '';
      return;
    }
    const nextShape = `${p.id}|${s.steps.map((st) => `${st.name}/${st.duration}`).join('|')}`;
    if (nextShape !== shape) {
      shape = nextShape;
      build(s);
    }
    name.textContent = p.name;
    const before = s.steps.slice(0, p.step).reduce((sum, st) => sum + st.duration, 0);
    const total = s.steps.reduce((sum, st) => sum + st.duration, 0);
    time.textContent = `${clock(Math.min(total, before + p.stepTime))} / ${clock(total)}`;

    const range = drag ? { from: Math.min(drag.from, drag.to), to: Math.max(drag.from, drag.to) } : s.loop;
    loopButton.setAttribute('aria-pressed', String(Boolean(s.loop)));
    section.dataset.looping = String(Boolean(range));
    for (const [i, { el, bar }] of stepButtons.entries()) {
      const playing = i === p.step;
      if (playing) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
      const inLoop = Boolean(range && i >= range.from && i <= range.to);
      el.dataset.loop = String(inLoop);
      el.setAttribute('aria-label', `${s.steps[i]?.name ?? `Step ${i + 1}`}, step ${i + 1} of ${p.steps}${playing ? ', playing' : ''}${inLoop && s.loop ? ', looping' : ''}`);
      const done = playing ? Math.min(1, p.stepDuration > 0 ? p.stepTime / p.stepDuration : 0) : 0;
      bar.style.transform = `scaleX(${done})`;
    }
    hint.textContent = drag ? 'Let go to loop these steps.' : playlistHint(s);
  };

  control.onChange(render);
  render(control.snapshot);
}
