// The Simple view's model: items ↔ Scene, silence, suggestions, names, mood and status words.
import { describe, expect, it } from 'vitest';
import { parseScene } from 'blueprint-sound';
import type { BioStatus, Scene } from 'blueprint-sound';
import {
  baseOf,
  createItem,
  hasSound,
  itemName,
  itemsFromScene,
  newScene,
  sceneFromItems,
  suggestedBody,
  suggestedSound,
  suggestions,
  trackedFamilies,
  type Item,
} from '../src/simple/items.js';
import { glide, moodOfState, simpleStatus } from '../src/simple/mood.js';
import { loadSimplePrefs, saveSimplePrefs, SIMPLE_PREFS_KEY } from '../src/simple/simple-player.js';

const moodDefault: Scene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Mood Pad',
  instrument: 'mood-pad',
  mappings: [
    { from: 'calm', to: 'mood', inRange: [0.1, 0.9] },
    { from: 'focus', to: 'brightness', inRange: [0.15, 0.65] },
    { from: 'breath', to: 'swell' },
  ],
  events: [{ from: 'breath.out', to: 'chord' }],
};

const labels = {
  inputs: new Map([
    ['mood', 'Mood'],
    ['swell', 'Swell'],
    ['brightness', 'Brightness'],
    ['density', 'Density'],
  ]),
  triggers: new Map([['chord', 'Next chord']]),
};

const status = (patch: Partial<BioStatus> = {}): BioStatus => ({
  connection: 'live',
  source: 'simdata',
  url: 'ws://127.0.0.1:8081',
  paused: false,
  detached: false,
  lost: {},
  ...patch,
});

describe('items and Scenes', () => {
  it('a new Scene is empty, and an empty Scene is silent', () => {
    const scene = newScene('mood-pad', 'My Scene');
    expect(scene.mappings).toEqual([]);
    expect(scene.events).toEqual([]);
    expect(hasSound(itemsFromScene(scene))).toBe(false);
  });

  it('a new mapping plays at once; a Scene with only muted mappings is silent', () => {
    const item = createItem('signal', 'breath', 'swell');
    expect(item.on).toBe(true);
    expect(hasSound([item])).toBe(true);
    expect(hasSound([{ ...item, on: false }])).toBe(false);
  });

  it('saves muted mappings as switched off, and reads them back muted', () => {
    const items: Item[] = [
      createItem('signal', 'calm', 'mood'),
      { ...createItem('signal', 'breath', 'swell'), on: false },
      createItem('event', 'breath.out', 'chord'),
      { ...createItem('event', 'heartbeat', 'chord'), on: false },
    ];
    const scene = sceneFromItems(baseOf(newScene('mood-pad', 'Test')), items);
    expect(scene.mappings).toEqual([{ from: 'calm', to: 'mood' }, { from: 'breath', to: 'swell', enabled: false }]);
    expect(scene.events).toEqual([{ from: 'breath.out', to: 'chord' }, { from: 'heartbeat', to: 'chord', enabled: false }]);

    // The file format accepts it as it is, and it comes back the same.
    const parsed = parseScene(JSON.parse(JSON.stringify(scene)));
    const back = itemsFromScene(parsed);
    expect(back.map((i) => [i.kind, (i.mapping as { from?: string }).from, i.mapping.to, i.on])).toEqual([
      ['signal', 'calm', 'mood', true],
      ['signal', 'breath', 'swell', false],
      ['event', 'breath.out', 'chord', true],
      ['event', 'heartbeat', 'chord', false],
    ]);
    expect(sceneFromItems(baseOf(parsed), back)).toEqual(scene);
  });

  it('keeps the Scene name, instrument, level and pack', () => {
    const scene: Scene = { ...newScene('drone-pack', 'Drones', 'drone-starter'), volume: 0.5 };
    expect(sceneFromItems(baseOf(scene), [])).toEqual(scene);
  });

  it('names a mapping from body to sound in plain words', () => {
    expect(itemName(createItem('signal', 'calm', 'mood'), labels)).toBe('Calm → Mood');
    expect(itemName(createItem('event', 'breath.out', 'chord'), labels)).toBe('Breath out → Next chord');
    expect(itemName(createItem('signal', 'eda.phasic', 'unknown-input'), labels)).toBe('Skin bursts → unknown-input');
  });

  it('tracks the body families of the mappings that play, not the muted ones', () => {
    const items: Item[] = [
      createItem('signal', 'alpha', 'mood'),
      createItem('event', 'heartbeat', 'chord'),
      { ...createItem('signal', 'eda.phasic', 'swell'), on: false },
    ];
    expect([...trackedFamilies(items)].sort()).toEqual(['brain', 'heart']);
  });
});

