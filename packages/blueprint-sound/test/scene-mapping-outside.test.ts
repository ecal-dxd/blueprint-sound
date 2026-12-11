// Mapping.outside (PR 24's contract change request): with 'off', a mapping is
// silent outside its part of the signal instead of holding the nearest end.
import { describe, expect, it } from 'vitest';
import type { Mapping } from '../src/contracts.js';
import { mapValue, OUTSIDE_FADE, outsideGain } from '../src/scene/mapping.js';
import { parseScene, sceneToJSON } from '../src/scene/parse.js';
import { runScene } from '../src/scene/runner.js';
import { FakeBio, fakeInstrument } from './scene-helpers.js';

const part: Mapping = { from: 'breath', to: 'swell', inRange: [0.2, 0.6] };
const off: Mapping = { ...part, outside: 'off' };

const scene = (mapping: Record<string, unknown>) => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Window',
  instrument: 'heart-breath',
  mappings: [mapping],
  events: [],
});

describe('outside: off', () => {
  it('follows the signal inside its part, the same as hold', () => {
    for (const n of [0.2, 0.3, 0.45, 0.6]) expect(mapValue(off, n)).toBeCloseTo(mapValue(part, n));
  });

  it('fades out just past either end, where hold keeps the nearest end', () => {
    expect(mapValue(part, 0.9)).toBe(1);
    expect(mapValue(off, 0.6 + OUTSIDE_FADE / 2)).toBeCloseTo(0.5);
    expect(mapValue(off, 0.9)).toBe(0);
    expect(mapValue(off, 0.2 - OUTSIDE_FADE / 2)).toBeCloseTo(0);
    expect(mapValue(off, 0.05)).toBe(0);
  });

  it('fades to the low end of outRange, also when inverted', () => {
    const ranged: Mapping = { ...off, outRange: [0.1, 0.9] };
    expect(mapValue(ranged, 0.95)).toBeCloseTo(0.1);
    const flipped: Mapping = { ...off, invert: true };
    expect(mapValue({ ...flipped, outside: 'hold' }, 0.05)).toBe(1);
    expect(mapValue(flipped, 0.05)).toBe(0);
    expect(mapValue(flipped, 0.2)).toBeCloseTo(1);
  });

  it('leaves mappings without the field as they were', () => {
    expect(outsideGain(part, 0.95)).toBe(1);
    expect(outsideGain({ ...part, outside: 'hold' }, 0.95)).toBe(1);
    expect(outsideGain(off, Number.NaN)).toBe(1);
  });

  it('is what the runner sends', () => {
    const inst = fakeInstrument();
    const bio = new FakeBio();
    const runner = runScene(bio, inst, parseScene(scene(off as unknown as Record<string, unknown>)));
    bio.tick({ breath: 0.4 });
    expect(inst.last.get('swell')).toBeCloseTo(0.5);
    bio.tick({ breath: 0.9 });
    expect(inst.last.get('swell')).toBe(0);
    runner.stop();
  });
});

describe('outside in Scene files', () => {
  it('is checked, kept and written after inRange', () => {
    const parsed = parseScene(scene({ outside: 'off', from: 'breath', to: 'swell', inRange: [0.2, 0.6] }));
    expect(parsed.mappings[0]!.outside).toBe('off');
    expect(sceneToJSON(parsed)).toContain('"inRange": [0.2, 0.6],\n      "outside": "off"');
  });

  it('says what to write instead of a wrong value', () => {
    expect(() => parseScene(scene({ from: 'breath', to: 'swell', outside: 'of' }))).toThrow(
      `Mapping 1: "outside" is 'of', which is not an option. Did you mean 'off'? Options are: hold, off.`,
    );
  });
});
