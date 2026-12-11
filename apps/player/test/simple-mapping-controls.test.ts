// The simpler mapping controls: the thin note slider's stops, and the sounds
// a new layer can use (built-in tones and the student's own, not the starter pack).
import { describe, expect, it } from 'vitest';
import { parseScene, type Mapping } from 'blueprint-sound';
import { baseOf, itemName, itemsFromScene, madeName, newScene, ownName, sceneFromItems, type Item } from '../src/simple/items.js';
import { layerSuggestions, pickableChoices } from '../src/simple/layers.js';
import type { LayerSuggestion, SoundChoice, SoundLibrary } from '../src/simple/layers-kit.js';
import { NOTE_HIGH, NOTE_LOW, noteLabel, noteSteps } from '../src/simple/ui/note-slider.js';
import { rateText } from '../src/simple/ui/body-preview.js';
import { contrastLabel, contrastOf, contrastPatch } from '../src/simple/ui/contrast-slider.js';

describe('note slider', () => {
  it('starts with the sound’s own note, then the scale from low to high', () => {
    const steps = noteSteps('D', 'pentatonic');
    expect(steps[0]).toBeUndefined();
    const notes = steps.slice(1) as number[];
    expect(notes.length).toBeGreaterThan(10);
    expect(Math.min(...notes)).toBeGreaterThanOrEqual(NOTE_LOW);
    expect(Math.max(...notes)).toBeLessThanOrEqual(NOTE_HIGH);
    expect([...notes].sort((a, b) => a - b)).toEqual(notes);
    // D pentatonic: D E F# A B.
    expect(notes).toContain(62);
    expect(notes).toContain(64);
    expect(notes).not.toContain(63);
  });

  it('keeps a note set before that is off the scale', () => {
    const steps = noteSteps('D', 'pentatonic', 63);
    expect(steps).toContain(63);
    const notes = steps.slice(1) as number[];
    expect([...notes].sort((a, b) => a - b)).toEqual(notes);
  });

  it('reads as a note name, or as the sound’s own note', () => {
    expect(noteLabel(62, 'Default')).toBe('D4');
    expect(noteLabel(undefined, 'As recorded')).toBe('As recorded');
  });
});

describe('sounds for a new layer', () => {
  const tone: SoundChoice = { sound: { tone: 'bell' }, name: 'Bell', kind: 'tone', group: 'Built-in tones', suits: 'once', builtIn: true };
  const starter: SoundChoice = { sound: { file: 'starter/sub.wav' }, name: 'Sub', kind: 'file', group: 'Starter Drones (built in)', suits: 'hold', builtIn: true };
  const own: SoundChoice = { sound: { file: 'rain.wav' }, name: 'rain', kind: 'file', group: 'Your sounds' };
  const starterSuggestion: LayerSuggestion = { kind: 'signal', mapping: { from: 'theta' }, layer: { name: 'Sub', sound: { file: 'starter/sub.wav' }, play: 'hold' } };
  const ownSuggestion: LayerSuggestion = { kind: 'signal', mapping: { from: 'calm' }, layer: { name: 'rain', sound: { file: 'rain.wav' }, play: 'hold' } };
  const library = {
    choices: () => [starter, own, tone],
    suggestions: () => [starterSuggestion, ownSuggestion],
  } as unknown as SoundLibrary;

  it('offers the built-in tones and the student’s own sounds, not the starter pack', () => {
    expect(pickableChoices(library)).toEqual([own, tone]);
  });

  it('suggests no starter pack sound', () => {
    const list = layerSuggestions([], [], library);
    expect(list).toContain(ownSuggestion);
    expect(list).not.toContain(starterSuggestion);
    expect(list.some((s) => 'tone' in s.layer.sound)).toBe(true);
  });
});

describe('renaming a mapping', () => {
  const labels = { inputs: new Map([['warmth', 'Warmth']]), triggers: new Map<string, string>() };
  const item: Item = { id: 'a', kind: 'signal', mapping: { from: 'calm', to: 'warmth' }, on: true };

  it('uses the name a student gave, or makes one', () => {
    expect(itemName(item, labels)).toBe('Calm → Warmth');
    const named = { ...item, mapping: { ...item.mapping, name: '  Rain on calm ' } } as Item;
    expect(ownName(named.mapping)).toBe('Rain on calm');
    expect(itemName(named, labels)).toBe('Rain on calm');
    expect(madeName(named, labels)).toBe('Calm → Warmth');
    const blank = { ...item, mapping: { ...item.mapping, name: '   ' } } as Item;
    expect(itemName(blank, labels)).toBe('Calm → Warmth');
  });

  it('keeps the name through Save and Upload', () => {
    const named = { ...item, mapping: { ...item.mapping, name: 'Rain on calm' } } as Item;
    const scene = sceneFromItems(baseOf(newScene('heart-breath', 'Test')), [named]);
    const back = itemsFromScene(parseScene(JSON.parse(JSON.stringify(scene))));
    expect(ownName(back[0]!.mapping)).toBe('Rain on calm');
  });
});

describe('live view in New mapping', () => {
  it('says how often an event happened in the last 10 seconds', () => {
    expect(rateText([])).toBe('None in the last 10 seconds');
    expect(rateText([], true)).toBe('None');
    // 12 heartbeats in 10 seconds: 72 a minute.
    const beats = Array.from({ length: 12 }, (_, i) => i * 800);
    expect(rateText(beats)).toBe('About 72 a minute');
    expect(rateText(beats, true)).toBe('72 a minute');
  });
});

describe('contrast', () => {
  it('reads, labels and writes a mapping’s contrast (0 = off, no field)', () => {
    expect(contrastOf({})).toBe(0);
    expect(contrastOf({ contrast: 0.4 })).toBe(0.4);
    expect(contrastOf({ contrast: 3 })).toBe(1);
    expect(contrastLabel(0)).toBe('Off');
    expect(contrastLabel(0.45)).toBe('45%');
    const off = JSON.parse(JSON.stringify({ from: 'calm', to: 'rain', ...contrastPatch(0) }));
    expect('contrast' in off).toBe(false);
  });

  it('keeps it through Save and Upload', () => {
    const item: Item = { id: 'a', kind: 'signal', mapping: { from: 'calm', to: 'mood', ...contrastPatch(0.6) }, on: true };
    const scene = sceneFromItems(baseOf(newScene('heart-breath', 'Test')), [item]);
    const back = itemsFromScene(parseScene(JSON.parse(JSON.stringify(scene))));
    expect(contrastOf(back[0]!.mapping as Mapping)).toBe(0.6);
  });
});