describe('suggestions', () => {
  it('come from the instrument default Scene, without what the student already made', () => {
    const made = [createItem('signal', 'calm', 'mood')];
    const left = suggestions(moodDefault, made);
    expect(left.map((s) => `${s.mapping.from}>${s.mapping.to}`)).toEqual(['focus>brightness', 'breath>swell', 'breath.out>chord']);
  });

  it('mark the body parts and sound parts the instrument pairs', () => {
    expect([...suggestedBody(moodDefault, [], 'signal')]).toEqual(['calm', 'focus', 'breath']);
    expect([...suggestedBody(moodDefault, [], 'event')]).toEqual(['breath.out']);
    const inputs = ['mood', 'brightness', 'swell', 'density'];
    expect([...suggestedSound(moodDefault, [], 'signal', 'calm', inputs)]).toEqual(['mood']);
  });

  it('fall back to the sound parts nothing drives yet', () => {
    const inputs = ['mood', 'brightness', 'swell', 'density'];
    const made = [createItem('signal', 'alpha', 'mood')];
    expect([...suggestedSound(moodDefault, made, 'signal', 'beta', inputs)]).toEqual(['brightness', 'swell', 'density']);
  });

  it('a recommended mapping keeps the instrument designer range', () => {
    const item = createItem('signal', 'calm', 'mood', moodDefault);
    expect(item.mapping).toEqual({ from: 'calm', to: 'mood', inRange: [0.1, 0.9] });
    expect(createItem('signal', 'calm', 'swell', moodDefault).mapping).toEqual({ from: 'calm', to: 'swell' });
  });
});

describe('mood', () => {
  it('maps the four Presets and the in-between states', () => {
    expect(moodOfState(0)).toEqual([1, 0, 0, 0]);
    expect(moodOfState(1)).toEqual([0, 1, 0, 0]);
    expect(moodOfState(2)).toEqual([0, 0, 1, 0]);
    expect(moodOfState(3)).toEqual([0, 0, 0, 1]);
    expect(moodOfState(4)).toEqual([0.5, 0.5, 0, 0]);
    expect(moodOfState(15)).toEqual([1, 0, 0, 0]);
    expect(moodOfState(null)).toEqual([1, 0, 0, 0]);
  });

  it('glides toward its target without overshoot', () => {
    let v = 0;
    for (let i = 0; i < 10; i++) v = glide(v, 1, 0.1, 0.5);
    expect(v).toBeGreaterThan(0.8);
    expect(v).toBeLessThan(1);
    expect(glide(Number.NaN, 0.3, 0.1, 1)).toBe(0.3);
  });
});

describe('status in plain words', () => {
  it('is quiet when all is live', () => {
    expect(simpleStatus(status())).toMatchObject({ pillText: 'Live', message: null, lost: false });
  });

  it('offers the demo body when SimData is missing', () => {
    const s = simpleStatus(status({ connection: 'disconnected' }));
    expect(s).toMatchObject({ pill: 'offline', action: 'demo', lost: true });
    expect(s.message).toContain("Can't reach SimData");
  });

  it('offers to play when paused, and to reattach when a sensor is detached (Signal lost)', () => {
    expect(simpleStatus(status({ paused: true }))).toMatchObject({ action: 'play', lost: true });
    const detached = simpleStatus(status({ detached: true, lost: { alpha: 'detached' } }));
    expect(detached).toMatchObject({ action: 'reattach', lost: true });
    expect(detached.message).toContain('fade out');
  });
});

describe('remembered settings', () => {
  it('reads defaults from empty or broken storage', () => {
    expect(loadSimplePrefs(null)).toEqual({ volume: 0.8, demo: false, draft: null });
    const broken = { getItem: () => '{not json', setItem: () => {} };
    expect(loadSimplePrefs(broken)).toEqual({ volume: 0.8, demo: false, draft: null });
  });

  it('round-trips through storage', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const draft = newScene('mood-pad', 'Saved');
    saveSimplePrefs(storage, { volume: 0.4, demo: true, draft });
    expect(store.has(SIMPLE_PREFS_KEY)).toBe(true);
    expect(loadSimplePrefs(storage)).toEqual({ volume: 0.4, demo: true, draft });
  });
});
