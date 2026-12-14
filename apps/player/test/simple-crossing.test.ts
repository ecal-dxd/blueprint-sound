// @vitest-environment happy-dom
// Crossings in the player: an event mapping from a signal and a level, made
// in New mapping (Crossing), named "Calm over 70% → Bell", saved in the Scene,
// with its level and direction in an open line.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseScene } from 'blueprint-sound';
import type { EventMapping } from 'blueprint-sound';
import { baseOf, createItem, itemName, itemsFromScene, newScene, samePair, sceneFromItems, type Item } from '../src/simple/items.js';
import { addLayer, newLayersScene } from '../src/simple/layers.js';
import { CrossWatch, crossingsIn, crossWords, directionHint, isCrossing, percent, startLevel } from '../src/simple/crossing.js';
import { crossControls } from '../src/simple/ui/cross-controls.js';
import { mountCreator } from '../src/simple/ui/creator.js';
import type { SimplePlayer } from '../src/simple/simple-player.js';
import type { Sounds } from '../src/simple/ui/sounds.js';
import type { PlaylistControl } from '../src/simple/playlist.js';

const labels = { inputs: new Map<string, string>(), triggers: new Map([['beat', 'Beat']]) };

describe('crossing words and levels', () => {
  it('names a crossing by its signal, direction and level', () => {
    expect(crossWords({ level: 0.7 })).toBe('over 70%');
    expect(crossWords({ level: 0.25, direction: 'down' })).toBe('under 25%');
    expect(crossWords({ level: 0.5, direction: 'both' })).toBe('crosses 50%');
    expect(percent(1.2)).toBe('100%');
    expect(directionHint('down', 'Calm', 0.3)).toBe('Plays each time Calm falls past 30%.');
  });

  it('starts the level in the middle of where the signal has been', () => {
    expect(startLevel([0.2, Number.NaN, 0.6, 0.4])).toBe(0.4);
    expect(startLevel([Number.NaN, Number.NaN])).toBe(0.5);
    expect(startLevel([1, 1])).toBe(0.98);
  });

  it('finds the crossings in a recorded trace, with the package’s rule', () => {
    const wave = [0.2, 0.8, 0.79, 0.2, 0.8];
    expect(crossingsIn(wave, { level: 0.5 })).toEqual([
      { index: 1, direction: 'up' },
      { index: 4, direction: 'up' },
    ]);
    expect(crossingsIn(wave, { level: 0.5, direction: 'both' }).map((c) => c.index)).toEqual([1, 3, 4]);
  });

  it('follows each crossing on the page, and starts again when its level changes', () => {
    const watch = new CrossWatch();
    const mapping: EventMapping = { from: 'calm', level: 0.5, to: 'beat' };
    expect(watch.step('a', mapping, 0.2)).toBeNull();
    expect(watch.step('a', mapping, 0.9)).toBe('up');
    expect(watch.step('a', { ...mapping, level: 0.95 }, 0.9)).toBeNull();
    expect(watch.step('a', { ...mapping, level: 0.95 }, 1)).toBe('up');
    expect(watch.step('b', { from: 'heartbeat', to: 'beat' }, 1)).toBeNull();
  });
});

describe('crossing items', () => {
  const crossing = createItem('event', 'calm', 'beat', undefined, { level: 0.7, direction: 'up' });

  it('are event mappings from a signal, named with their level', () => {
    expect(crossing.mapping).toEqual({ from: 'calm', level: 0.7, direction: 'up', to: 'beat' });
    expect(isCrossing(crossing)).toBe(true);
    expect(isCrossing(createItem('event', 'heartbeat', 'beat'))).toBe(false);
    expect(itemName(crossing, labels)).toBe('Calm over 70% → Beat');
  });

  it('a plain event keeps no level', () => {
    expect(createItem('event', 'heartbeat', 'beat', undefined, { level: 0.7 }).mapping).toEqual({ from: 'heartbeat', to: 'beat' });
    expect(createItem('event', 'heartbeat', 'beat').mapping).toEqual({ from: 'heartbeat', to: 'beat' });
  });

  it('two crossings of one signal at other levels are not the same mapping', () => {
    const other = createItem('event', 'calm', 'beat', undefined, { level: 0.3, direction: 'up' });
    expect(samePair(crossing, other)).toBe(false);
    expect(samePair(crossing, { ...crossing })).toBe(true);
  });

  it('keep their level and direction through Save and Upload', () => {
    const scene = sceneFromItems(baseOf(newScene('heart-breath', 'Test')), [crossing]);
    const back = itemsFromScene(parseScene(JSON.parse(JSON.stringify(scene))));
    expect(back[0]!.mapping).toEqual(crossing.mapping);
    expect(back[0]!.kind).toBe('event');
  });

  it('in a Layers Scene, a crossing plays its layer once each time', () => {
    const { layers, item } = addLayer([], 'event', 'calm', { name: 'Bell', sound: { tone: 'bell' }, play: 'once' }, { level: 0.6, direction: 'both', contrast: 0.5 });
    expect(layers[0]!.play).toBe('once');
    expect(item.mapping).toEqual({ from: 'calm', level: 0.6, direction: 'both', to: layers[0]!.id });
    const scene = parseScene({ ...newLayersScene('Test'), layers, events: [item.mapping] });
    expect(scene.events[0]).toMatchObject({ from: 'calm', level: 0.6, direction: 'both' });
  });

  it('a signal layer keeps no crossing fields', () => {
    const { item } = addLayer([], 'signal', 'calm', { name: 'Pad', sound: { tone: 'pad' }, play: 'hold' }, { contrast: 0.5, level: 0.6 });
    expect(item.mapping).not.toHaveProperty('level');
    expect(item.mapping).toMatchObject({ contrast: 0.5 });
  });
});

