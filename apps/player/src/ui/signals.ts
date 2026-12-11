// Compact live bars for every signal, and pulses for events.
import { PRESETS, stateIdOf } from 'blueprint-sound';
import type { Bio, EventName, ReadableName, SignalName } from 'blueprint-sound';
import type { Player } from '../player.js';
import { eventHint, formatValue, PULSE_EVENTS, SIGNAL_GROUPS, signalInfo } from '../logic/signal-info.js';
import { byId, h } from './dom.js';

/** The signal whose loss a derived value follows. */
export function sourceOf(name: ReadableName): SignalName {
  if (name === 'heart.phase') return 'bpm';
  if (name === 'breath.phase' || name === 'breath.rate') return 'breath';
  return name;
}

interface Row {
  name: ReadableName;
  el: HTMLElement;
  fill: HTMLElement;
  value: HTMLElement;
}

export function mountSignals(player: Player) {
  const list = byId('signal-list');
  const pulses = byId('pulses');
  const stateName = byId('state-name');
  const rows: Row[] = [];

  for (const group of SIGNAL_GROUPS) {
    const ul = h('ul', { class: 'signals' });
    for (const name of group.names) {
      const info = signalInfo(name);
      const fill = h('span', { class: 'fill' });
      const value = h('span', { class: 'sig-value', textContent: '–' });
      const el = h(
        'li',
        { class: `sig${name === 'focus' ? ' sig-focus' : ''}`, attrs: { 'data-name': name } },
        h('span', { class: 'sig-name' }, h('code', { textContent: name }), h('span', { class: 'sig-hint', textContent: info.hint })),
        h('span', { class: 'bar', attrs: { 'aria-hidden': 'true' } }, fill),
        value,
        h('span', { class: 'sig-lost', textContent: 'lost' }),
      );
      if (name === 'focus') el.setAttribute('aria-describedby', 'focus-note');
      rows.push({ name, el, fill, value });
      ul.append(el);
    }
    list.append(h('div', { class: 'sig-group' }, h('h3', { textContent: group.label }), ul));
  }

  const dots = new Map<EventName, HTMLElement>();
  for (const e of PULSE_EVENTS) {
    const dot = h('li', { class: 'pulse', title: eventHint(e) }, h('span', { class: 'dot', attrs: { 'aria-hidden': 'true' } }), h('code', { textContent: e }));
    dots.set(e, dot);
    pulses.append(dot);
  }

  const flash = (dot: HTMLElement) => {
    dot.classList.remove('on');
    void dot.offsetWidth; // restart the animation
    dot.classList.add('on');
  };

  let offEvents: (() => void)[] = [];
  const subscribe = (bio: Bio) => {
    offEvents.forEach((off) => off());
    offEvents = PULSE_EVENTS.map((e) =>
      bio.on(e, (ev) => {
        const dot = dots.get(e)!;
        const delay = Math.max(0, (ev.time - bio.clock()) * 1000);
        if (delay > 1) setTimeout(() => flash(dot), delay);
        else flash(dot);
      }),
    );
  };
  subscribe(player.bio);
  player.on('bio', subscribe);

  let lastText = 0;
  const draw = (now: number) => {
    const bio = player.bio;
    const hasFrame = !!bio.frame;
    const text = now - lastText > 120;
    if (text) lastText = now;
    for (const row of rows) {
      const n = hasFrame ? bio.n(row.name) : 0;
      row.fill.style.transform = `scaleX(${Number.isFinite(n) ? n : 0})`;
      const lost = hasFrame && !!bio.lost(sourceOf(row.name));
      row.el.classList.toggle('lost', lost);
      if (text) row.value.textContent = hasFrame ? formatValue(row.name, bio.value(row.name)) : '–';
    }
    if (text) {
      const frame = bio.frame;
      stateName.textContent = frame ? frame.state : '–';
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

/** The Preset SimData is in now, from its state name, or null (playback, playlists…). */
export function currentPreset(bio: Bio) {
  const frame = bio.frame;
  if (!frame) return null;
  const id = stateIdOf(frame.state);
  return id <= 3 ? PRESETS[id]! : null;
}
