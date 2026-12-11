// @vitest-environment happy-dom
// The bar that floats at the top right: the body Presets as plain text,
// always in view, and a circle for the connection that opens the volume and
// the Scene file.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BioStatus } from 'blueprint-sound';
import { mountMenu } from '../src/simple/ui/menu.js';
import type { SimplePlayer } from '../src/simple/simple-player.js';

const MARKUP = `
  <div id="menu" class="menu" data-open="false" data-connection="connecting">
    <div id="presets"></div>
    <button id="menu-button" type="button" aria-expanded="false" aria-controls="menu-panel">
      <span id="pill">Connecting</span>
    </button>
    <div id="menu-panel" hidden>
      <p id="menu-connection"></p>
      <p id="body-note"></p>
      <button id="use-simdata" type="button" hidden>Use SimData instead</button>
      <input id="volume" type="range" min="0" max="1" step="0.01" value="0.8">
      <section id="menu-scene" hidden></section>
    </div>
  </div>
  <div class="scene-bar">
    <button id="leave" type="button">New or upload</button>
    <p id="save-error" hidden></p>
    <button id="save" type="button">Save Scene</button>
  </div>
  <main id="outside"></main>`;

const live: BioStatus = { connection: 'live', source: 'simdata', url: 'ws://127.0.0.1:8081', paused: false, detached: false, lost: {} };

function fakePlayer(status: BioStatus = live) {
  const listeners = new Map<string, ((v: unknown) => void)[]>();
  const player = {
    bio: { status, frame: null },
    prefs: { volume: 0.5 },
    on: (type: string, l: (v: unknown) => void) => {
      listeners.set(type, [...(listeners.get(type) ?? []), l]);
      return () => undefined;
    },
    setVolume: vi.fn(),
    setPreset: vi.fn(),
    connectTo: vi.fn(),
    close: vi.fn(),
    download: vi.fn(() => Promise.resolve()),
  };
  const emit = (type: string, value: unknown) => listeners.get(type)?.forEach((l) => l(value));
  return { player, emit, asPlayer: player as unknown as SimplePlayer };
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

describe('floating menu', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    document.body.innerHTML = MARKUP;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('opens and closes from its button, Escape and a tap outside', () => {
    mountMenu(fakePlayer().asPlayer, () => undefined);
    const button = $<HTMLButtonElement>('menu-button');
    expect($('menu-panel').hidden).toBe(true);
    button.click();
    expect($('menu-panel').hidden).toBe(false);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect($('menu').dataset.open).toBe('true');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect($('menu-panel').hidden).toBe(true);
    button.click();
    $('outside').dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect($('menu-panel').hidden).toBe(true);
  });

  it('tells the connection through the circle, in words inside, and offers SimData back on the demo body', () => {
    const { emit, asPlayer } = fakePlayer();
    mountMenu(asPlayer, () => undefined);
    expect($('menu').dataset.connection).toBe('live');
    expect($('pill').textContent).toBe('Live');
    expect($('menu-connection').textContent).toBe('SimData is live.');
    expect($('use-simdata').hidden).toBe(true);
    emit('status', { ...live, source: 'demo' });
    expect($('menu').dataset.connection).toBe('demo');
    expect($('menu-connection').textContent).toBe('Using the demo body.');
    expect($('use-simdata').hidden).toBe(false);
    emit('status', { ...live, connection: 'disconnected' });
    expect($('menu').dataset.connection).toBe('offline');
    expect($('pill').textContent).toBe('No SimData');
  });

  it('lists the four Presets as plain text buttons, no dots, outside the panel', () => {
    const { player, asPlayer } = fakePlayer();
    mountMenu(asPlayer, () => undefined);
    expect($('menu-panel').contains($('presets'))).toBe(false);
    const buttons = [...$('presets').querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent)).toEqual(['Baseline', 'Meditation', 'Stress', 'Drowsiness']);
    expect(buttons.every((b) => b.children.length === 0)).toBe(true);
    buttons[2]!.click();
    expect(player.setPreset).toHaveBeenCalledWith('stress');
  });

  it('turns the Presets off while SimData is not live', () => {
    mountMenu(fakePlayer({ ...live, connection: 'connecting' }).asPlayer, () => undefined);
    expect([...$('presets').querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
  });

  it('sets the volume', () => {
    const { player, asPlayer } = fakePlayer();
    mountMenu(asPlayer, () => undefined);
    const volume = $<HTMLInputElement>('volume');
    expect(volume.value).toBe('0.5');
    volume.value = '0.2';
    volume.dispatchEvent(new Event('input'));
    expect(player.setVolume).toHaveBeenCalledWith(0.2);
  });

  it('shows the Scene part only while a Scene is open, and leaves it from the bottom left', () => {
    const { player, asPlayer } = fakePlayer();
    const onLeave = vi.fn();
    const menu = mountMenu(asPlayer, onLeave);
    expect($('menu-scene').hidden).toBe(true);
    menu.setSceneOpen(true);
    expect($('menu-scene').hidden).toBe(false);
    $('menu-button').click();
    $('leave').click();
    expect(player.close).toHaveBeenCalled();
    expect(onLeave).toHaveBeenCalled();
    expect($('menu-panel').hidden).toBe(true);
  });

  it('saves from the bottom right', () => {
    const { player, asPlayer } = fakePlayer();
    mountMenu(asPlayer, () => undefined).setSceneOpen(true);
    $('save').click();
    expect(player.download).toHaveBeenCalled();
  });

  it('says so when the Scene cannot be saved', async () => {
    const { player, asPlayer } = fakePlayer();
    player.download = vi.fn(() => Promise.reject(new Error('disk full')));
    mountMenu(asPlayer, () => undefined).setSceneOpen(true);
    $('save').click();
    await vi.waitFor(() => expect($('save-error').hidden).toBe(false));
    expect($('save-error').textContent).toContain('disk full');
  });
});
