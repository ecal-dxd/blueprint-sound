// "Part of the signal" as a window: in a Layers Scene a signal mapping fades
// out when the signal leaves its part, instead of holding the nearest end.
import { describe, expect, it } from 'vitest';
import { OUTSIDE_FADE, outsideGain, type Mapping } from 'blueprint-sound';
import { parseLayersScene } from '../src/simple/layers-kit.js';
import { baseOf, itemsFromScene, sceneFromItems } from '../src/simple/items.js';
import { addLayer, newLayersScene } from '../src/simple/layers.js';
import { contrastValue, OUTSIDE_OFF, SentPreview, sentValue } from '../src/simple/outside.js';

const windowed = { from: 'breath', to: 'rain', inRange: [0.2, 0.6], ...OUTSIDE_OFF } as Mapping;
const holding = { from: 'breath', to: 'rain', inRange: [0.2, 0.6] } as Mapping;

describe('part of the signal as a window', () => {
  it('plays inside the part and fades out just past either end', () => {
    expect(sentValue(0.4, windowed)).toBeCloseTo(0.5);
    expect(sentValue(0.6, windowed)).toBeCloseTo(1);
    expect(sentValue(0.6 + OUTSIDE_FADE / 2, windowed)).toBeCloseTo(0.5);
    expect(sentValue(0.9, windowed)).toBe(0);
    expect(outsideGain(windowed, 0.1)).toBe(0);
  });

  it('flipped, it is silent below the part too (not loud)', () => {
    const flipped = { ...windowed, invert: true } as Mapping;
    expect(sentValue(0.2, flipped)).toBeCloseTo(1);
    expect(sentValue(0.05, flipped)).toBe(0);
  });

  it('leaves mappings without the field as they were: the nearest end holds', () => {
    expect(sentValue(0.9, holding)).toBeCloseTo(1);
    expect(outsideGain(holding, 0.9)).toBe(1);
  });

  it('marks a new signal layer as windowed, not an event layer', () => {
    const signal = addLayer([], 'signal', 'breath', { name: 'Rain', sound: { tone: 'pad' }, play: 'hold' } as never).item;
    const event = addLayer([], 'event', 'heartbeat', { name: 'Bell', sound: { tone: 'bell' }, play: 'once' } as never).item;
    expect((signal.mapping as unknown as { outside?: string }).outside).toBe('off');
    expect((event.mapping as unknown as { outside?: string }).outside).toBeUndefined();
  });

  it('keeps the window through Save and Upload', () => {
    const { layers, item } = addLayer([], 'signal', 'breath', { name: 'Rain', sound: { tone: 'pad' }, play: 'hold' } as never);
    const base = { ...baseOf(newLayersScene('Test')), layers } as ReturnType<typeof baseOf>;
    const scene = sceneFromItems(base, [item]);
    const back = itemsFromScene(parseLayersScene(JSON.parse(JSON.stringify(scene))) as never);
    expect((back[0]!.mapping as unknown as { outside?: string }).outside).toBe('off');
  });

  it('previews contrast around the running average, then the window', () => {
    expect(contrastValue(0.5, 0.4, 0)).toBe(0.5);
    expect(contrastValue(0.5, 0.4, 0.5)).toBeCloseTo(0.4 + 0.1 * Math.sqrt(10));
    expect(contrastValue(0.9, 0.4, 1)).toBe(1);
    const preview = new SentPreview();
    const m = { from: 'calm', to: 'rain', contrast: 1 } as unknown as Mapping;
    // The first value is the average: no change yet.
    expect(preview.value('a', 0.5, m, 0)).toBeCloseTo(0.5);
    // A small rise right after is made ten times bigger.
    expect(preview.value('a', 0.52, m, 100)).toBeGreaterThan(0.65);
    // Without contrast, nothing changes.
    expect(preview.value('b', 0.52, { from: 'calm', to: 'rain' } as Mapping, 100)).toBeCloseTo(0.52);
  });
});
