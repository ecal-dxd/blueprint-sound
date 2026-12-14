// "New mapping": a large window in two parts. Left, the choices: a signal,
// an event or a crossing, a part of the body, the sound and (for a layer) its
// note and which note it plays each time. Right, a live view of the part of
// the body pointed at or chosen: the last ten seconds of a signal, or each
// time an event happened, so students see how it arrives before they use it.
// Before anything is chosen, it shows every part of the body at once.
//
// A crossing (CONTEXT.md: Crossing) is an event the student makes: a signal,
// a level and a direction. The live view draws the level across the signal,
// with a yellow mark at each crossing; dragging on it moves the level.
//
// Once a part of the body and a sound are chosen (Layers), the mapping plays
// live with the Scene, as it will after Create: Pause and Play stop and start
// it. Closing the window stops it.
//
// In a Layers Scene (every new Scene) the sound is one of the built-in tones,
// a tone the student makes ("Create a tone" opens a window of its own, see
// tone-maker.ts) or a sound the student added. In a Scene made with an example instrument,
// it is the part of the instrument the mapping moves; parts another signal
// already moves are left out.
import type { Item, Kind, Tuning } from '../items.js';
import type { EventName, ReadableName } from 'blueprint-sound';
import { BACKGROUND_LABEL, BODY_EVENTS, BODY_SIGNALS, bodyChoice, bodyName, itemName } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { byId, h } from '../../ui/dom.js';
import { FOCUS_WARNING } from '../../logic/signal-info.js';
import { sourceOf } from '../../ui/signals.js';
import { soundLabels } from './labels.js';
import { hintOf, layerOfPick, renderSoundPicker, type SoundPick } from './sound-picker.js';
import { openToneMaker, type ToneFollow } from './tone-maker.js';
import { madeToneChoice } from '../made-tones.js';
import { drawCross, drawEvents, drawSignal, nowText, rateText, recordBody, valueAtY } from './body-preview.js';
import { crossControls, type CrossControls, type CrossSetting } from './cross-controls.js';
import { startLevel } from '../crossing.js';
import { MELODY_SHORT } from './layer-detail.js';
import { noteSlider } from './note-slider.js';
import { contrastPatch, contrastSlider } from './contrast-slider.js';
import type { LayersBase } from '../layers.js';
import { MELODIES, recipeOf, type MadeToneSound } from '../layers-kit.js';
import type { Sounds } from './sounds.js';
import type { PlaylistControl } from '../playlist.js';
import { stepChips } from './step-chips.js';
import { BACKGROUND_HINT, volumeSlider } from './background-volume.js';
import { BACKGROUND_VOLUME } from 'blueprint-sound';

export interface Creator {
  open(): void;
}

/**
 * What the window makes: a signal or an event mapping, a crossing (an event
 * mapping from a signal and a level), or a background (a sound with no data).
 */
type Mode = Kind | 'cross' | 'background';

const MODE_HINT: Record<Mode, string> = {
  signal: 'Changes all the time, like your breath.',
  event: 'A moment, like a heartbeat.',
  cross: 'A moment you choose: when a signal crosses a level.',
  background: 'Music or a sound that plays on its own, with no data.',
};

/** A crossing is an event mapping: its sound plays once each time. A background holds its sound, like a signal's. */
const kindOf = (mode: Mode): Kind => (mode === 'signal' || mode === 'background' ? 'signal' : 'event');

/** Filled shapes for the preview button. */
const PLAY = 'M8 5.5v13l10.5-6.5z';
const PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z';

function icon(d: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  el.append(path);
  return el;
}

