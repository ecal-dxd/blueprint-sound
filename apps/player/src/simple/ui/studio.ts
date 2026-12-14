// The studio: the Scene's name and the status line on top, then two
// columns. Left, the Scene: create a mapping, and the list of mappings, each
// one line with its name that can be muted or removed right there, or opened
// to change it. Right, the visualizer.
import '../mapping.css';
import type { Background, BioStatus, EventMapping, Mapping } from 'blueprint-sound';
import { crossOf, playlistOf, playsInStep, stepsOf } from 'blueprint-sound';
import { OUTSIDE_OFF, SentPreview } from '../outside.js';
import { contrastOf, contrastPatch, contrastSlider } from './contrast-slider.js';
import { FOCUS_WARNING } from '../../logic/signal-info.js';
import { sourceOf } from '../../ui/signals.js';
import { byId, h, nextId } from '../../ui/dom.js';
import { BODY_EVENTS, bodyChoice, itemName, madeName, ownName, suggestions, type Item } from '../items.js';
import { simpleStatus } from '../mood.js';
import type { SimplePlayer, Snapshot } from '../simple-player.js';
import type { Creator } from './creator.js';
import { soundLabels } from './labels.js';
import { layerOptions, listenButton } from './layer-detail.js';
import { partSlider, type PartSlider } from './part-slider.js';
import { filledRange } from './range-fill.js';
import { mountVisualizer } from './visualizer.js';
import { isModulation, layerSuggestions } from '../layers.js';
import { CrossWatch, isCrossing } from '../crossing.js';
import { crossControls, type CrossControls } from './cross-controls.js';
import type { PlaylistControl } from '../playlist.js';
import { groupByStep, groupsShown, namesStep } from '../step-groups.js';
import { stepChips } from './step-chips.js';
import { BACKGROUND_HINT, volumeSlider } from './background-volume.js';

/** How many suggestions show at once. */
const MAX_SUGGESTIONS = 4;

/** "1.0 s"; "Off" at 0. */
function seconds(n: number): string {
  return n > 0 ? `${n.toFixed(1)} s` : 'Off';
}

interface LineView {
  item: Item;
  el: HTMLLIElement;
  /** A soft fill behind the line's name: how much the sound gets now, or a flash on each event. */
  level: HTMLElement;
  /** The open line's "Part of the signal". */
  part: PartSlider | null;
  /** The open crossing line's level and direction. */
  cross: CrossControls | null;
  /** The line's name, renamed in place when a crossing's level moves. */
  title: HTMLElement;
}

export interface Studio {
  /** Point at a mapping just created. */
  welcomeItem(item: Item): void;
}

/** How long "Removed … Undo" stays, in ms. */
const UNDO_TIME = 8000;

