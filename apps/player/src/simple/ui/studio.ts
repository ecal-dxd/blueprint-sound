// The studio: the body (Presets) and the status line on top, then two
// columns. Left, the Scene: create a mapping, and the list of mappings, each
// one line with its name that can be muted or removed right there, or opened
// to change it. Right, the visualizer.
import { PRESETS } from 'blueprint-sound';
import type { BioStatus, Curve, EventName, Mapping, ReadableName } from 'blueprint-sound';
import { CURVES } from '../../logic/scene-edit.js';
import { mapValue } from '../../logic/mapping-preview.js';
import { FOCUS_WARNING } from '../../logic/signal-info.js';
import { currentPreset, sourceOf } from '../../ui/signals.js';
import { byId, h, nextId, select } from '../../ui/dom.js';
import { BODY_EVENTS, BODY_SIGNALS, familyOf, itemName, suggestions, type Item } from '../items.js';
import { MOOD_LABELS, simpleStatus } from '../mood.js';
import type { SimplePlayer, Snapshot } from '../simple-player.js';
import type { Creator } from './creator.js';
import { soundLabels } from './labels.js';
import { layerFields } from './layer-detail.js';
import { partSlider, type PartSlider } from './part-slider.js';
import { mountVisualizer } from './visualizer.js';
import { layerSuggestions } from '../layers.js';

const SIGNAL_OPTIONS = BODY_SIGNALS.map((c) => ({ value: c.name, label: `${c.label} · ${c.hint}` }));
const EVENT_OPTIONS = BODY_EVENTS.map((c) => ({ value: c.name, label: `${c.label} · ${c.hint}` }));

interface LineView {
  item: Item;
  el: HTMLLIElement;
  fill: HTMLElement;
  /** "signal · smoothing 1.0 s", "event · muted". */
  sub: HTMLElement;
  /** The open line's "Part of the signal to use". */
  part: PartSlider | null;
}

export interface Studio {
  /** Point at a mapping just created. */
  welcomeItem(item: Item): void;
}

/** How long "Removed … Undo" stays, in ms. */
const UNDO_TIME = 8000;

