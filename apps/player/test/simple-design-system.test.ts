// @vitest-environment happy-dom
// The light design system: tokens, components and the thin slider's fill.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { filledRange, syncRangeFill } from '../src/simple/ui/range-fill.js';

const here = dirname(fileURLToPath(import.meta.url));
const read = (file: string) => readFileSync(join(here, '../src/simple', file), 'utf8');

function range(min: number, max: number, value: number): HTMLInputElement {
  const input = document.createElement('input');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = 'any';
  input.value = String(value);
  return input;
}

describe('thin slider fill', () => {
  it('puts the dark line where the value is', () => {
    const input = range(0, 1, 0.25);
    syncRangeFill(input);
    expect(input.style.getPropertyValue('--fill')).toBe('25.00%');
  });

  it('works for any min and max, and stays between 0% and 100%', () => {
    const input = range(-10, 10, 5);
    syncRangeFill(input);
    expect(input.style.getPropertyValue('--fill')).toBe('75.00%');
    const flat = range(3, 3, 3);
    syncRangeFill(flat);
    expect(flat.style.getPropertyValue('--fill')).toBe('0.00%');
  });

  it('follows people moving a .filled range, and leaves the others alone', () => {
    const filled = filledRange(range(0, 100, 10));
    const plain = range(0, 100, 10);
    document.body.append(filled, plain);
    expect(filled.classList.contains('filled')).toBe(true);
    filled.value = '60';
    filled.dispatchEvent(new Event('input', { bubbles: true }));
    plain.value = '60';
    plain.dispatchEvent(new Event('input', { bubbles: true }));
    expect(filled.style.getPropertyValue('--fill')).toBe('60.00%');
    expect(plain.style.getPropertyValue('--fill')).toBe('');
  });
});

describe('light identity', () => {
  const tokens = read('tokens.css');
  const components = read('components.css');
  const simple = read('simple.css');

  it('is light only: white page, grey tiles, no dark theme', () => {
    expect(tokens).toMatch(/color-scheme:\s*light;/);
    expect(tokens).toMatch(/--bg:\s*var\(--white\)/);
    expect(tokens).toMatch(/--surface:\s*var\(--ghost\)/);
    for (const css of [tokens, components, simple]) expect(css).not.toContain('prefers-color-scheme: dark');
  });

  it('keeps the space between tiles at 0.5rem', () => {
    expect(tokens).toMatch(/--gap:\s*0\.5rem/);
  });

  it('rounds tiles at 20px, in every browser', () => {
    expect(tokens).toMatch(/--radius-squircle:\s*20px/);
    expect(tokens).not.toContain('@supports');
  });

  it('draws no borders in the base components', () => {
    const borders = components.match(/border(-[a-z]+)?:[^;]*;/g) ?? [];
    expect(borders.filter((b) => !/^border-radius|:\s*(0|none);$/.test(b))).toEqual([]);
  });

  it('simple.css builds on the tokens and components', () => {
    expect(simple.indexOf("@import './tokens.css';")).toBeGreaterThan(-1);
    expect(simple.indexOf("@import './components.css';")).toBeGreaterThan(-1);
    // @import only works before every other rule.
    const firstRule = simple.search(/^[^/@\s][^{]*\{/m);
    expect(simple.indexOf('@import')).toBeLessThan(firstRule);
  });
});
