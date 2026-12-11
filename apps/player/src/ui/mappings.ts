// The mapping editor: for the current Scene, edit each mapping (signal,
// input, range, curve, invert, on/off) and each event mapping, add and remove
// them. Every change goes to the running instrument at once.
import { EVENTS } from 'blueprint-sound';
import type { Curve, EventName, Mapping, ReadableName, Scene } from 'blueprint-sound';
import type { Player } from '../player.js';
import { mapValue } from '../logic/mapping-preview.js';
import {
  addEventMapping,
  addMapping,
  CURVES,
  removeEventMapping,
  removeMapping,
  setInRange,
  updateEventMapping,
  updateMapping,
} from '../logic/scene-edit.js';
import { eventHint, FOCUS_WARNING, SIGNAL_GROUPS, signalInfo } from '../logic/signal-info.js';
import { byId, h, nextId, select } from './dom.js';
import { sourceOf } from './signals.js';

const SIGNAL_OPTIONS = SIGNAL_GROUPS.flatMap((g) =>
  g.names.map((name) => ({ value: name, label: `${name} · ${signalInfo(name).hint}`, group: g.label })),
);

const EVENT_OPTIONS = EVENTS.map((e) => ({ value: e, label: `${e} · ${eventHint(e)}` }));

interface LiveRow {
  index: number;
  signalFill: HTMLElement;
  window: HTMLElement;
  sendFill: HTMLElement;
  sendValue: HTMLElement;
  el: HTMLElement;
}

const fmt = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : '–');

/** Option label for an instrument input: "swell · Breath swell", or just the name. */
function inputLabel(name: string, label: string): string {
  return label && label.toLowerCase() !== name.toLowerCase() ? `${name} · ${label}` : name;
}