export function mountStudio(player: SimplePlayer, creator: Creator, onLeave: () => void): Studio {
  const sceneName = byId<HTMLInputElement>('scene-name');
  const tag = byId('instrument-tag');
  const save = byId<HTMLButtonElement>('save');
  const leave = byId<HTMLButtonElement>('leave');
  const status = byId('status');
  const statusText = byId('status-text');
  const statusAction = byId<HTMLButtonElement>('status-action');
  const presetBox = byId('presets');
  const bodyState = byId('body-state');
  const bodyNote = byId('body-note');
  const sceneList = byId<HTMLOListElement>('scene-list');
  const sceneEmpty = byId('scene-empty');
  const sceneCount = byId('scene-count');
  const sceneZone = byId('scene');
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

  mountVisualizer(player, byId<HTMLCanvasElement>('visualizer'), byId('visual-empty'));

  // ---------------------------------------------------------------- header

  player.on('base', (base) => {
    if (document.activeElement !== sceneName) sceneName.value = base.name;
    tag.textContent = player.label;
  });
  sceneName.addEventListener('input', () => player.rename(sceneName.value.trim() || 'My Scene'));
  save.addEventListener('click', () => {
    player.download().catch((err: unknown) => {
      instrumentStatus.dataset.tone = 'error';
      instrumentStatus.textContent = `The Scene could not be saved: ${err instanceof Error ? err.message : String(err)}`;
    });
  });
  leave.addEventListener('click', () => {
    player.close();
    onLeave();
  });
  newMapping.addEventListener('click', () => creator.open());

  // ---------------------------------------------------------------- status

  const renderStatus = (s: BioStatus) => {
    const view = simpleStatus(s);
    status.hidden = !view.message;
    statusText.textContent = view.message ?? '';
    statusAction.hidden = !view.action;
    statusAction.textContent = view.actionLabel;
    statusAction.dataset.action = view.action ?? '';
    const demo = s.source === 'demo';
    bodyNote.textContent = demo
      ? 'These change the demo body inside this page.'
      : 'These change SimData itself, for every page and phone connected to it.';
    for (const b of presetBox.querySelectorAll('button')) b.disabled = s.connection !== 'live';
  };
  statusAction.addEventListener('click', () => {
    const action = statusAction.dataset.action;
    if (action === 'demo') player.connectTo(true);
    else if (action === 'play') player.play();
    else if (action === 'reattach') player.reattach();
  });
  player.on('status', renderStatus);
  renderStatus(player.bio.status);

  // ---------------------------------------------------------------- body

  const presetButtons = PRESETS.map((preset) => {
    const b = h('button', { type: 'button', class: 'preset', attrs: { 'aria-pressed': 'false', 'data-preset': preset } }, h('span', { class: 'preset-dot', attrs: { 'aria-hidden': 'true' } }), MOOD_LABELS[preset]);
    b.addEventListener('click', () => player.setPreset(preset));
    presetBox.append(b);
    return { preset, b };
  });

  setInterval(() => {
    const active = currentPreset(player.bio);
    for (const { preset, b } of presetButtons) b.setAttribute('aria-pressed', String(preset === active));
    const frame = player.bio.frame;
    bodyState.textContent = frame ? `Now: ${frame.state}` : '';
  }, 300);

  // ---------------------------------------------------------------- lines

  function subText(item: Item): string {
    const parts: string[] = [item.kind];
    if (item.kind === 'signal' && item.mapping.smoothing) parts.push(`smoothing ${item.mapping.smoothing.toFixed(1)} s`);
    if (!item.on) parts.push('muted');
    return parts.join(' · ');
  }

  function detail(item: Item, view: Pick<LineView, 'part'>): HTMLElement {
    const box = h('div', { class: 'line-detail' });
    const labels = soundLabels(player);
    const inst = player.instrument;
    const fromId = nextId('d-from');
    const toId = nextId('d-to');

    if (item.kind === 'signal') {
      const m = item.mapping;
      const from = select(SIGNAL_OPTIONS, m.from, { id: fromId });
      from.addEventListener('change', () => player.update(item.id, { from: from.value as ReadableName }));
      const layer = player.isLayers ? layerFields(player, item, toId) : null;
      let toField: HTMLElement;
      if (layer) {
        toField = layer.sound;
      } else {
        const inputs = (inst?.inputs ?? []).map((i) => ({ value: i.name, label: labels.inputs.get(i.name) ?? i.name }));
        if (!inputs.some((i) => i.value === m.to)) inputs.unshift({ value: m.to, label: `${m.to} (not on this instrument)` });
        const to = select(inputs, m.to, { id: toId });
        to.addEventListener('change', () => player.update(item.id, { to: to.value }));
        toField = h('div', { class: 'field' }, h('label', { htmlFor: toId, textContent: 'Sound' }), to);
      }

      // One slider, two ends: the part of the signal this mapping uses.
      const partLabelId = nextId('d-part');
      const part = partSlider(m.inRange ?? [0, 1], 'Part of the signal to use', (inRange) =>
        player.update(item.id, { inRange } as Partial<Mapping>, false),
      );
      part.el.setAttribute('aria-labelledby', partLabelId);
      view.part = part;

      const smoothId = nextId('d-smooth');
      const smooth = h('input', { type: 'range', min: '0', max: '3', step: '0.1', value: String(m.smoothing ?? 0), id: smoothId });
      const smoothOut = h('output', { class: 'value', attrs: { for: smoothId }, textContent: `${(m.smoothing ?? 0).toFixed(1)} s` });
      smooth.addEventListener('input', () => {
        smoothOut.textContent = `${Number(smooth.value).toFixed(1)} s`;
        player.update(item.id, { smoothing: Number(smooth.value) } as Partial<Mapping>, false);
      });

      const curveId = nextId('d-curve');
      const curve = select(CURVES.map((c) => ({ value: c.value, label: c.label })), m.curve ?? 'linear', { id: curveId });
      curve.addEventListener('change', () => player.update(item.id, { curve: curve.value as Curve } as Partial<Mapping>, false));

      const flipId = nextId('d-flip');
      const flip = h('input', { type: 'checkbox', id: flipId, checked: !!m.invert });
      flip.addEventListener('change', () => player.update(item.id, { invert: flip.checked } as Partial<Mapping>, false));

      box.append(
        h('div', { class: 'detail-pair' },
          h('div', { class: 'field' }, h('label', { htmlFor: fromId, textContent: 'Body' }), from),
          h('span', { class: 'arrow', attrs: { 'aria-hidden': 'true' }, textContent: '→' }),
          toField,
        ),
        layer?.options ?? '',
        h('p', { class: 'note warn', textContent: FOCUS_WARNING, hidden: m.from !== 'focus' }),
        h('div', { class: 'follow' },
          h('div', { class: 'field' },
            h('span', { class: 'field-label', id: partLabelId, textContent: 'Part of the signal to use' }),
            part.el,
            h('p', { class: 'field-hint', textContent: 'Drag the two ends. Below the first, the sound stays at its lowest; above the second, at its highest. The dot is the body now.' }),
          ),
          h('div', { class: 'field' },
            h('span', { class: 'field-label' }, h('label', { htmlFor: smoothId, textContent: 'Smoothing of this mapping ' }), smoothOut),
            smooth,
            h('p', { class: 'field-hint', textContent: '0 s follows every change at once. More seconds: slower, softer changes.' }),
          ),
          h('div', { class: 'detail-row' },
            h('div', { class: 'field' }, h('label', { htmlFor: curveId, textContent: 'Shape' }), curve),
            h('div', { class: 'field check' }, flip, h('label', { htmlFor: flipId, textContent: 'Flip (high becomes low)' })),
          ),
        ),
      );
    } else {
      const m = item.mapping;
      const from = select(EVENT_OPTIONS, m.from, { id: fromId });
      from.addEventListener('change', () => player.update(item.id, { from: from.value as EventName }));
      const layer = player.isLayers ? layerFields(player, item, toId) : null;
      let toField: HTMLElement;
      if (layer) {
        toField = layer.sound;
      } else {
        const triggers = (inst?.triggers ?? []).map((t) => ({ value: t.name, label: labels.triggers.get(t.name) ?? t.name }));
        if (!triggers.some((t) => t.value === m.to)) triggers.unshift({ value: m.to, label: `${m.to} (not on this instrument)` });
        const to = select(triggers, m.to, { id: toId });
        to.addEventListener('change', () => player.update(item.id, { to: to.value }));
        toField = h('div', { class: 'field' }, h('label', { htmlFor: toId, textContent: 'Plays' }), to);
      }
      box.append(
        h('div', { class: 'detail-pair' },
          h('div', { class: 'field' }, h('label', { htmlFor: fromId, textContent: 'Body event' }), from),
          h('span', { class: 'arrow', attrs: { 'aria-hidden': 'true' }, textContent: '→' }),
          toField,
        ),
        layer?.options ?? '',
      );
    }
    return box;
  }

  function line(item: Item): LineView {
    const name = itemName(item, soundLabels(player));
    const isOpen = open.has(item.id);
    const detailId = nextId('detail');
    const fill = h('span', { class: 'fill' });
    const sub = h('span', { class: 'line-kind', textContent: subText(item) });
    const toggle = h(
      'button',
      { type: 'button', class: 'line-name', attrs: { 'aria-expanded': String(isOpen), 'aria-controls': detailId } },
      h('span', { class: 'line-title', textContent: name }),
      sub,
    );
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
      svg('M6 6l12 12M18 6L6 18'),
    );
    const meter = h('span', { class: `meter ${item.kind === 'event' ? 'meter-event' : ''}`, attrs: { 'aria-hidden': 'true' } }, fill);
    const row = h(
      'div',
      { class: 'line-row' },
      h('span', { class: 'dot', attrs: { 'aria-hidden': 'true', 'data-family': familyOf(item.mapping.from) } }),
      toggle,
      meter,
      h('span', { class: 'line-actions' }, mute, remove),
    );
    const view: LineView = { item, el: h('li'), fill, sub, part: null };
    const body = isOpen ? detail(item, view) : null;
    if (body) body.id = detailId;
    view.el = h('li', { class: `line${item.on ? '' : ' muted'}${isOpen ? ' open' : ''}`, attrs: { 'data-id': item.id } }, row, body);

    toggle.addEventListener('click', () => {
      if (open.has(item.id)) open.delete(item.id);
      else open.add(item.id);
      render();
      // The line was drawn again: keep keyboard focus on its name.
      focusLine(item.id, '.line-name');
    });
    mute.addEventListener('click', () => {
      player.setOn(item.id, !item.on);
      focusLine(item.id, '.mute');
    });
    remove.addEventListener('click', () => removeItem(item, name));
    return view;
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
    if (next) focusLine(next.id, '.line-name');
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

  function renderLayerSuggestions() {
    const list = layerSuggestions(player.items, player.layers, player.library).slice(0, 6);
    suggestionsBox.hidden = !list.length || !player.instrument;
    if (suggestionsBox.hidden) return;
    suggestionsH.textContent = 'Suggested layers';
    suggestionList.replaceChildren();
    for (const s of list) {
      const from = BODY_SIGNALS.find((c) => c.name === s.mapping.from) ?? BODY_EVENTS.find((c) => c.name === s.mapping.from);
      const name = `${from?.label ?? s.mapping.from} → ${s.layer.name}`;
      const why = s.layer.play === 'hold' ? `${from?.label ?? s.mapping.from} sets how loud it is.` : `Plays on each ${(from?.label ?? s.mapping.from).toLowerCase()}.`;
      const add = h('button', { type: 'button', class: 'button small', textContent: 'Add', attrs: { 'aria-label': `Add ${name}` } });
      add.addEventListener('click', () => {
        const item = player.createLayer(s.kind, s.mapping.from, s.layer, s.mapping as Partial<Mapping>);
        welcomeItem(item);
      });
      suggestionList.append(
        h('li', { class: 'suggestion' },
          h('span', { class: 'dot', attrs: { 'aria-hidden': 'true', 'data-family': familyOf(s.mapping.from) } }),
          h('span', { class: 'suggestion-text' }, h('span', { class: 'suggestion-name', textContent: name }), h('span', { class: 'suggestion-why', textContent: why })),
          add,
        ),
      );
    }
  }

  function renderSuggestions() {
    if (player.isLayers) return renderLayerSuggestions();
    const rec = player.recommended;
    const list = rec ? suggestions(rec, player.items) : [];
    suggestionsBox.hidden = !list.length || !player.instrument;
    if (suggestionsBox.hidden) return;
    suggestionsH.textContent = `Suggested for ${player.definition?.label ?? 'this instrument'}`;
    suggestionList.replaceChildren();
    const labels = soundLabels(player);
    const inst = player.instrument;
    for (const s of list) {
      const name = itemName(s, labels);
      const target = s.kind === 'signal' ? inst?.inputs.find((i) => i.name === s.mapping.to) : inst?.triggers.find((t) => t.name === s.mapping.to);
      const add = h('button', { type: 'button', class: 'button small', textContent: 'Add', attrs: { 'aria-label': `Add ${name}` } });
      add.addEventListener('click', () => {
        const item = player.create(s.kind, s.mapping.from, s.mapping.to);
        welcomeItem(item);
      });
      suggestionList.append(
        h('li', { class: 'suggestion' },
          h('span', { class: 'dot', attrs: { 'aria-hidden': 'true', 'data-family': familyOf(s.mapping.from) } }),
          h('span', { class: 'suggestion-text' }, h('span', { class: 'suggestion-name', textContent: name }), target?.description ? h('span', { class: 'suggestion-why', textContent: target.description }) : null),
          add,
        ),
      );
    }
  }

  // ---------------------------------------------------------------- render

  function render() {
    const items = player.items;
    for (const id of [...open]) if (!items.some((i) => i.id === id)) open.delete(id);
    views = items.map(line);
    sceneList.replaceChildren(...views.map((v) => v.el));
    const playing = items.filter((i) => i.on).length;
    const muted = items.length - playing;
    sceneEmpty.hidden = items.length > 0;
    sceneCount.textContent = playing ? `${playing} playing${muted ? ` · ${muted} muted` : ''}` : 'silent';
    sceneZone.classList.toggle('has-items', playing > 0);
    renderSuggestions();
  }

  player.on('items', ({ items, structural }) => {
    if (structural) return render();
    // A slider moved: keep the lines (and the slider under the finger), just follow the new values.
    for (const v of views) {
      v.item = items.find((i) => i.id === v.item.id) ?? v.item;
      v.sub.textContent = subText(v.item);
    }
  });
  player.on('instrument', (s) => {
    instrumentStatus.dataset.tone = s.error ? 'error' : '';
    instrumentStatus.textContent = s.error ?? (s.loading ? 'Loading the instrument…' : '');
    tag.textContent = player.label;
    render();
  });

  player.on('sounds', () => render());

  function welcomeItem(item: Item) {
    const el = document.querySelector<HTMLElement>(`.line[data-id="${item.id}"]`);
    el?.classList.add('fresh');
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el?.querySelector<HTMLElement>('.line-name')?.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------------- meters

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
            v.fill.classList.remove('on');
            void v.fill.offsetWidth;
            v.fill.classList.add('on');
          }
        }, delay);
      }),
    );
  };
  subscribe();
  player.on('bio', subscribe);

  let last = 0;
  const draw = (now: number) => {
    requestAnimationFrame(draw);
    if (now - last < 33) return;
    last = now;
    const bio = player.bio;
    if (!bio.frame) return;
    for (const v of views) {
      if (v.item.kind !== 'signal') continue;
      const m = v.item.mapping;
      const raw = bio.n(m.from);
      const sent = mapValue(raw, m);
      v.fill.style.transform = `scaleX(${Number.isFinite(sent) ? Math.min(1, Math.max(0, sent)) : 0})`;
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