describe('Level and Direction controls', () => {
  it('show the level and what the direction does, and report changes', () => {
    const onChange = vi.fn();
    const ui = crossControls({ level: 0.7, direction: 'up', signal: 'Calm', onChange });
    document.body.replaceChildren(ui.el);
    expect(ui.el.querySelector('output')!.textContent).toBe('70%');
    expect(ui.el.querySelector('.line-note')!.textContent).toBe('Plays each time Calm rises past 70%.');
    const radios = [...ui.el.querySelectorAll<HTMLButtonElement>('[role="radio"]')];
    expect(radios.map((b) => b.textContent)).toEqual(['Up', 'Down', 'Both']);
    radios[2]!.click();
    expect(onChange).toHaveBeenLastCalledWith({ level: 0.7, direction: 'both' });
    expect(radios[2]!.getAttribute('aria-checked')).toBe('true');
    const slider = ui.el.querySelector<HTMLInputElement>('input[type="range"]')!;
    slider.value = '0.4';
    slider.dispatchEvent(new Event('input'));
    expect(onChange).toHaveBeenLastCalledWith({ level: 0.4, direction: 'both' });
    expect(ui.el.querySelector('.line-note')!.textContent).toBe('Plays each time Calm passes 40%, going up or down.');
  });

  it('moves the level from outside without reporting it, and shows the signal now', () => {
    const onChange = vi.fn();
    const ui = crossControls({ level: 0.5, direction: 'up', signal: 'Calm', onChange });
    ui.setLevel(0.834);
    expect(ui.el.querySelector('output')!.textContent).toBe('83%');
    expect(onChange).not.toHaveBeenCalled();
    const dot = ui.el.querySelector<HTMLElement>('.part-now')!;
    ui.setNow(0.9);
    expect(dot.hidden).toBe(false);
    expect(dot.classList.contains('inside')).toBe(true);
    ui.setNow(0.2);
    expect(dot.classList.contains('inside')).toBe(false);
    ui.setNow(Number.NaN);
    expect(dot.hidden).toBe(true);
  });
});

describe('New mapping: Crossing', () => {
  const html = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '../index.html'), 'utf8');
  const dialogHtml = html.slice(html.indexOf('<dialog id="creator"'), html.indexOf('</dialog>') + '</dialog>'.length);

  function fakePlayer() {
    const player = {
      isLayers: false,
      base: null,
      items: [] as Item[],
      instrument: { inputs: [], triggers: [{ name: 'beat', label: 'Beat' }] },
      bio: { frame: null, n: () => 0.5, lost: () => null, on: () => () => undefined },
      on: () => () => undefined,
      setTrial: vi.fn(),
      create: vi.fn((kind: 'signal' | 'event', from: string, to: string, tuning?: object) => createItem(kind, from, to, undefined, tuning)),
    };
    return { player, asPlayer: player as unknown as SimplePlayer };
  }
  /** No playlist plays: New mapping shows no "Plays in". */
  const noPlaylist = { snapshot: { playlist: null, steps: [], loop: null, ended: null }, onChange: () => () => true } as unknown as PlaylistControl;

  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = dialogHtml;
    const dialog = document.getElementById('creator') as HTMLDialogElement;
    dialog.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
  });
  afterEach(() => vi.useRealTimers());

  const chip = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!;

  it('makes an event mapping from a signal, with its level and direction', () => {
    const { player, asPlayer } = fakePlayer();
    const created = vi.fn();
    const creator = mountCreator(asPlayer, {} as Sounds, noPlaylist, created);
    creator.open();
    chip('Crossing').click();
    expect(document.getElementById('kind-hint')!.textContent).toBe('A moment you choose: when a signal crosses a level.');
    // Signals, not events, to choose from.
    expect(chip('Calm')).toBeTruthy();
    expect(chip('Heartbeat')).toBeUndefined();
    chip('Calm').click();
    const options = document.getElementById('body-options')!;
    expect(options.hidden).toBe(false);
    expect(options.querySelector('output')!.textContent).toBe('50%');
    [...options.querySelectorAll<HTMLButtonElement>('[role="radio"]')].find((b) => b.textContent === 'Down')!.click();
    chip('Beat').click();
    expect(document.getElementById('creator-preview')!.textContent).toBe('Calm under 50% → Beat');
    (document.getElementById('create') as HTMLButtonElement).click();
    expect(player.create).toHaveBeenCalledWith('event', 'calm', 'beat', { level: 0.5, direction: 'down' });
    expect(created).toHaveBeenCalledTimes(1);
  });

  it('a signal or an event mapping gets no crossing fields', () => {
    const { player, asPlayer } = fakePlayer();
    mountCreator(asPlayer, {} as Sounds, noPlaylist, () => undefined).open();
    chip('Event').click();
    chip('Heartbeat').click();
    expect(document.getElementById('body-options')!.hidden).toBe(true);
    chip('Beat').click();
    (document.getElementById('create') as HTMLButtonElement).click();
    expect(player.create).toHaveBeenCalledWith('event', 'heartbeat', 'beat', {});
  });
});