export function mountStudio(player: SimplePlayer, creator: Creator, playlist: PlaylistControl): Studio {
  const sceneName = byId<HTMLInputElement>('scene-name');
  const tag = byId('instrument-tag');
  const status = byId('status');
  const statusText = byId('status-text');
  const statusAction = byId<HTMLButtonElement>('status-action');
  const sceneList = byId<HTMLOListElement>('scene-list');
  const sceneEmpty = byId('scene-empty');
  const suggestionsBox = byId('suggestions');
  const suggestionsH = byId('suggestions-h');
  const suggestionList = byId('suggestion-list');
  const instrumentStatus = byId('instrument-status');
  const toast = byId('toast');
  const toastText = byId('toast-text');
  const toastUndo = byId<HTMLButtonElement>('toast-undo');
  const newMapping = byId<HTMLButtonElement>('new-mapping');

  /** Lines that are open, by item id, so a redraw keeps them open. */
  const open = new Set<string>();
  let views: LineView[] = [];
  /** Crossings are followed here too, on the page's own clock, to flash their lines. */
  const watch = new CrossWatch();

  mountVisualizer(player, byId<HTMLCanvasElement>('visualizer'), byId('visual-empty'));

  // ---------------------------------------------------------------- header

  player.on('base', (base) => {
    if (document.activeElement !== sceneName) sceneName.value = base.name;
    // Layers is what every new Scene uses: name only the example instruments.
    tag.textContent = player.isLayers ? '' : player.label;
  });
  sceneName.addEventListener('input', () => player.rename(sceneName.value.trim() || 'My Scene'));
  newMapping.addEventListener('click', () => creator.open());

  // ---------------------------------------------------------------- status

  const renderStatus = (s: BioStatus) => {
    const view = simpleStatus(s);
    status.hidden = !view.message;
    statusText.textContent = view.message ?? '';
    statusAction.hidden = !view.action;
    statusAction.textContent = view.actionLabel;
    statusAction.dataset.action = view.action ?? '';
  };
  statusAction.addEventListener('click', () => {
    const action = statusAction.dataset.action;
    if (action === 'demo') player.connectTo(true);
    else if (action === 'play') player.play();
    else if (action === 'reattach') player.reattach();
  });
  player.on('status', renderStatus);
  renderStatus(player.bio.status);

  // ---------------------------------------------------------------- lines

  /** What an open line shows: the sliders of a signal, the sound of a layer. Null when there is nothing to change. */
  function detail(item: Item, view: Pick<LineView, 'part' | 'cross'>): HTMLElement | null {
    const box = h('div', { class: 'line-detail' });
    const layer = player.isLayers ? layerOptions(player, item) : null;

    // A crossing: the level its signal crosses, and which way.
    const crossing = item.kind === 'event' ? crossOf(item.mapping) : null;
    if (crossing) {
      const controls = crossControls({
        level: crossing.level,
        direction: crossing.direction ?? 'up',
        signal: bodyChoice(crossing.signal)?.label ?? crossing.signal,
        onChange: ({ level, direction }) => player.update(item.id, { level, direction } as Partial<EventMapping>, false),
      });
      view.cross = controls;
      box.append(crossing.signal === 'focus' ? h('p', { class: 'line-note warn', textContent: FOCUS_WARNING }) : '', controls.el);
    }

    if (item.kind === 'signal') {
      const m = item.mapping;
      // One slider, two ends: the part of the signal this mapping uses.
      const partLabelId = nextId('d-part');
      // In a Layers Scene the part is a window: outside it, the layer is silent (outside.ts).
      const part = partSlider(m.inRange ?? [0, 1], 'Part of the signal', (inRange) =>
        player.update(item.id, { inRange, ...(player.isLayers ? OUTSIDE_OFF : {}) } as Partial<Mapping>, false),
      );
      part.el.setAttribute('aria-labelledby', partLabelId);
      view.part = part;

      const smoothId = nextId('d-smooth');
      const smooth = filledRange(h('input', { type: 'range', min: '0', max: '3', step: '0.1', value: String(m.smoothing ?? 0), id: smoothId }));
      const smoothOut = h('output', { class: 'value', attrs: { for: smoothId }, textContent: seconds(m.smoothing ?? 0) });
      smooth.addEventListener('input', () => {
        smoothOut.textContent = seconds(Number(smooth.value));
        player.update(item.id, { smoothing: Number(smooth.value) } as Partial<Mapping>, false);
      });

      const flipId = nextId('d-flip');
      const flip = h('input', { type: 'checkbox', class: 'toggle', id: flipId, checked: !!m.invert, attrs: { role: 'switch' } });
      flip.addEventListener('change', () => player.update(item.id, { invert: flip.checked } as Partial<Mapping>, false));

      box.append(
        m.from === 'focus' ? h('p', { class: 'line-note warn', textContent: FOCUS_WARNING }) : '',
        h('div', { class: 'field' },
          // The part's value ("20% to 90%") sits beside its label, like the other sliders.
          h('div', { class: 'slider-head' }, h('span', { class: 'field-label', id: partLabelId, textContent: 'Part of the signal' }), part.el.querySelector('output')),
          part.el,
        ),
        // Contrast: small changes around where the signal has been lately become bigger.
        contrastSlider(contrastOf(m), (v) => player.update(item.id, contrastPatch(v), false)),
        h('div', { class: 'field' }, h('div', { class: 'slider-head' }, h('label', { htmlFor: smoothId, textContent: 'Smoothing' }), smoothOut), smooth),
        h('div', { class: 'field field-inline' }, h('label', { htmlFor: flipId, textContent: 'Flip: high becomes low' }), flip),
      );
    }
    if (item.kind === 'background') {
      box.append(
        h('p', { class: 'line-note', textContent: BACKGROUND_HINT }),
        volumeSlider(item.mapping.volume, (volume) => player.update(item.id, { volume } as Partial<Background>, false)),
      );
    }
    if (layer) box.append(layer);
    // Own sound per playlist step: the steps this mapping plays in.
    const steps = stepsOf(item.mapping);
    const snap = playlist.snapshot;
    if (snap.playlist || steps) {
      box.append(
        stepChips({
          steps: snap.steps.map((st) => st.name),
          chosen: steps,
          playing: snap.playlist?.stepName ?? null,
          onChange: (next) => player.setSteps(item.id, next),
        }),
      );
    }
    if (!box.childElementCount) return null;
    const listen = player.isLayers ? listenButton(player, item) : null;
    if (listen) box.append(h('div', { class: 'line-foot' }, listen));
    return box;
  }

  function line(item: Item): LineView {
    const name = itemName(item, soundLabels(player));
    const isOpen = open.has(item.id);
    const detailId = nextId('detail');
    const level = h('span', { class: 'line-level', attrs: { 'aria-hidden': 'true' } });
    const title = h('span', { class: 'line-title', textContent: name });
    const view: LineView = { item, el: h('li'), level, part: null, cross: null, title };
    const body = isOpen ? detail(item, view) : null;
    // A line opens only when it has something to change (an example instrument's event has nothing, its crossing has a level).
    // While a playlist plays, or once it names steps, every line has its steps to choose.
    const canOpen =
      item.kind !== 'event' || player.isLayers || isCrossing(item) || Boolean(playlist.snapshot.playlist) || stepsOf(item.mapping) !== null;
    const toggle = canOpen
      ? h('button', { type: 'button', class: 'line-name', attrs: { 'aria-expanded': String(isOpen), 'aria-controls': detailId } }, title)
      : h('span', { class: 'line-name' }, title);
    const mute = h(
      'button',
      {
        type: 'button',
        class: 'icon-button line-action mute',
        title: item.on ? 'Mute' : 'Unmute',
        attrs: { 'aria-pressed': String(!item.on), 'aria-label': `Mute ${name}` },
      },
      speakerIcon(item.on),
    );
    const remove = h(
      'button',
      { type: 'button', class: 'icon-button line-action remove', title: 'Remove', attrs: { 'aria-label': `Remove ${name}` } },
      svg('M7 7l10 10M17 7L7 17'),
    );
    // A small pencil after the name renames the mapping (shown on hover, always on touch screens).
    const rename = h(
      'button',
      { type: 'button', class: 'icon-button line-rename', title: 'Rename', attrs: { 'aria-label': `Rename ${name}` } },
      svg('M5 19h3.5L18 9.5 14.5 6 5 15.5V19z', 'M13 7.5l3.5 3.5'),
    );
    // The empty part of the row opens the line too, like its name.
    const space = h('span', { class: 'line-space', attrs: { 'aria-hidden': 'true' } });
    const row = h('div', { class: 'line-row' }, level, toggle, rename, space, h('span', { class: 'line-actions' }, mute, remove));
    if (body) body.id = detailId;
    view.el = h('li', { class: `line${item.on ? '' : ' muted'}${isOpen ? ' open' : ''}`, attrs: { 'data-id': item.id } }, row, body);

    if (toggle instanceof HTMLButtonElement) {
      toggle.addEventListener('click', () => {
        if (open.has(item.id)) open.delete(item.id);
        else open.add(item.id);
        render();
        // The line was drawn again: keep keyboard focus on its name.
        focusLine(item.id, '.line-name');
      });
    }
    if (toggle instanceof HTMLButtonElement) space.addEventListener('click', () => toggle.click());
    rename.addEventListener('click', () => startRename(item, toggle, [rename, space]));
    mute.addEventListener('click', () => {
      player.setOn(item.id, !item.on);
      focusLine(item.id, '.mute');
    });
    remove.addEventListener('click', () => removeItem(item, name));
    return view;
  }

  /**
   * Rename a mapping in place: its name becomes a text field. Enter or leaving
   * the field keeps the new name, Escape keeps the old one. An empty name (or
   * the made one) goes back to "Calm → Warm pad".
   */
  function startRename(item: Item, nameEl: HTMLElement, hide: HTMLElement[]) {
    const made = madeName(item, soundLabels(player));
    const own = ownName(item.mapping);
    const input = h('input', {
      type: 'text',
      class: 'line-rename-input',
      value: own ?? made,
      placeholder: made,
      maxLength: 60,
      attrs: { 'aria-label': 'Name of this mapping', autocomplete: 'off', enterkeyhint: 'done' },
    });
    nameEl.replaceWith(input);
    for (const el of hide) el.hidden = true;
    input.focus();
    input.select();
    let done = false;
    const finish = (keep: boolean) => {
      if (done) return;
      done = true;
      const text = input.value.trim();
      const next = keep && text && text !== made ? text : keep ? undefined : own;
      if (next !== own) player.update(item.id, { name: next } as unknown as Partial<Mapping>);
      else render();
      focusLine(item.id, '.line-rename');
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
  }

  function focusLine(id: string, part: string) {
    document.querySelector<HTMLElement>(`.line[data-id="${id}"] ${part}`)?.focus({ preventScroll: true });
  }

  function removeItem(item: Item, name: string) {
    const at = player.items.findIndex((i) => i.id === item.id);
    open.delete(item.id);
    const before = player.remove(item.id);
    // Keep keyboard focus in the list: the next line, or New mapping.
    const next = player.items[Math.min(at, player.items.length - 1)];
    if (next) focusLine(next.id, '.mute');
    else newMapping.focus({ preventScroll: true });
    if (before) showUndo(`Removed “${name}”.`, before);
  }

  // ---------------------------------------------------------------- undo

  let undoTimer: ReturnType<typeof setTimeout> | null = null;
  let undoSnapshot: Snapshot | null = null;

  function showUndo(text: string, snapshot: Snapshot) {
    undoSnapshot = snapshot;
    toastText.textContent = text;
    toast.hidden = false;
    if (undoTimer) clearTimeout(undoTimer);
    undoTimer = setTimeout(hideUndo, UNDO_TIME);
  }

  function hideUndo() {
    undoSnapshot = null;
    toast.hidden = true;
  }

  toastUndo.addEventListener('click', () => {
    if (undoSnapshot) player.restore(undoSnapshot);
    hideUndo();
  });

  // ---------------------------------------------------------------- suggestions

  /** Suggestions: a name and Add. At most four, so the list stays short. */
  function suggestionRow(name: string, onAdd: () => void): HTMLLIElement {
    const add = h('button', { type: 'button', class: 'text-button', textContent: 'Add', attrs: { 'aria-label': `Add ${name}` } });
    add.addEventListener('click', onAdd);
    return h('li', { class: 'suggestion' }, h('span', { class: 'suggestion-name', textContent: name }), add);
  }

  function renderSuggestions() {
    suggestionList.replaceChildren();
    if (player.isLayers) {
      for (const s of layerSuggestions(player.items, player.layers, player.library).slice(0, MAX_SUGGESTIONS)) {
        const name = `${bodyChoice(s.mapping.from)?.label ?? s.mapping.from} → ${s.layer.name}`;
        suggestionList.append(suggestionRow(name, () => welcomeItem(player.createLayer(s.kind, s.mapping.from, s.layer, s.mapping as Partial<Mapping>))));
      }
    } else {
      const rec = player.recommended;
      const labels = soundLabels(player);
      for (const s of (rec ? suggestions(rec, player.items) : []).slice(0, MAX_SUGGESTIONS)) {
        suggestionList.append(suggestionRow(itemName(s, labels), () => welcomeItem(player.create(s.kind, s.mapping.from, s.mapping.to))));
      }
    }
    suggestionsH.textContent = 'Suggestions';
    suggestionsBox.hidden = !suggestionList.childElementCount || !player.instrument;
  }

  // ---------------------------------------------------------------- render

  /** Group headings in the list, with their steps (null: every step), to mark the group playing now. */
  let heads: { el: HTMLLIElement; steps: string[] | null }[] = [];

  function render() {
    const items = player.items;
    for (const id of [...open]) if (!items.some((i) => i.id === id)) open.delete(id);
    // A layer's modulations show inside its line, not as lines of their own.
    const shown = items.filter((i) => !(player.isLayers && isModulation(i)));
    watch.keep(items.map((i) => i.id));
    heads = [];
    const snap = playlist.snapshot;
    if (shown.length && groupsShown(shown, Boolean(snap.playlist))) {
      // Own sound per playlist step: the lines under the steps they play in.
      const groups = groupByStep(shown, snap.steps.map((st) => st.name), snap.playlist?.stepName ?? null);
      views = [];
      const els: HTMLElement[] = [];
      for (const g of groups) {
        const head = h('li', { class: 'step-group', attrs: { 'data-key': g.key, 'aria-hidden': 'true' } }, h('span', { class: 'step-group-name', textContent: g.label }));
        heads.push({ el: head, steps: g.steps });
        els.push(head);
        for (const item of g.items) {
          const v = line(item);
          views.push(v);
          els.push(v.el);
        }
      }
      sceneList.replaceChildren(...els);
      markSteps();
    } else {
      views = shown.map(line);
      sceneList.replaceChildren(...views.map((v) => v.el));
    }
    sceneList.classList.toggle('by-step', heads.length > 0);
    sceneEmpty.hidden = items.length > 0;
    renderSuggestions();
  }

  /** Which group plays in the step playing now; lines of the others are silent. */
  function markSteps() {
    const p = playlist.snapshot.playlist;
    // A group of chosen steps is "now" when one of them plays; "Every step" always plays, so it isn't marked.
    for (const head of heads) head.el.classList.toggle('now', Boolean(p && head.steps && namesStep(head.steps, p.stepName)));
    for (const v of views) v.el.classList.toggle('off-step', !playsInStep(v.item.mapping, p));
  }

  // A new playlist (or none) changes the groups and the steps to choose from; a new step, which group plays.
  let playlistKey = '';
  let stepKey = '';
  playlist.onChange((s) => {
    const nextPlaylist = `${s.playlist?.id ?? ''}|${s.steps.map((st) => st.name).join('|')}`;
    const nextStep = `${s.playlist?.step ?? ''}`;
    if (nextPlaylist !== playlistKey) {
      playlistKey = nextPlaylist;
      stepKey = nextStep;
      render();
    } else if (nextStep !== stepKey) {
      stepKey = nextStep;
      markSteps();
    }
  });

  player.on('items', ({ items, structural }) => {
    if (structural) return render();
    // A slider moved: keep the lines (and the slider under the finger), just follow the new values.
    const labels = soundLabels(player);
    for (const v of views) {
      v.item = items.find((i) => i.id === v.item.id) ?? v.item;
      // A crossing's name says its level: "Calm over 70% → Bell".
      if (isCrossing(v.item)) v.title.textContent = itemName(v.item, labels);
    }
  });
  player.on('instrument', (s) => {
    instrumentStatus.dataset.tone = s.error ? 'error' : '';
    instrumentStatus.textContent = s.error ?? (s.loading ? 'Loading the instrument…' : '');
    tag.textContent = player.isLayers ? '' : player.label;
    render();
  });

  player.on('sounds', () => render());

  function welcomeItem(item: Item) {
    const el = document.querySelector<HTMLElement>(`.line[data-id="${item.id}"]`);
    el?.classList.add('fresh');
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el?.querySelector<HTMLElement>('button.line-name, .mute')?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- meters

  /** The soft fill behind a line's name flashes, as its sound plays. */
  function flash(v: LineView) {
    v.level.classList.remove('on');
    void v.level.offsetWidth;
    v.level.classList.add('on');
  }

  const events = BODY_EVENTS.map((e) => e.name);
  let offEvents: (() => void)[] = [];
  const subscribe = () => {
    offEvents.forEach((off) => off());
    const bio = player.bio;
    offEvents = events.map((name) =>
      bio.on(name, (ev) => {
        const delay = Math.max(0, (ev.time - bio.clock()) * 1000);
        setTimeout(() => {
          for (const v of views) {
            if (v.item.kind !== 'event' || v.item.mapping.from !== name) continue;
            flash(v);
          }
        }, delay);
      }),
    );
  };
  subscribe();
  player.on('bio', subscribe);

  let last = 0;
  const sent = new SentPreview();
  const draw = (now: number) => {
    requestAnimationFrame(draw);
    if (now - last < 33) return;
    last = now;
    const bio = player.bio;
    if (!bio.frame) return;
    for (const v of views) {
      if (v.item.kind === 'event') {
        const crossing = crossOf(v.item.mapping);
        if (!crossing) continue;
        const lost = !!bio.lost(sourceOf(crossing.signal));
        const n = lost ? Number.NaN : bio.n(crossing.signal);
        if (watch.step(v.item.id, v.item.mapping, n)) flash(v);
        v.el.classList.toggle('lost', lost);
        v.cross?.setNow(n);
        continue;
      }
      if (v.item.kind === 'background') {
        // A background: its volume, while it plays in this step.
        const b = v.item.mapping;
        v.level.style.transform = `scaleX(${playsInStep(b, playlistOf(bio)) ? b.volume : 0})`;
        continue;
      }
      const m = v.item.mapping;
      const raw = bio.n(m.from);
      // Not in the playlist step playing: its sound is faded out.
      const value = playsInStep(m, playlistOf(bio)) ? sent.value(v.item.id, raw, m) : 0;
      v.level.style.transform = `scaleX(${Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0})`;
      v.el.classList.toggle('lost', !!bio.lost(sourceOf(m.from)));
      v.part?.setNow(raw);
    }
  };
  requestAnimationFrame(draw);

  render();
  return { welcomeItem };
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(...paths: string[]): SVGSVGElement {
  const el = document.createElementNS(SVG_NS, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  for (const d of paths) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    el.append(p);
  }
  return el;
}

/** A speaker; crossed out when muted. */
function speakerIcon(on: boolean): SVGSVGElement {
  const icon = svg('M4 9h4l5-4v14l-5-4H4z', on ? 'M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11' : 'M16 9.5l5 5M21 9.5l-5 5');
  icon.classList.add('speaker');
  return icon;
}
