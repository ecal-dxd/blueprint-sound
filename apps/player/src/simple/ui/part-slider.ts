// "Part of the signal to use": one slider with two ends. Between the ends, the
// signal moves the sound; below the left end the sound stays at its lowest,
// above the right end at its highest. A dot shows where the signal is now.
//
// Two native range inputs share one track, so keyboards, screen readers and
// phones work as with any slider. Only their thumbs take the pointer; a tap on
// the track moves the closer end.
import { h } from '../../ui/dom.js';

export interface PartSlider {
  el: HTMLElement;
  /** Where the signal is now (0–1), or NaN when there is none. */
  setNow(n: number): void;
}

const STEP = 0.01;

export function partSlider(
  range: readonly [number, number],
  label: string,
  onChange: (range: [number, number]) => void,
): PartSlider {
  let [lo, hi] = range;
  const loIn = h('input', { type: 'range', min: '0', max: '1', step: String(STEP), value: String(lo), class: 'part-lo', attrs: { 'aria-label': `${label}: start` } });
  const hiIn = h('input', { type: 'range', min: '0', max: '1', step: String(STEP), value: String(hi), class: 'part-hi', attrs: { 'aria-label': `${label}: end` } });
  const fill = h('span', { class: 'part-fill' });
  const now = h('span', { class: 'part-now', hidden: true });
  const track = h('span', { class: 'part-track' }, fill, now);
  const out = h('output', { class: 'value' });
  const el = h('div', { class: 'part' }, h('div', { class: 'part-slider' }, track, loIn, hiIn), out);

  const draw = () => {
    fill.style.left = `${lo * 100}%`;
    fill.style.right = `${(1 - hi) * 100}%`;
    out.textContent = lo <= 0 && hi >= 1 ? 'All of it' : `${Math.round(lo * 100)}% to ${Math.round(hi * 100)}%`;
    // When the two ends meet, the one that can still move goes on top.
    loIn.classList.toggle('top', lo > 0.5);
  };

  const set = (end: 'lo' | 'hi') => {
    let a = Number(loIn.value);
    let b = Number(hiIn.value);
    if (a > b) {
      if (end === 'lo') a = b;
      else b = a;
      loIn.value = String(a);
      hiIn.value = String(b);
    }
    lo = a;
    hi = b;
    draw();
    onChange([lo, hi]);
  };
  loIn.addEventListener('input', () => set('lo'));
  hiIn.addEventListener('input', () => set('hi'));

  // A tap on the track (not on an end) moves the closer end there.
  el.querySelector('.part-slider')!.addEventListener('pointerdown', (e) => {
    const ev = e as PointerEvent;
    if (ev.target === loIn || ev.target === hiIn) return;
    const box = track.getBoundingClientRect();
    if (!box.width) return;
    const x = Math.min(1, Math.max(0, (ev.clientX - box.left) / box.width));
    const end = Math.abs(x - lo) <= Math.abs(x - hi) ? 'lo' : 'hi';
    const input = end === 'lo' ? loIn : hiIn;
    input.value = String(Math.round(x / STEP) * STEP);
    set(end);
    input.focus();
  });

  draw();
  return {
    el,
    setNow(n: number) {
      now.hidden = !Number.isFinite(n);
      if (!now.hidden) {
        now.style.left = `${Math.min(1, Math.max(0, n)) * 100}%`;
        now.classList.toggle('inside', n >= lo && n <= hi);
      }
    },
  };
}
