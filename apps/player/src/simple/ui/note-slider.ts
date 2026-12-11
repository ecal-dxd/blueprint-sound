// Layers mode: a thin slider for a layer's note. Far left is the sound's own
// note; then the notes of the Scene's scale, low to high. A note set before
// that is not in the scale keeps its place on the slider.
import { h, nextId } from '../../ui/dom.js';
import { noteName, scaleNotes, type ScaleName } from '../layers-kit.js';

/** The lowest and highest notes offered: two octaves under to two over D4. */
export const NOTE_LOW = 26;
export const NOTE_HIGH = 86;

/** The slider's stops: `undefined` (the sound's own note), then notes from low to high. */
export function noteSteps(key: string | undefined, scale: ScaleName | undefined, current?: number): (number | undefined)[] {
  const notes = scaleNotes(key, scale).filter((n) => n >= NOTE_LOW && n <= NOTE_HIGH);
  if (current !== undefined && !notes.includes(current)) {
    notes.push(current);
    notes.sort((a, b) => a - b);
  }
  return [undefined, ...notes];
}

/** What a stop reads as: "D4", or the label of the sound's own note. */
export function noteLabel(note: number | undefined, own: string): string {
  return note === undefined ? own : noteName(note);
}

export interface NoteSliderOptions {
  key: string | undefined;
  scale: ScaleName | undefined;
  note: number | undefined;
  /** What the far left says: "As recorded" for a file, "Default" for a tone. */
  own: string;
  /** Called once the finger lets go, so the line is not redrawn under it. */
  onChange: (note: number | undefined) => void;
}

export function noteSlider(o: NoteSliderOptions): HTMLElement {
  const steps = noteSteps(o.key, o.scale, o.note);
  const id = nextId('note');
  const at = Math.max(0, steps.indexOf(o.note));
  const out = h('output', { class: 'value', textContent: noteLabel(o.note, o.own), attrs: { for: id } });
  const input = h('input', { type: 'range', class: 'thin', id, min: '0', max: String(steps.length - 1), step: '1', value: String(at) });
  const read = () => steps[Number(input.value)];
  const show = () => {
    const label = noteLabel(read(), o.own);
    out.textContent = label;
    input.setAttribute('aria-valuetext', label);
  };
  show();
  input.addEventListener('input', show);
  input.addEventListener('change', () => o.onChange(read()));
  return h('div', { class: 'field slider-field' }, h('div', { class: 'slider-head' }, h('label', { htmlFor: id, textContent: 'Note' }), out), input);
}
