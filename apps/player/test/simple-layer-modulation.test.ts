// Modulation inside a layer: the Amount slider's ranges, new modulations,
// and how they go with their layer.
import { describe, expect, it } from 'vitest';
import type { Mapping } from 'blueprint-sound';
import { itemsFromScene, sceneFromItems, type Item } from '../src/simple/items.js';
import {
  AMOUNT_DEFAULTS,
  amountOf,
  amountRange,
  amountText,
  isModulation,
  modulationOf,
  modulationsOf,
  newLayersScene,
  newModulation,
  prune,
  pruneModulations,
} from '../src/simple/layers.js';
import { LAYER_PARAMS, type Layer } from '../src/simple/layers-kit.js';

const pad: Layer = { id: 'pad', name: 'Pad', sound: { tone: 'pad' }, play: 'hold' };
const bell: Layer = { id: 'bell', name: 'Bell', sound: { tone: 'bell' }, play: 'once' };
const padLine: Item = { id: 'a', kind: 'signal', mapping: { from: 'calm', to: 'pad', inRange: [0.2, 0.9], smoothing: 1.5 }, on: true };
const bellLine: Item = { id: 'b', kind: 'event', mapping: { from: 'heartbeat', to: 'bell' }, on: true };

describe('a layer’s modulations', () => {
  it('turn one Amount into the part of the parameter they move, and back', () => {
    expect(amountRange('pitch', 1)).toEqual([0.5, 1]);
    expect(amountRange('brightness', 0.7)).toEqual([0.3, 1]);
    expect(amountRange('pan', 0.8)).toEqual([0.1, 0.9]);
    expect(amountRange('space', 0.6)).toEqual([0, 0.6]);
    for (const p of LAYER_PARAMS) for (const a of [0, 0.25, 0.5, 1]) expect(amountOf(p, amountRange(p, a))).toBeCloseTo(a, 2);
    expect(amountText('pitch', 5 / 12)).toBe('+5 semitones');
    expect(amountText('pitch', 0)).toBe('Off');
    expect(amountText('space', 0.6)).toBe('60%');
  });

  it('follow their line’s signal, with its part and smoothing', () => {
    const mod = newModulation('pad', 'brightness', 'calm', padLine.mapping as Mapping);
    expect(mod.mapping).toEqual({ from: 'calm', to: 'pad.brightness', outRange: amountRange('brightness', AMOUNT_DEFAULTS.brightness), inRange: [0.2, 0.9], smoothing: 1.5 });
    expect(modulationOf(mod)).toEqual({ layer: 'pad', param: 'brightness' });
    expect(isModulation(padLine)).toBe(false);
    expect(isModulation(bellLine)).toBe(false);
    // An event line has no signal: the modulation starts on Calm, smoothed a little.
    expect(newModulation('bell', 'pitch', 'calm').mapping).toMatchObject({ from: 'calm', to: 'bell.pitch', smoothing: 0.5 });
  });

  it('go with their layer, and do not keep it alive on their own', () => {
    const mods = [newModulation('pad', 'pan', 'calm', padLine.mapping as Mapping), newModulation('bell', 'space', 'breath')];
    const items = [padLine, bellLine, ...mods];
    expect(modulationsOf(items, 'pad')).toEqual([mods[0]]);
    const left = items.filter((i) => i !== padLine);
    const layers = prune([pad, bell], left);
    expect(layers).toEqual([bell]);
    expect(pruneModulations(left, layers)).toEqual([bellLine, mods[1]]);
  });

  it('are saved as plain mappings and come back from the file', () => {
    const mod = newModulation('pad', 'pitch', 'calm', padLine.mapping as Mapping);
    const base = { ...newLayersScene('Modulated'), layers: [pad] };
    const scene = sceneFromItems(base, [padLine, mod]);
    expect(scene.mappings.map((m) => m.to)).toEqual(['pad', 'pad.pitch']);
    const back = itemsFromScene(scene);
    expect(back.filter(isModulation).map((i) => i.mapping)).toEqual([mod.mapping]);
  });
});
