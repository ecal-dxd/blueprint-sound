// "Contrast": one thin slider that makes small changes of a signal bigger,
// around where the signal has been lately. 0 is off. Used in an open line and
// in New mapping.
//
// The field is `contrast` on a signal mapping (0–1). The engine that applies
// it comes from the core thread's pull request; until it lands, the player
// saves the value (parseScene keeps it) and the sound does not change yet.
import type { Mapping } from 'blueprint-sound';
import { h, nextId } from '../../ui/dom.js';
import { filledRange } from './range-fill.js';

/** The Scene field. One place, so a rename in the contract is one line here. */
export const CONTRAST = 'contrast';

export function contrastOf(mapping: unknown): number {
  const v = (mapping as Record<string, unknown> | null)?.[CONTRAST];
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** The patch that sets it: 0 removes the field, so Scenes without contrast stay as they were. */
export function contrastPatch(value: number): Partial<Mapping> {
  return { [CONTRAST]: value > 0 ? value : undefined } as unknown as Partial<Mapping>;
}

/** "Off", "40%". */
export function contrastLabel(value: number): string {
  return value > 0 ? `${Math.round(value * 100)}%` : 'Off';
}

/** A thin filled slider labelled Contrast. `onChange` runs while it moves. */
export function contrastSlider(value: number, onChange: (value: number) => void): HTMLElement {
  const id = nextId('contrast');
  const out = h('output', { class: 'value', textContent: contrastLabel(value), attrs: { for: id } });
  const input = filledRange(h('input', { type: 'range', id, min: '0', max: '1', step: '0.05', value: String(value) }));
  input.setAttribute('aria-valuetext', contrastLabel(value));
  input.addEventListener('input', () => {
    const v = Number(input.value);
    out.textContent = contrastLabel(v);
    input.setAttribute('aria-valuetext', contrastLabel(v));
    onChange(v);
  });
  return h('div', { class: 'field slider-field' }, h('div', { class: 'slider-head' }, h('label', { htmlFor: id, textContent: 'Contrast' }), out), input);
}