/** "beats per minute" → "Beats per minute". */
function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function mountCreator(player: SimplePlayer, sounds: Sounds, playlist: PlaylistControl, onCreated: (item: Item) => void): Creator {
  const dialog = byId<HTMLDialogElement>('creator');
  const kindButtons = [...dialog.querySelectorAll<HTMLButtonElement>('.kind-option')];
  const kindHint = byId('kind-hint');
  const bodyBox = byId('body-choices');
  const bodyHint = byId('body-hint');
  const soundBox = byId('sound-choices');
  const soundHint = byId('sound-hint');
  const soundOptions = byId('sound-options');
  const bodyOptions = byId('body-options');
  const liveTitle = byId('live-title');
  const liveNow = byId('live-now');
  const liveTrace = byId<HTMLCanvasElement>('live-trace');
  const liveFoot = byId('live-foot');
  const liveAll = byId('live-all');
  /** The overview's rows: one small trace per part of the body shown on the left. */
  let rows: { name: string; trace: HTMLCanvasElement; now: HTMLElement }[] = [];
  const history = recordBody(player);
  const moreBody = byId<HTMLButtonElement>('more-body');
  const preview = byId('creator-preview');
  const create = byId<HTMLButtonElement>('create');
  const hear = byId<HTMLButtonElement>('creator-hear');
  const stepsBox = byId('creator-steps');
  const volumeBox = byId('creator-volume');
  const bodyStep = bodyBox.closest<HTMLElement>('.creator-step');

  let mode: Mode = 'signal';
  let kind: Kind = 'signal';
  let from: string | null = null;
  let to: string | null = null;
  /** Layers mode: the sound chosen. */
  let pick: SoundPick | null = null;
  let showMore = false;
  /** A signal's Contrast (0 = off), kept while other choices change. */
  let contrast = 0;
  /** A crossing's level and direction. The level starts in the middle of where the signal has been. */
  let cross: CrossSetting = { level: 0.5, direction: 'up' };
  let crossUi: CrossControls | null = null;
  /** The part of the body the options below the chips were made for. */
  let optionsFor: string | null = null;
  /** Hear the mapping live while it is made (Pause turns it off). */
  let hearing = true;
  /** The chip under the pointer: the live view shows it until the pointer leaves. */
  let hovered: string | null = null;
  /** The playlist steps the new mapping plays in (null: every step). Shown while a playlist plays. */
  let steps: string[] | null = null;
  /** A background's volume. */
  let volume = BACKGROUND_VOLUME;

  function chip(label: string, chosen: boolean, onClick: () => void, body?: string): HTMLButtonElement {
    const b = h('button', { type: 'button', class: 'chip', textContent: label, attrs: { 'aria-pressed': String(chosen) } });
    b.addEventListener('click', onClick);
    if (body) {
      b.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'mouse') return;
        hovered = body;
        renderLive();
      });
      b.addEventListener('pointerleave', () => {
        if (hovered !== body) return;
        hovered = null;
        renderLive();
      });
    }
    return b;
  }

  function shownBody() {
    const list = mode === 'event' ? BODY_EVENTS : BODY_SIGNALS;
    return { list, shown: list.filter((c) => showMore || !c.more || c.name === from) };
  }

  function choose(name: string) {
    if (mode === 'cross' && name !== from) cross = { ...cross, level: startLevel(history.signal(name as ReadableName)) };
    from = name;
    renderBody();
    renderSound();
    renderFoot();
    tryLive();
  }

  /** A signal chosen: its Contrast, heard live in the preview. A crossing: its level and direction. */
  function renderBodyOptions() {
    const show = !!from && ((mode === 'signal' && player.isLayers) || mode === 'cross');
    bodyOptions.hidden = !show;
    if (!show) {
      crossUi = null;
      optionsFor = null;
      return bodyOptions.replaceChildren();
    }
    if (bodyOptions.childElementCount && optionsFor === from) return; // keep the slider being dragged
    optionsFor = from;
    if (mode === 'cross') {
      crossUi = crossControls({
        ...cross,
        signal: bodyChoice(from!)?.label ?? from!,
        hintClass: 'creator-hint',
        onChange: (next) => setCross(next),
      });
      return bodyOptions.replaceChildren(crossUi.el);
    }
    crossUi = null;
    bodyOptions.replaceChildren(
      contrastSlider(contrast, (v) => {
        contrast = v;
        tryLive();
      }),
    );
  }

  /** A crossing's level or direction changed (its slider, or a drag on the live view). */
  function setCross(next: CrossSetting) {
    cross = next;
    renderFoot();
    drawLive();
    tryLive();
  }

  /** The mapping's own settings chosen here (Contrast, or a crossing's level and direction). */
  function tuning(): Tuning {
    if (mode === 'cross') return { level: cross.level, direction: cross.direction };
    return mode === 'signal' ? contrastPatch(contrast) : {};
  }

  /** Layers: the mapping being made plays live with the Scene, once it has a part of the body and a sound. */
  function tryLive() {
    const background = mode === 'background';
    const ready = player.isLayers && !!pick && (background || !!from);
    hear.hidden = !ready;
    renderHear();
    if (!ready || !hearing || !pick || (!background && !from)) return player.setTrial(null);
    if (!player.audio) void player.startSound();
    if (background) return player.setTrial({ layer: layerOfPick(pick, kind), volume });
    player.setTrial({ kind, from: from!, layer: layerOfPick(pick, kind), tuning: tuning() });
  }

  function renderHear() {
    hear.setAttribute('aria-pressed', String(hearing));
    hear.replaceChildren(icon(hearing ? PAUSE : PLAY), document.createTextNode(hearing ? 'Pause' : 'Play'));
    hear.setAttribute('aria-label', hearing ? 'Pause the preview' : 'Play the preview');
  }

  function renderBody() {
    const { list, shown } = shownBody();
    bodyBox.replaceChildren(...shown.map((c) => chip(c.label, c.name === from, () => choose(c.name), c.name)));
    const hidden = list.length - shown.length;
    moreBody.hidden = !showMore && hidden === 0;
    moreBody.textContent = showMore ? 'Fewer' : 'More';
    // "More" sits at the end of the chips, so it takes no line of its own.
    bodyBox.append(moreBody);
    renderBodyOptions();
    renderLive();
  }

  /** The live view: the part of the body pointed at, or else the one chosen. */
  function renderLive() {
    if (mode === 'background') {
      // No part of the body: say what a background does instead.
      liveTitle.textContent = BACKGROUND_LABEL;
      bodyHint.textContent = BACKGROUND_HINT;
      bodyHint.classList.remove('warn');
      liveTrace.hidden = true;
      liveAll.hidden = true;
      liveAll.replaceChildren();
      rows = [];
      liveFoot.textContent = playlist.snapshot.playlist ? 'It plays in every step, or only in the steps you choose.' : '';
      liveNow.textContent = '';
      return;
    }
    const name = hovered ?? from;
    const choice = name ? bodyChoice(name) : undefined;
    liveTitle.textContent = choice?.label ?? (mode === 'event' ? 'Choose an event' : 'Choose a signal');
    // Focus always says what it measures.
    bodyHint.textContent = name === 'focus' ? FOCUS_WARNING : choice ? capital(choice.hint) : 'Choose a part of the body to see how it arrives.';
    bodyHint.classList.toggle('warn', name === 'focus');
    liveTrace.hidden = !choice;
    liveAll.hidden = !!choice;
    rows = [];
    if (!choice) {
      // Nothing chosen yet: every part of the body shown on the left, each in a small trace.
      liveAll.replaceChildren(
        ...shownBody().shown.map((c) => {
          const trace = h('canvas', { class: 'live-row-trace', attrs: { 'aria-hidden': 'true' } });
          const now = h('span', { class: 'live-row-now' });
          const row = h('button', { type: 'button', class: 'live-row' }, h('span', { class: 'live-row-label', textContent: c.label }), trace, now);
          row.addEventListener('click', () => choose(c.name));
          rows.push({ name: c.name, trace, now });
          return row;
        }),
      );
    } else liveAll.replaceChildren();
    // Under the large trace only: the small ones speak for themselves.
    const crossing = mode === 'cross' && !!choice && name === from;
    liveFoot.textContent = crossing
      ? 'The last 10 seconds. Drag up or down to move the level. Each yellow mark is a crossing: the sound plays there.'
      : choice
        ? 'The last 10 seconds, newest on the right.'
        : '';
    liveTrace.classList.toggle('draggable', crossing);
    drawLive();
  }

  /** Draw one part of the body into a canvas, and say where it is now. */
  function drawOne(name: string, canvas: HTMLCanvasElement, now: HTMLElement, short = false) {
    if (mode === 'cross' && name === from && canvas === liveTrace) {
      drawCross(canvas, history.signal(name as ReadableName), cross);
      now.textContent = nowText(player, name as ReadableName);
    } else if (mode !== 'event') {
      drawSignal(canvas, history.signal(name as ReadableName));
      now.textContent = nowText(player, name as ReadableName);
    } else {
      const times = history.events(name as EventName);
      drawEvents(canvas, times);
      now.textContent = rateText(times, short);
    }
  }

  function drawLive() {
    const name = hovered ?? from;
    if (name && !liveTrace.hidden) {
      drawOne(name, liveTrace, liveNow);
      return;
    }
    liveNow.textContent = '';
    // The overview is hidden on narrow windows: nothing to draw there.
    if (liveAll.hidden || !liveAll.offsetParent) return;
    for (const r of rows) drawOne(r.name, r.trace, r.now, true);
  }

  /** Example instruments: the parts of the sound a mapping can move. */
  function instrumentOptions() {
    const inst = player.instrument;
    if (!inst) return [];
    if (kind === 'event') return inst.triggers.map((t) => ({ name: t.name, label: t.label || t.name, text: t.description ?? '' }));
    // Two signals on one part of the sound fight each other: leave out the parts already moved.
    const moved = new Set(player.items.filter((i) => i.kind !== 'event').map((i) => i.mapping.to));
    return inst.inputs.filter((i) => !moved.has(i.name)).map((i) => ({ name: i.name, label: i.label || i.name, text: i.description ?? '' }));
  }

  function renderSound() {
    if (player.isLayers) {
      renderSoundPicker(
        soundBox,
        player,
        sounds,
        kind,
        pick,
        (next) => {
          pick = next;
          renderSound();
          renderFoot();
          // With a part of the body, the sound plays live; without one (or paused), it plays once to hear it.
          if (from && hearing) tryLive();
          else {
            tryLive();
            void player.preview(layerOfPick(next, kind)).catch(() => (soundHint.textContent = 'This sound could not play.'));
          }
        },
        () => makeTone(null),
      );
      soundHint.replaceChildren();
      if (pick) soundHint.append(h('span', { textContent: capital(hintOf(pick.choice)) }));
      // A tone made here can be changed again.
      if (pick && recipeOf(pick.choice.sound)) {
        const edit = h('button', { type: 'button', class: 'text-button', textContent: 'Change this tone' });
        edit.addEventListener('click', () => makeTone(pick));
        soundHint.append(edit);
      }
      renderSoundOptions();
      return;
    }
    soundOptions.hidden = true;
    const options = instrumentOptions();
    soundHint.textContent = '';
    if (!player.instrument) {
      soundBox.replaceChildren(h('p', { class: 'creator-hint', textContent: 'The instrument is still loading…' }));
      return;
    }
    if (!options.length) {
      soundBox.replaceChildren(
        h('p', {
          class: 'creator-hint',
          textContent: kind === 'signal' ? 'Every part of this sound already moves. Remove a mapping to use its part again.' : 'This instrument has no events to play.',
        }),
      );
      return;
    }
    if (to && !options.some((o) => o.name === to)) to = null;
    soundBox.replaceChildren(
      ...options.map((o) =>
        chip(o.label, o.name === to, () => {
          to = o.name;
          renderSound();
          renderFoot();
        }),
      ),
    );
    soundHint.textContent = capital(options.find((o) => o.name === to)?.text ?? '');
  }

  /**
   * "Create a tone": its own window, above this one. While it is open it plays
   * the tone instead of this window's sound: steady, or with the part of the
   * body chosen here. The tone it makes becomes this mapping's sound.
   */
  function makeTone(editing: SoundPick | null) {
    const recipe = editing ? recipeOf(editing.choice.sound) : null;
    const made = (sound: MadeToneSound, name: string): SoundPick => ({
      choice: madeToneChoice(name, sound.recipe),
      note: pick?.note,
      melody: kind === 'event' ? (pick?.melody ?? 'up') : 'same',
    });
    const part = from;
    const follow: ToneFollow | null =
      part && player.isLayers
        ? {
            label: bodyChoice(part)?.label ?? part,
            play: (sound, name) => {
              if (!player.audio) void player.startSound();
              player.setTrial({ kind, from: part, layer: layerOfPick(made(sound, name), kind), tuning: tuning() });
            },
            stop: () => player.setTrial(null),
          }
        : null;
    openToneMaker(player, {
      kind,
      recipe: recipe ?? undefined,
      name: editing?.choice.name,
      note: pick?.note,
      follow,
      onUse: (sound, name) => {
        pick = made(sound, name);
        renderSound();
        renderFoot();
      },
      // Back here: this window's sound plays again (the new tone, after "Use this tone").
      onClose: () => tryLive(),
    });
  }

  /** Layers: the note, and for an event which note it plays each time, chosen right here. */
  function renderSoundOptions() {
    soundOptions.replaceChildren();
    soundOptions.hidden = !pick;
    if (!pick) return;
    const base = player.base as LayersBase | null;
    soundOptions.append(
      noteSlider({
        key: base?.key,
        scale: base?.scale,
        note: pick.note,
        own: pick.choice.kind === 'file' ? 'As recorded' : 'Default',
        onChange: (note) => {
          if (pick) pick = { ...pick, note };
          renderFoot();
          tryLive();
        },
      }),
    );
    if (kind === 'event') {
      const group = h('div', { class: 'segmented', attrs: { role: 'radiogroup', 'aria-label': 'Each time' } });
      for (const m of MELODIES) {
        const b = h('button', { type: 'button', textContent: MELODY_SHORT[m], attrs: { role: 'radio', 'aria-checked': String(m === pick.melody) } });
        b.addEventListener('click', () => {
          if (!pick) return;
          pick = { ...pick, melody: m };
          for (const other of group.children) other.setAttribute('aria-checked', String(other === b));
          tryLive();
        });
        group.append(b);
      }
      soundOptions.append(h('div', { class: 'field' }, h('span', { class: 'field-label', textContent: 'Each time' }), group));
    }
  }

  function renderFoot() {
    let name = '';
    if (mode === 'background') {
      const sound = player.isLayers ? (pick ? layerOfPick(pick, kind).name : null) : to ? (soundLabels(player).inputs.get(to) ?? to) : null;
      preview.textContent = sound ? `${BACKGROUND_LABEL}: ${sound}` : '';
      create.disabled = !sound;
      return;
    }
    if (player.isLayers) {
      if (from && pick) name = `${bodyName({ kind, mapping: { from, ...tuning() } as Item['mapping'] })} → ${layerOfPick(pick, kind).name}`;
      create.disabled = !from || !pick;
    } else {
      if (from && to) name = itemName({ kind, mapping: { from, ...tuning(), to } as Item['mapping'] }, soundLabels(player));
      create.disabled = !from || !to;
    }
    preview.textContent = name;
  }

  function setKind(next: Mode) {
    mode = next;
    kind = kindOf(next);
    contrast = 0;
    cross = { level: 0.5, direction: 'up' };
    crossUi = null;
    optionsFor = null;
    bodyOptions.replaceChildren();
    from = null;
    to = null;
    hovered = null;
    showMore = false;
    for (const b of kindButtons) b.setAttribute('aria-checked', String(b.dataset.kind === mode));
    kindHint.textContent = MODE_HINT[mode];
    // A background has no part of the body: its volume instead.
    if (bodyStep) bodyStep.hidden = mode === 'background';
    renderVolume();
    if (pick) pick = { ...pick, melody: kind === 'event' && pick.choice.kind !== 'file' ? 'up' : 'same' };
    renderBody();
    renderSound();
    renderFoot();
    tryLive();
  }

  for (const b of kindButtons) b.addEventListener('click', () => setKind(b.dataset.kind as Mode));
  kindButtons.forEach((b, i) =>
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const next = kindButtons[(i + 1) % kindButtons.length]!;
      next.focus();
      setKind(next.dataset.kind as Mode);
    }),
  );

  hear.addEventListener('click', () => {
    hearing = !hearing;
    tryLive();
  });

  // Closing the window (×, Escape, or after Create) stops the mapping being tried.
  dialog.addEventListener('close', () => player.setTrial(null));

  moreBody.addEventListener('click', () => {
    showMore = !showMore;
    renderBody();
  });

  /** "Plays in": while a playlist plays, the new mapping can play in chosen steps only. */
  function renderSteps() {
    const snap = playlist.snapshot;
    stepsBox.hidden = !snap.playlist;
    if (!snap.playlist) return stepsBox.replaceChildren();
    stepsBox.replaceChildren(
      stepChips({
        steps: snap.steps.map((st) => st.name),
        chosen: steps,
        playing: snap.playlist.stepName,
        onChange: (next) => (steps = next),
      }),
    );
  }

  // A playlist starts, ends or moves on while the window is open: the steps to choose from follow.
  let shownSteps = '';
  playlist.onChange((snap) => {
    const next = `${snap.playlist?.id ?? ''}|${snap.playlist?.step ?? ''}|${snap.steps.map((st) => st.name).join('|')}`;
    if (next === shownSteps) return;
    shownSteps = next;
    if (!dialog.open) return;
    const focused = stepsBox.contains(document.activeElement) ? document.activeElement?.textContent : null;
    renderSteps();
    if (focused) [...stepsBox.querySelectorAll('button')].find((b) => b.textContent === focused)?.focus();
  });

  /** A background's volume, heard live while it moves. */
  function renderVolume() {
    volumeBox.hidden = mode !== 'background';
    if (mode !== 'background') return volumeBox.replaceChildren();
    volumeBox.replaceChildren(
      volumeSlider(volume, (v) => {
        volume = v;
        tryLive();
      }),
    );
  }

  /** The new mapping, with the steps chosen. */
  function created(item: Item) {
    dialog.close();
    onCreated((steps && player.setSteps(item.id, steps)) || item);
  }

  create.addEventListener('click', () => {
    if (mode === 'background') {
      if (player.isLayers) {
        if (!pick) return;
        // The sound being tried becomes the real one: same layer, no break in the sound.
        player.setTrial(null, false);
        return created(player.createBackground({ layer: layerOfPick(pick, kind) }, volume));
      }
      if (!to) return;
      return created(player.createBackground({ to }, volume));
    }
    if (player.isLayers) {
      if (!from || !pick) return;
      // The mapping being tried becomes the real one: same layer, no break in the sound.
      player.setTrial(null, false);
      return created(player.createLayer(kind, from, layerOfPick(pick, kind), tuning()));
    }
    if (!from || !to) return;
    created(player.create(kind, from, to, tuning()));
  });

  // A crossing: drag up or down on the live view to move the level.
  let dragging = false;
  const dragTo = (e: PointerEvent) => {
    const box = liveTrace.getBoundingClientRect();
    const level = Math.round(valueAtY(liveTrace, e.clientY - box.top) * 100) / 100;
    crossUi?.setLevel(level);
    setCross({ ...cross, level });
  };
  liveTrace.addEventListener('pointerdown', (e) => {
    if (!liveTrace.classList.contains('draggable')) return;
    dragging = true;
    liveTrace.setPointerCapture(e.pointerId);
    dragTo(e);
  });
  liveTrace.addEventListener('pointermove', (e) => {
    if (dragging) dragTo(e);
  });
  const stopDrag = () => (dragging = false);
  liveTrace.addEventListener('pointerup', stopDrag);
  liveTrace.addEventListener('pointercancel', stopDrag);

  // The live view moves while the window is open (30 times a second is plenty).
  let last = 0;
  const loop = (now: number) => {
    if (!dialog.open) return;
    requestAnimationFrame(loop);
    if (now - last < 33) return;
    last = now;
    drawLive();
    // A crossing's slider shows where the signal is now.
    if (crossUi && from) {
      const bio = player.bio;
      crossUi.setNow(bio.frame && !bio.lost(sourceOf(from as ReadableName)) ? bio.n(from as ReadableName) : Number.NaN);
    }
  };

  // Re-render when the instrument finishes loading, or sounds are added, while the form is open.
  player.on('instrument', () => {
    if (dialog.open) renderSound();
  });
  player.on('sounds', () => {
    if (dialog.open && player.isLayers) renderSound();
  });

  return {
    open() {
      pick = null;
      hearing = true;
      steps = null;
      volume = BACKGROUND_VOLUME;
      renderSteps();
      setKind('signal');
      dialog.showModal();
      requestAnimationFrame(loop);
    },
  };
}
