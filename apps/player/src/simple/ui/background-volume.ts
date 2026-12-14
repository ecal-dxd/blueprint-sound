// A background's "Volume": one thin slider, 0 to 100%. Used in an open line
// and in New mapping. The field is `volume` on the Scene's background (0–1).
import { h, nextId } from '../../ui/dom.js';
import { filledRange } from './range-fill.js';

/** What a background is, in a line and in New mapping. */
export const BACKGROUND_HINT = 'A sound that plays on its own, whatever the body does.';

/** "60%". */
export const volumeLabel = (value: number): string => `${Math.round(value * 100)}%`;

/** A thin filled slider labelled Volume. `onChange` runs while it moves. */
export function volumeSlider(value: number, onChange: (value: number) => void): HTMLElement {
  const id = nextId('volume');
  const out = h('output', { class: 'value', textContent: volumeLabel(value), attrs: { for: id } });
  const input = filledRange(h('input', { type: 'range', id, min: '0', max: '1', step: '0.01', value: String(value) }));
  input.setAttribute('aria-valuetext', volumeLabel(value));
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = volumeLabel(v);
    input.setAttribute('aria-valuetext', volumeLabel(v));
    onChange(v);
  });
  return h('div', { class: 'field slider-field' }, h('div', { class: 'slider-head' }, h('label', { htmlFor: id, textContent: 'Volume' }), out), input);
}
