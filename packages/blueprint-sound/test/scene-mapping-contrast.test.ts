// Mapping.contrast (Martial, 11 Dec 15:33): small changes of a signal become
// audible. The signal's distance from its running average is multiplied by
// 10^contrast before the rest of the mapping.
import { describe, expect, it } from 'vitest';
import { CONTRAST_AVERAGE, contrastGain, contrastValue } from '../src/scene/mapping.js';
import { parseScene, sceneToJSON } from '../src/scene/parse.js';
import { runScene } from '../src/scene/runner.js';
import { FakeBio, fakeInstrument } from './scene-helpers.js';

const scene = (mapping: Record<string, unknown>) => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Contrast',
  instrument: 'heart-breath',
  mappings: [{ from: 'calm', to: 'swell', ...mapping }],
  events: [],
});

describe('contrastValue()', () => {
  it('is off at 0 and multiplies the change by up to ten', () => {
    expect(contrastGain(0)).toBe(1);
    expect(contrastGain(undefined)).toBe(1);
    expect(contrastGain(0.5)).toBeCloseTo(Math.sqrt(10));
    expect(contrastGain(1)).toBe(10);
    expect(contrastValue(0.55, 0.5, 0)).toBe(0.55);
    expect(contrastValue(0.52, 0.5, 1)).toBeCloseTo(0.7);
    expect(contrastValue(0.48, 0.5, 1)).toBeCloseTo(0.3);
  });

  it('stays within 0–1', () => {
    expect(contrastValue(0.6, 0.5, 1)).toBe(1);
    expect(contrastValue(0.4, 0.5, 1)).toBe(0);
  });
});

describe('Contrast in the runner', () => {
  it('makes a small step big at first, then settles back to the real level', () => {
    const inst = fakeInstrument();
    const bio = new FakeBio();
    const runner = runScene(bio, inst, parseScene(scene({ contrast: 1 })));
    for (let i = 0; i < 30 * 30; i++) bio.tick({ calm: 0.5 });
    expect(inst.last.get('swell')).toBeCloseTo(0.5);
    bio.tick({ calm: 0.53 });
    expect(inst.last.get('swell')).toBeGreaterThan(0.75); // about 0.5 + 0.03 × 10
    for (let i = 0; i < 30 * CONTRAST_AVERAGE * 6; i++) bio.tick({ calm: 0.53 });
    expect(inst.last.get('swell')).toBeCloseTo(0.53, 2);
    runner.stop();
  });

  it('uses the average kept while it was off, when turned on live', () => {
    const inst = fakeInstrument();
    const bio = new FakeBio();
    const runner = runScene(bio, inst, parseScene(scene({})));
    for (let i = 0; i < 30 * 30; i++) bio.tick({ calm: 0.5 });
    bio.tick({ calm: 0.52 });
    expect(inst.last.get('swell')).toBeCloseTo(0.52);
    runner.update(parseScene(scene({ contrast: 1 })));
    bio.tick({ calm: 0.52 });
    expect(inst.last.get('swell')).toBeGreaterThan(0.65);
    runner.stop();
  });
});

describe('contrast in Scene files', () => {
  it('is checked, kept and written before smoothing', () => {
    const parsed = parseScene(scene({ smoothing: 1, contrast: 0.4 }));
    expect(parsed.mappings[0]!.contrast).toBe(0.4);
    expect(sceneToJSON(parsed)).toContain('"contrast": 0.4,\n      "smoothing": 1');
    expect(() => parseScene(scene({ contrast: 3 }))).toThrow('Mapping 1: "contrast" must be a number from 0 (off) to 1');
  });
});
