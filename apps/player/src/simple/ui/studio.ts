// The studio: the library of mappings, the Scene area (what plays), the body
// (Presets) and the status line. Every mapping is one line with its name;
// open it to change it.
import { PRESETS } from 'blueprint-sound';
import type { BioStatus, Curve, EventName, Mapping, ReadableName } from 'blueprint-sound';
import { CURVES } from '../../logic/scene-edit.js';
import { mapValue } from '../../logic/mapping-preview.js';
import { FOCUS_WARNING } from '../../logic/signal-info.js';
import { currentPreset, sourceOf } from '../../ui/signals.js';
import { byId, h, nextId, select } from '../../ui/dom.js';
import { BODY_EVENTS, BODY_SIGNALS, familyOf, itemName, suggestions, type Item } from '../items.js';
import { MOOD_LABELS, simpleStatus } from '../mood.js';
import type { SimplePlayer } from '../simple-player.js';
import type { Creator } from './creator.js';
import { enableDrag } from './drag.js';
import { soundLabels } from './labels.js';
import { layerFields } from './layer-detail.js';
import { layerSuggestions } from '../layers.js';

const SIGNAL_OPTIONS = BODY_SIGNALS.map((c) => ({ value: c.name, label: `${c.label} · ${c.hint}` }));
const EVENT_OPTIONS = BODY_EVENTS.map((c) => ({ value: c.name, label: `${c.label} · ${c.hint}` }));

interface LineView {
  item: Item;
  el: HTMLLIElement;
  fill: HTMLElement;
}

