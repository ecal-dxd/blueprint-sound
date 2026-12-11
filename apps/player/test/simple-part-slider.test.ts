// @vitest-environment happy-dom
// "Part of the signal to use": one slider with two ends.
import { describe, expect, it } from 'vitest';
import { partSlider } from '../src/simple/ui/part-slider.js';

function move(input: HTMLInputElement, value: number) {
  input.value = String(value);
  input.dispatchEvent(new Event('input'));
}

describe('part slider', () => {
  it('says "All of it" for the whole signal, and the part in percent otherwise', () => {
    const changes: [number, number][] = [];
    const slider = partSlider([0, 1], 'Part', (r) => changes.push(r));
    const [lo, hi] = slider.el.querySelectorAll('input');
    expect(slider.el.querySelector('output')!.textContent).toBe('All of it');
    move(lo!, 0.2);
    move(hi!, 0.9);
    expect(changes.at(-1)).toEqual([0.2, 0.9]);
    expect(slider.el.querySelector('output')!.textContent).toBe('20% to 90%');
  });

  it('never lets the two ends cross', () => {
    const changes: [number, number][] = [];
    const slider = partSlider([0.3, 0.6], 'Part', (r) => changes.push(r));
    const [lo, hi] = slider.el.querySelectorAll('input');
    // The end you move stops at the other one.
    move(lo!, 0.8);
    expect(changes.at(-1)).toEqual([0.6, 0.6]);
    move(lo!, 0.3);
    move(hi!, 0.1);
    expect(changes.at(-1)).toEqual([0.3, 0.3]);
  });

  it('labels both ends for screen readers', () => {
    const slider = partSlider([0, 1], 'Part of the signal to use', () => undefined);
    const labels = [...slider.el.querySelectorAll('input')].map((i) => i.getAttribute('aria-label'));
    expect(labels).toEqual(['Part of the signal to use: start', 'Part of the signal to use: end']);
  });
});
