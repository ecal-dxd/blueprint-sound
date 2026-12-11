import { describe, expect, it } from 'vitest';
import { DERIVED, SIGNALS } from 'blueprint-sound';
import type { InstrumentDefinition, PackManifest, Scene } from 'blueprint-sound';
import { defaultSceneFor } from '../src/logic/scene-edit.js';
import { applyCurve, mapValue } from '../src/logic/mapping-preview.js';
import { formatValue, READABLE } from '../src/logic/signal-info.js';

const scene = (over: Partial<Scene> = {}): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Test',
  instrument: 'mood-pad',
  mappings: [{ from: 'calm', to: 'mood' }],
  events: [],
  ...over,
});

describe('starting Scene', () => {
  it('builds the Drone Pack default scene from its pack when the definition has none', () => {
    const def = {
      id: 'drone-pack',
      defaultScene: scene({ instrument: 'drone-pack', mappings: [], name: 'Drone Pack' }),
    } as unknown as InstrumentDefinition;
    const pack = {
      id: 'drone-starter',
      defaultMappings: [{ from: 'theta', to: 'sub', inRange: [0, 0.9] }],
      oneshots: { 'eda.burst': ['gust-1.wav'] },
    } as unknown as PackManifest;
    const s = defaultSceneFor(def, pack);
    expect(s.mappings).toEqual([{ from: 'theta', to: 'sub', inRange: [0, 0.9] }]);
    expect(s.events).toEqual([{ from: 'eda.burst', to: 'eda.burst' }]);
    expect(s.pack).toBe('drone-starter');
    expect(def.defaultScene.mappings).toEqual([]);
  });
});

describe('mapping preview', () => {
  it('applies in-range, curve, invert and out-range in that order', () => {
    expect(mapValue(0.5, { from: 'calm', to: 'mood' })).toBe(0.5);
    expect(mapValue(0.6, { from: 'calm', to: 'mood', inRange: [0.2, 1] })).toBeCloseTo(0.5);
    expect(mapValue(0.1, { from: 'calm', to: 'mood', inRange: [0.2, 1] })).toBe(0);
    expect(mapValue(0.5, { from: 'calm', to: 'mood', curve: 'exp' })).toBeCloseTo(0.25);
    expect(mapValue(0.25, { from: 'calm', to: 'mood', curve: 'log' })).toBeCloseTo(0.5);
    expect(mapValue(0.5, { from: 'calm', to: 'mood', curve: 'exp', invert: true })).toBeCloseTo(0.75);
    expect(mapValue(1, { from: 'calm', to: 'mood', outRange: [0.2, 0.6] })).toBeCloseTo(0.6);
  });

  it('handles an empty range and missing values', () => {
    expect(mapValue(0.69, { from: 'calm', to: 'mood', inRange: [0.7, 0.7] })).toBe(0);
    expect(mapValue(0.7, { from: 'calm', to: 'mood', inRange: [0.7, 0.7] })).toBe(1);
    expect(mapValue(Number.NaN, { from: 'calm', to: 'mood' })).toBeNaN();
  });

  it('has smoothstep for the S-curve', () => {
    expect(applyCurve(0.5, 'smooth')).toBe(0.5);
    expect(applyCurve(0.25, 'smooth')).toBeCloseTo(0.15625);
  });
});

describe('signal info', () => {
  it('lists every signal and derived value once', () => {
    expect([...READABLE].sort()).toEqual([...SIGNALS, ...DERIVED].sort());
  });

  it('prints values with their units', () => {
    expect(formatValue('bpm', 72.36)).toBe('72 BPM');
    expect(formatValue('eda.tonic', 5.04)).toBe('5.0 µS');
    expect(formatValue('calm', 0.456)).toBe('0.46');
    expect(formatValue('breath.rate', Number.NaN)).toBe('–');
  });
});