export interface Studio {
  /** Point at a new mapping in the library, and say what to do with it. */
  welcomeItem(item: Item): void;
}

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
  const libraryList = byId<HTMLOListElement>('library-list');
  const libraryEmpty = byId('library-empty');
  const sceneList = byId<HTMLOListElement>('scene-list');
  const sceneEmpty = byId('scene-empty');
  const sceneCount = byId('scene-count');
  const sceneZone = byId('scene');
  const libraryZone = byId('library');
  const suggestionsBox = byId('suggestions');
  const suggestionsH = byId('suggestions-h');
  const suggestionList = byId('suggestion-list');
  const instrumentStatus = byId('instrument-status');
  const coach = byId('coach');
  const newMapping = byId<HTMLButtonElement>('new-mapping');

  /** Lines that are open, by item id, so a redraw keeps them open. */
  const open = new Set<string>();
  let views: LineView[] = [];
  let coachFor: string | null = null;
  let everPlaced = false;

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

  function detail(item: Item): HTMLElement {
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

      const [lo, hi] = m.inRange ?? [0, 1];
      const loId = nextId('d-lo');
      const hiId = nextId('d-hi');
      const loIn = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(lo), id: loId });
      const hiIn = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(hi), id: hiId });
      const rangeOut = h('output', { class: 'value', textContent: `${lo.toFixed(2)} – ${hi.toFixed(2)}` });
      const setRange = (end: 0 | 1) => {
        let a = Number(loIn.value);
        let b = Number(hiIn.value);
        if (a > b) {
          if (end === 0) b = a;
          else a = b;
          loIn.value = String(a);
          hiIn.value = String(b);
        }
        rangeOut.textContent = `${a.toFixed(2)} – ${b.toFixed(2)}`;
        player.update(item.id, { inRange: [a, b] } as Partial<Mapping>, false);
      };
      loIn.addEventListener('input', () => setRange(0));
      hiIn.addEventListener('input', () => setRange(1));

      const curveId = nextId('d-curve');
      const curve = select(CURVES.map((c) => ({ value: c.value, label: c.label })), m.curve ?? 'linear', { id: curveId });
      curve.addEventListener('change', () => player.update(item.id, { curve: curve.value as Curve } as Partial<Mapping>, false));

      const flipId = nextId('d-flip');
      const flip = h('input', { type: 'checkbox', id: flipId, checked: !!m.invert });
      flip.addEventListener('change', () => player.update(item.id, { invert: flip.checked } as Partial<Mapping>, false));

      const smoothId = nextId('d-smooth');
      const smooth = h('input', { type: 'range', min: '0', max: '3', step: '0.1', value: String(m.smoothing ?? 0), id: smoothId });
      const smoothOut = h('output', { class: 'value', textContent: `${(m.smoothing ?? 0).toFixed(1)} s` });
      smooth.addEventListener('input', () => {
        smoothOut.textContent = `${Number(smooth.value).toFixed(1)} s`;
        player.update(item.id, { smoothing: Number(smooth.value) } as Partial<Mapping>, false);
      });

      box.append(
        h('div', { class: 'detail-pair' },
          h('div', { class: 'field' }, h('label', { htmlFor: fromId, textContent: 'Body' }), from),
          h('span', { class: 'arrow', attrs: { 'aria-hidden': 'true' }, textContent: '→' }),
          toField,
        ),
        layer?.options ?? '',
        h('p', { class: 'note warn', textContent: FOCUS_WARNING, hidden: m.from !== 'focus' }),
        h('div', { class: 'field' },
          h('span', { class: 'field-label' }, 'Part of the signal to use ', rangeOut),
          h('div', { class: 'range-pair' },
            h('label', { htmlFor: loId, class: 'small-label', textContent: 'From' }), loIn,
            h('label', { htmlFor: hiId, class: 'small-label', textContent: 'To' }), hiIn,
          ),
        ),
        h('div', { class: 'detail-row' },
          h('div', { class: 'field' }, h('label', { htmlFor: curveId, textContent: 'Shape' }), curve),
          h('div', { class: 'field check' }, flip, h('label', { htmlFor: flipId, textContent: 'Flip (high becomes low)' })),
        ),
        h('div', { class: 'field' }, h('span', { class: 'field-label' }, h('label', { htmlFor: smoothId, textContent: 'Smoothing ' }), smoothOut), smooth),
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

    const del = h('button', { type: 'button', class: 'button quiet danger', textContent: 'Delete mapping' });
    del.addEventListener('click', () => {
      open.delete(item.id);
      player.remove(item.id);
    });
    box.append(h('div', { class: 'detail-foot' }, del));
    return box;
  }

  function line(item: Item): LineView {
    const name = itemName(item, soundLabels(player));
    const isOpen = open.has(item.id);
    const detailId = nextId('detail');
    const fill = h('span', { class: 'fill' });
    const toggle = h(
      'button',
      { type: 'button', class: 'line-name', attrs: { 'aria-expanded': String(isOpen), 'aria-controls': detailId } },
      h('span', { class: 'line-title', textContent: name }),
      h('span', { class: 'line-kind', textContent: item.kind === 'signal' ? 'signal' : 'event' }),
    );
    const move = h('button', {
      type: 'button',
      class: `move ${item.inScene ? 'move-out' : 'move-in'}`,
      textContent: item.inScene ? 'Remove' : 'Add',
      attrs: { 'aria-label': item.inScene ? `Take ${name} out of the Scene` : `Add ${name} to the Scene` },
    });
    const grip = h(
      'span',
      { class: 'grip', title: 'Drag', attrs: { 'aria-hidden': 'true' } },
      h('span'), h('span'), h('span'), h('span'), h('span'), h('span'),
    );
    const meter = h('span', { class: `meter ${item.kind === 'event' ? 'meter-event' : ''}`, attrs: { 'aria-hidden': 'true' } }, fill);
    const row = h('div', { class: 'line-row' }, grip, h('span', { class: 'dot', attrs: { 'aria-hidden': 'true', 'data-family': familyOf(item.mapping.from) } }), toggle, meter, move);
    const body = isOpen ? detail(item) : null;
    if (body) body.id = detailId;
    const el = h('li', { class: `line${item.inScene ? ' playing' : ''}${isOpen ? ' open' : ''}`, attrs: { 'data-id': item.id } }, row, body);

    toggle.addEventListener('click', () => {
      if (open.has(item.id)) open.delete(item.id);
      else open.add(item.id);
      render();
      // The line was drawn again: keep keyboard focus on its name.
      document.querySelector<HTMLElement>(`.line[data-id="${item.id}"] .line-name`)?.focus();
    });
    move.addEventListener('click', () => place(item.id, !item.inScene));
    return { item, el, fill };
  }

  function place(id: string, inScene: boolean, before?: string) {
    player.place(id, inScene, before);
    if (inScene) {
      // Placing any mapping is the lesson the coach teaches: it can go.
      everPlaced = true;
      hideCoach();
    }
    // Keep keyboard focus on the moved line.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`.line[data-id="${id}"] .move`)?.focus({ preventScroll: true }));
  }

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
      const add = h('button', { type: 'button', class: 'button small', textContent: 'Create', attrs: { 'aria-label': `Create ${name}` } });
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
      const add = h('button', { type: 'button', class: 'button small', textContent: 'Create', attrs: { 'aria-label': `Create ${name}` } });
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

  function render() {
    const items = player.items;
    for (const id of [...open]) if (!items.some((i) => i.id === id)) open.delete(id);
    views = items.map(line);
    const inLibrary = views.filter((v) => !v.item.inScene);
    const inScene = views.filter((v) => v.item.inScene);
    libraryList.replaceChildren(...inLibrary.map((v) => v.el));
    sceneList.replaceChildren(...inScene.map((v) => v.el));
    libraryEmpty.hidden = items.length > 0;
    libraryEmpty.textContent = 'No mappings yet. Create your first one, or start from a suggestion below.';
    if (items.length && !inLibrary.length) {
      libraryEmpty.hidden = false;
      libraryEmpty.textContent = 'Everything is in the Scene. Create another mapping to add more.';
    }
    sceneEmpty.hidden = inScene.length > 0;
    sceneCount.textContent = inScene.length ? `${inScene.length} playing` : 'silent';
    sceneZone.classList.toggle('has-items', inScene.length > 0);
    if (coachFor && !items.some((i) => i.id === coachFor && !i.inScene)) hideCoach();
    renderSuggestions();
  }

  player.on('items', ({ items, structural }) => {
    if (structural) return render();
    // A slider moved: keep the lines (and the slider under the finger), just follow the new values.
    for (const v of views) v.item = items.find((i) => i.id === v.item.id) ?? v.item;
  });
  player.on('instrument', (s) => {
    instrumentStatus.dataset.tone = s.error ? 'error' : '';
    instrumentStatus.textContent = s.error ?? (s.loading ? 'Loading the instrument…' : '');
    tag.textContent = player.label;
    render();
  });

  player.on('sounds', () => render());

  enableDrag({
    zones: [sceneZone, libraryZone],
    onDrop: (id, zone, before) => place(id, zone === 'scene', before),
  });

  // ---------------------------------------------------------------- coach

  function welcomeItem(item: Item) {
    const el = document.querySelector<HTMLElement>(`.line[data-id="${item.id}"]`);
    el?.classList.add('fresh');
    el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    el?.querySelector<HTMLElement>('.move')?.focus({ preventScroll: true });
    if (everPlaced && player.items.some((i) => i.inScene)) return;
    coachFor = item.id;
    coach.hidden = false;
    coach.textContent = `Drag “${itemName(item, soundLabels(player))}” into the Scene to hear it, or press Add.`;
  }

  function hideCoach() {
    coachFor = null;
    coach.hidden = true;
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
      const sent = mapValue(bio.n(m.from), m);
      v.fill.style.transform = `scaleX(${Number.isFinite(sent) ? Math.min(1, Math.max(0, sent)) : 0})`;
      v.el.classList.toggle('lost', !!bio.lost(sourceOf(m.from)));
    }
  };
  requestAnimationFrame(draw);

  render();
  return { welcomeItem };
}
