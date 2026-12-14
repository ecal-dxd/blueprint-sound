// A crossing's settings (CONTEXT.md: Crossing): the level the signal crosses,
// as one thin slider with the signal now as a dot on it, and which way it has
// to go (Up, Down, Both). Used in New mapping and in an open crossing line.
import type { CrossDirection } from 'blueprint-sound';
import { h, nextId } from '../../ui/dom.js';
import { DIRECTION_LABELS, DIRECTIONS, directionHint, percent } from '../crossing.js';

export interface CrossSetting {
  level: number;
  direction: CrossDirection;
}

export interface CrossControls {
  el: HTMLElement;
  /** Where the signal is now (0–1), or NaN when there is none. */
  setNow(n: number): void;
  /** Move the level from elsewhere (the line on the live trace), without calling onChange. */
  setLevel(level: number): void;
}

export interface CrossControlsOptions extends CrossSetting {
  /** The signal's name, for the hint: "Calm". */
  signal: string;
  /** Runs while the level moves, and when the direction changes. */
  onChange: (setting: CrossSetting) => void;
  /** The class of the hint line: 'creator-hint' in New mapping, 'line-note' in a line. */
  hintClass?: string;
}

export function crossControls(o: CrossControlsOptions): CrossControls {
  let level = o.level;
  let direction = o.direction;

  const id = nextId('level');
  const out = h('output', { class: 'value', attrs: { for: id } });
  const input = h('input', { type: 'range', id, min: '0', max: '1', step: '0.01', value: String(level) });
  const now = h('span', { class: 'part-now', hidden: true });
  const slider = h('div', { class: 'part-slider level-slider' }, h('span', { class: 'part-track' }, now), input);
  const hint = h('p', { class: o.hintClass ?? 'line-note', attrs: { 'aria-live': 'polite' } });

  const labelId = nextId('direction');
  const group = h('div', { class: 'segmented', attrs: { role: 'radiogroup', 'aria-labelledby': labelId } });
  const buttons = DIRECTIONS.map((d) => {
    const b = h('button', { type: 'button', textContent: DIRECTION_LABELS[d], attrs: { role: 'radio', 'aria-checked': String(d === direction) } });
    b.addEventListener('click', () => {
      direction = d;
      show();
      o.onChange({ level, direction });
    });
    group.append(b);
    return b;
  });

  function show() {
    out.textContent = percent(level);
    input.setAttribute('aria-valuetext', percent(level));
    hint.textContent = directionHint(direction, o.signal, level);
    DIRECTIONS.forEach((d, i) => buttons[i]!.setAttribute('aria-checked', String(d === direction)));
  }

  input.addEventListener('input', () => {
    level = Number(input.value);
    show();
    o.onChange({ level, direction });
  });
  show();

  const el = h(
    'div',
    { class: 'cross-controls' },
    h('div', { class: 'field slider-field' }, h('div', { class: 'slider-head' }, h('label', { htmlFor: id, textContent: 'Level' }), out), slider),
    h('div', { class: 'field' }, h('span', { class: 'field-label', id: labelId, textContent: 'Direction' }), group),
    hint,
  );

  return {
    el,
    setNow(n: number) {
      now.hidden = !Number.isFinite(n);
      if (now.hidden) return;
      now.style.left = `${Math.min(1, Math.max(0, n)) * 100}%`;
      // The dot turns live-coloured on the side the sound waits to cross into.
      const past = direction === 'up' ? n >= level : direction === 'down' ? n <= level : false;
      now.classList.toggle('inside', past);
    },
    setLevel(next: number) {
      level = Math.round(Math.min(1, Math.max(0, next)) * 100) / 100;
      input.value = String(level);
      show();
    },
  };
}