export function mountMappings(player: Player) {
  const mappingList = byId<HTMLOListElement>('mapping-list');
  const eventList = byId<HTMLOListElement>('event-list');
  const addMappingBtn = byId<HTMLButtonElement>('add-mapping');
  const addEventBtn = byId<HTMLButtonElement>('add-event');
  let live: LiveRow[] = [];

  const scene = () => player.scene;
  const commit = (next: Scene, structural = false) => player.setScene(next, structural);

  function inputOptions(current: string) {
    const inputs = player.state.instrument?.inputs ?? [];
    const opts = inputs.map((i) => ({ value: i.name, label: inputLabel(i.name, i.label) }));
    if (current && !inputs.some((i) => i.name === current)) {
      opts.unshift({ value: current, label: `${current} (not on this instrument)` });
    }
    return opts;
  }

  function triggerOptions(current: string) {
    const triggers = player.state.instrument?.triggers ?? [];
    const opts = triggers.map((t) => ({ value: t.name, label: inputLabel(t.name, t.label) }));
    if (current && !triggers.some((t) => t.name === current)) {
      opts.unshift({ value: current, label: `${current} (not on this instrument)` });
    }
    return opts;
  }

  function mappingRow(m: Mapping, index: number): HTMLLIElement {
    const n = index + 1;
    const on = h('input', { type: 'checkbox', checked: m.enabled !== false });
    const signal = select(SIGNAL_OPTIONS, m.from);
    const input = select(inputOptions(m.to), m.to);
    const signalId = nextId('m-signal');
    const inputId = nextId('m-input');
    signal.id = signalId;
    input.id = inputId;

    const [lo, hi] = m.inRange ?? [0, 1];
    const fromRange = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(lo) });
    const toRange = h('input', { type: 'range', min: '0', max: '1', step: '0.01', value: String(hi) });
    const rangeOut = h('output', { class: 'range-out', textContent: `${fmt(lo)} – ${fmt(hi)}` });
    const curve = select(
      CURVES.map((c) => ({ value: c.value, label: c.label })),
      m.curve ?? 'linear',
    );
    const curveId = nextId('m-curve');
    curve.id = curveId;
    const invert = h('input', { type: 'checkbox', checked: !!m.invert });
    const remove = h('button', { type: 'button', class: 'remove', textContent: 'Remove' });

    const focusWarn = h('p', { class: 'note focus-warning', textContent: FOCUS_WARNING, hidden: m.from !== 'focus' });
    const unknown = h('p', { class: 'field-error', hidden: true });

    const signalFill = h('span', { class: 'fill' });
    const window = h('span', { class: 'window' });
    const sendFill = h('span', { class: 'fill' });
    const sendValue = h('span', { class: 'meter-value', textContent: '–' });

    const title = h('span', { class: 'card-title', id: nextId('m-title') });
    const label = () => `Mapping ${n}: ${scene().mappings[index]?.from} to ${scene().mappings[index]?.to}`;
    const setLabels = () => {
      const cur = scene().mappings[index];
      title.textContent = cur ? `${cur.from} → ${cur.to}` : '';
      remove.setAttribute('aria-label', `Remove ${label()}`);
      on.setAttribute('aria-label', `${label()} on`);
      fromRange.setAttribute('aria-label', `${label()}: signal range from`);
      toRange.setAttribute('aria-label', `${label()}: signal range to`);
    };
    const showUnknown = (to: string) => {
      const known = player.state.instrument?.inputs.some((i) => i.name === to) ?? true;
      unknown.hidden = known;
      unknown.textContent = known ? '' : `This instrument has no input "${to}". Choose another input.`;
    };
    const syncRange = () => {
      const [a, b] = scene().mappings[index]?.inRange ?? [0, 1];
      fromRange.value = String(a);
      toRange.value = String(b);
      rangeOut.textContent = `${fmt(a)} – ${fmt(b)}`;
      window.style.left = `${a * 100}%`;
      window.style.width = `${(b - a) * 100}%`;
    };

    on.addEventListener('change', () => {
      commit(updateMapping(scene(), index, { enabled: on.checked }));
      card.classList.toggle('off', !on.checked);
    });
    signal.addEventListener('change', () => {
      commit(updateMapping(scene(), index, { from: signal.value as ReadableName }));
      focusWarn.hidden = signal.value !== 'focus';
      setLabels();
    });
    input.addEventListener('change', () => {
      commit(updateMapping(scene(), index, { to: input.value }));
      showUnknown(input.value);
      setLabels();
    });
    fromRange.addEventListener('input', () => {
      commit(setInRange(scene(), index, 0, Number(fromRange.value)));
      syncRange();
    });
    toRange.addEventListener('input', () => {
      commit(setInRange(scene(), index, 1, Number(toRange.value)));
      syncRange();
    });
    curve.addEventListener('change', () => commit(updateMapping(scene(), index, { curve: curve.value as Curve })));
    invert.addEventListener('change', () => commit(updateMapping(scene(), index, { invert: invert.checked })));
    remove.addEventListener('click', () => {
      commit(removeMapping(scene(), index), true);
      (mappingList.querySelectorAll<HTMLElement>('.remove')[Math.max(0, index - 1)] ?? addMappingBtn).focus();
    });

    const card = h(
      'div',
      { class: `card mapping${m.enabled === false ? ' off' : ''}`, attrs: { role: 'group', 'aria-labelledby': title.id } },
      h(
        'div',
        { class: 'card-head' },
        h('label', { class: 'toggle' }, on, h('span', { textContent: 'On' })),
        title,
        remove,
      ),
      h(
        'div',
        { class: 'route' },
        h('div', { class: 'field' }, h('label', { htmlFor: signalId, textContent: 'Signal' }), signal),
        h('span', { class: 'arrow', attrs: { 'aria-hidden': 'true' }, textContent: '→' }),
        h('div', { class: 'field' }, h('label', { htmlFor: inputId, textContent: 'Input' }), input),
      ),
      focusWarn,
      unknown,
      h(
        'fieldset',
        { class: 'range' },
        h('legend', {}, 'Part of the signal to use ', rangeOut),
        h('div', { class: 'range-pair' }, h('label', {}, h('span', { textContent: 'From' }), fromRange), h('label', {}, h('span', { textContent: 'To' }), toRange)),
      ),
      h(
        'div',
        { class: 'shape' },
        h('div', { class: 'field' }, h('label', { htmlFor: curveId, textContent: 'Curve' }), curve),
        h('label', { class: 'check' }, invert, h('span', { textContent: 'Invert' })),
      ),
      h(
        'div',
        { class: 'meters', attrs: { 'aria-hidden': 'true' } },
        h('span', { class: 'meter-label', textContent: 'Signal' }),
        h('span', { class: 'bar' }, window, signalFill),
        h('span', { class: 'meter-value' }),
        h('span', { class: 'meter-label', textContent: 'Sends' }),
        h('span', { class: 'bar' }, sendFill),
        sendValue,
      ),
    );
    setLabels();
    syncRange();
    showUnknown(m.to);
    live.push({ index, signalFill, window, sendFill, sendValue, el: card });
    return h('li', {}, card);
  }

  function eventRow(e: Scene['events'][number], index: number): HTMLLIElement {
    const n = index + 1;
    const on = h('input', { type: 'checkbox', checked: e.enabled !== false });
    const event = select(EVENT_OPTIONS, e.from);
    const trigger = select(triggerOptions(e.to), e.to);
    const eventId = nextId('e-event');
    const triggerId = nextId('e-trigger');
    event.id = eventId;
    trigger.id = triggerId;
    const remove = h('button', { type: 'button', class: 'remove', textContent: 'Remove' });
    const title = h('span', { class: 'card-title', id: nextId('e-title') });
    const label = () => `Event ${n}: ${scene().events[index]?.from} to ${scene().events[index]?.to}`;
    const setLabels = () => {
      const cur = scene().events[index];
      title.textContent = cur ? `${cur.from} → ${cur.to}` : '';
      remove.setAttribute('aria-label', `Remove ${label()}`);
      on.setAttribute('aria-label', `${label()} on`);
    };
    on.addEventListener('change', () => {
      commit(updateEventMapping(scene(), index, { enabled: on.checked }));
      card.classList.toggle('off', !on.checked);
    });
    event.addEventListener('change', () => {
      commit(updateEventMapping(scene(), index, { from: event.value as EventName }));
      setLabels();
    });
    trigger.addEventListener('change', () => {
      commit(updateEventMapping(scene(), index, { to: trigger.value }));
      setLabels();
    });
    remove.addEventListener('click', () => {
      commit(removeEventMapping(scene(), index), true);
      (eventList.querySelectorAll<HTMLElement>('.remove')[Math.max(0, index - 1)] ?? addEventBtn).focus();
    });
    const card = h(
      'div',
      { class: `card event${e.enabled === false ? ' off' : ''}`, attrs: { role: 'group', 'aria-labelledby': title.id } },
      h(
        'div',
        { class: 'card-head' },
        h('label', { class: 'toggle' }, on, h('span', { textContent: 'On' })),
        title,
        remove,
      ),
      h(
        'div',
        { class: 'route' },
        h('div', { class: 'field' }, h('label', { htmlFor: eventId, textContent: 'Event' }), event),
        h('span', { class: 'arrow', attrs: { 'aria-hidden': 'true' }, textContent: '→' }),
        h('div', { class: 'field' }, h('label', { htmlFor: triggerId, textContent: 'Trigger' }), trigger),
      ),
    );
    setLabels();
    return h('li', {}, card);
  }

  function render() {
    live = [];
    const { instrument, loading } = player.state;
    const s = scene();
    if (!instrument) {
      const text = loading
        ? 'Loading the instrument…'
        : player.audio
          ? 'The instrument is not playing.'
          : 'Start sound to edit the mappings.';
      mappingList.replaceChildren(h('li', { class: 'empty', textContent: text }));
      eventList.replaceChildren();
      addMappingBtn.disabled = true;
      addEventBtn.disabled = true;
      return;
    }
    mappingList.replaceChildren(
      ...(s.mappings.length
        ? s.mappings.map(mappingRow)
        : [h('li', { class: 'empty', textContent: 'No mappings: the instrument holds its default sound.' })]),
    );
    eventList.replaceChildren(
      ...(s.events.length ? s.events.map(eventRow) : [h('li', { class: 'empty', textContent: 'No events.' })]),
    );
    addMappingBtn.disabled = instrument.inputs.length === 0;
    addEventBtn.disabled = instrument.triggers.length === 0;
    addEventBtn.title = instrument.triggers.length ? '' : 'This instrument has no triggers.';
  }

  addMappingBtn.addEventListener('click', () => {
    commit(addMapping(scene(), player.inputs), true);
    mappingList.querySelector<HTMLSelectElement>('li:last-child select')?.focus();
  });
  addEventBtn.addEventListener('click', () => {
    commit(addEventMapping(scene(), player.triggers), true);
    eventList.querySelector<HTMLSelectElement>('li:last-child select')?.focus();
  });

  player.on('scene', ({ structural }) => {
    if (structural) render();
  });
  player.on('instrument', render);
  player.on('audio', render);
  render();

  // Live meters: what each mapping reads and what it sends.
  let lastText = 0;
  const draw = (now: number) => {
    const bio = player.bio;
    const text = now - lastText > 120;
    if (text) lastText = now;
    const mappings = scene().mappings;
    for (const row of live) {
      const m = mappings[row.index];
      if (!m) continue;
      const hasFrame = !!bio.frame;
      const lost = hasFrame && !!bio.lost(sourceOf(m.from));
      const n = hasFrame ? bio.n(m.from) : Number.NaN;
      const out = m.enabled === false ? Number.NaN : mapValue(n, m);
      row.signalFill.style.transform = `scaleX(${Number.isFinite(n) ? n : 0})`;
      row.sendFill.style.transform = `scaleX(${Number.isFinite(out) ? out : 0})`;
      row.el.classList.toggle('lost', lost);
      if (text) {
        row.sendValue.textContent = lost ? 'lost' : fmt(out);
        const sig = row.signalFill.parentElement!.nextElementSibling as HTMLElement;
        sig.textContent = fmt(n);
      }
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}
