// @vitest-environment happy-dom
// Own sound per playlist step in the player: the Scene list grouped by step,
// the "Plays in" chips, and New mapping's "Plays in" row.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Mapping, PlaylistInfo } from 'blueprint-sound';
import { createItem, type Item } from '../src/simple/items.js';
import { groupByStep, groupsShown, namesStep, orderedSteps, ownSoundsIn, stepsLabel } from '../src/simple/step-groups.js';
import { stepChips } from '../src/simple/ui/step-chips.js';
import { mountCreator } from '../src/simple/ui/creator.js';
import type { PlaylistControl, PlaylistSnapshot } from '../src/simple/playlist.js';
import type { SimplePlayer } from '../src/simple/simple-player.js';
import type { Sounds } from '../src/simple/ui/sounds.js';

const STEPS = ['Rest', 'Stress', 'Recovery'];

const item = (from: string, to: string, steps?: string[], on = true): Item => ({
  id: `${from}-${to}`,
  kind: 'signal',
  mapping: { from, to, ...(steps ? { steps } : {}) } as Mapping,
  on,
});

const info = (stepName: string): PlaylistInfo => ({
  id: 'p1',
  name: 'Stress and recovery',
  step: STEPS.indexOf(stepName),
  stepName,
  steps: STEPS.length,
  stepTime: 1,
  stepDuration: 20,
  time: 1,
  duration: 75,
  transition: null,
  recording: '',
});

describe('step groups', () => {
  it('names the steps a group plays in', () => {
    expect(stepsLabel(null)).toBe('Every step');
    expect(stepsLabel(['Stress'])).toBe('Stress');
    expect(stepsLabel(['Rest', 'Stress'])).toBe('Rest and Stress');
    expect(stepsLabel(['Rest', 'Stress', 'Recovery'])).toBe('Rest, Stress and Recovery');
  });

  it("puts a mapping's steps in the playlist's order, unknown names last", () => {
    expect(orderedSteps(['Recovery', 'Other', 'rest'], STEPS)).toEqual(['rest', 'Recovery', 'Other']);
    expect(namesStep(['Rest', 'Stress'], 'stress')).toBe(true);
    expect(namesStep(['Rest'], 'Stress')).toBe(false);
  });

  it('groups only while a playlist plays or a mapping names steps', () => {
    expect(groupsShown([item('calm', 'pad')], false)).toBe(false);
    expect(groupsShown([item('calm', 'pad')], true)).toBe(true);
    expect(groupsShown([item('calm', 'pad', ['Stress'])], false)).toBe(true);
  });

  it('lists every step first, then the groups in playlist order, and marks the ones playing', () => {
    const items = [item('bpm', 'b', ['Recovery']), item('calm', 'a'), item('breath', 'c', ['Stress', 'Rest']), item('alpha', 'd', ['rest', 'stress'])];
    const groups = groupByStep(items, STEPS, 'Stress');
    expect(groups.map((g) => [g.label, g.items.map((i) => i.mapping.to), g.now])).toEqual([
      ['Every step', ['a'], true],
      ['Rest and Stress', ['c', 'd'], true],
      ['Recovery', ['b'], false],
    ]);
    // No playlist: every group plays.
    expect(groupByStep(items, [], null).every((g) => g.now)).toBe(true);
  });

  it("counts the step's own sounds, not muted ones or the ones for every step", () => {
    const items = [item('calm', 'a'), item('bpm', 'b', ['Stress']), item('alpha', 'c', ['stress', 'Rest'], false), item('beta', 'd', ['Rest'])];
    expect(ownSoundsIn(items, 'Stress')).toBe(1);
    expect(ownSoundsIn(items, 'Rest')).toBe(1);
    expect(ownSoundsIn(items, 'Recovery')).toBe(0);
  });
});

describe('Plays in chips', () => {
  afterEach(() => document.body.replaceChildren());

  const mount = (chosen: string[] | null, playing: string | null = 'Stress') => {
    const onChange = vi.fn();
    const el = stepChips({ steps: STEPS, chosen, playing, onChange });
    document.body.append(el);
    const chip = (label: string) => [...el.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!;
    return { el, onChange, chip };
  };

  it('starts on Every step and marks the step playing', () => {
    const { el, chip } = mount(null);
    expect(el.querySelector('.field-label')!.textContent).toBe('Plays in');
    expect(chip('Every step').getAttribute('aria-pressed')).toBe('true');
    expect(chip('Stress').classList.contains('playing')).toBe(true);
    expect(chip('Stress').getAttribute('aria-label')).toBe('Stress, playing now');
    expect(chip('Rest').classList.contains('playing')).toBe(false);
  });

  it('chooses steps in playlist order, takes them off, and goes back to every step', () => {
    const { chip, onChange } = mount(null);
    chip('Recovery').click();
    expect(onChange).toHaveBeenLastCalledWith(['Recovery']);
    chip('Rest').click();
    expect(onChange).toHaveBeenLastCalledWith(['Rest', 'Recovery']);
    expect(chip('Every step').getAttribute('aria-pressed')).toBe('false');
    chip('Rest').click();
    chip('Recovery').click();
    expect(onChange).toHaveBeenLastCalledWith(null);
    expect(chip('Every step').getAttribute('aria-pressed')).toBe('true');
    chip('Stress').click();
    chip('Every step').click();
    expect(onChange).toHaveBeenLastCalledWith(null);
  });

  it("keeps a step this playlist doesn't have, so it can be taken off", () => {
    const { chip, onChange } = mount(['Old step', 'Rest']);
    expect(chip('Old step').getAttribute('aria-pressed')).toBe('true');
    chip('Old step').click();
    expect(onChange).toHaveBeenLastCalledWith(['Rest']);
  });

  it('keeps the keyboard on the chip pressed', () => {
    const { chip } = mount(null);
    chip('Rest').focus();
    chip('Rest').click();
    expect(document.activeElement?.textContent).toBe('Rest');
  });
});

describe('New mapping: Plays in', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const html = readFileSync(join(here, '../index.html'), 'utf8');
  const dialogHtml = html.slice(html.indexOf('<dialog id="creator"'), html.indexOf('</dialog>') + '</dialog>'.length);

  beforeEach(() => {
    document.body.innerHTML = dialogHtml;
    const dialog = document.getElementById('creator') as HTMLDialogElement;
    dialog.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    dialog.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
  });

  function fakePlayer() {
    const player = {
      isLayers: false,
      base: null,
      items: [] as Item[],
      instrument: { inputs: [{ name: 'swell', label: 'Swell', default: 0.2 }], triggers: [{ name: 'beat', label: 'Beat' }] },
      bio: { frame: null, n: () => 0.5, lost: () => null, on: () => () => undefined },
      on: () => () => undefined,
      setTrial: vi.fn(),
      create: vi.fn((kind: 'signal' | 'event', from: string, to: string, tuning?: object) => createItem(kind, from, to, undefined, tuning)),
      setSteps: vi.fn((id: string, steps: string[] | null) => ({ id, steps }) as unknown as Item),
    };
    return { player, asPlayer: player as unknown as SimplePlayer };
  }

  function fakePlaylist(playing: string | null) {
    const listeners = new Set<(s: PlaylistSnapshot) => void>();
    const snapshot: PlaylistSnapshot = {
      playlist: playing ? info(playing) : null,
      steps: playing ? STEPS.map((name, i) => ({ name, index: i }) as unknown as PlaylistSnapshot['steps'][number]) : [],
      loop: null,
      ended: null,
    } as PlaylistSnapshot;
    const control = {
      snapshot,
      onChange: (l: (s: PlaylistSnapshot) => void) => {
        listeners.add(l);
        return () => listeners.delete(l);
      },
    };
    return control as unknown as PlaylistControl;
  }

  const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!;

  it('hides Plays in without a playlist', () => {
    const { asPlayer } = fakePlayer();
    mountCreator(asPlayer, {} as Sounds, fakePlaylist(null), () => undefined).open();
    expect(document.getElementById('creator-steps')!.hidden).toBe(true);
  });

  it('gives the new mapping the steps chosen', () => {
    const { player, asPlayer } = fakePlayer();
    const created = vi.fn();
    mountCreator(asPlayer, {} as Sounds, fakePlaylist('Stress'), created).open();
    expect(document.getElementById('creator-steps')!.hidden).toBe(false);
    expect(button('Every step').getAttribute('aria-pressed')).toBe('true');
    button('Stress').click();
    button('Calm').click();
    button('Swell').click();
    (document.getElementById('create') as HTMLButtonElement).click();
    expect(player.create).toHaveBeenCalledWith('signal', 'calm', 'swell', {});
    const made = player.create.mock.results[0]!.value as Item;
    expect(player.setSteps).toHaveBeenCalledWith(made.id, ['Stress']);
    expect(created).toHaveBeenCalledWith({ id: made.id, steps: ['Stress'] });
  });

  it('keeps every step when nothing is chosen', () => {
    const { player, asPlayer } = fakePlayer();
    mountCreator(asPlayer, {} as Sounds, fakePlaylist('Rest'), () => undefined).open();
    button('Calm').click();
    button('Swell').click();
    (document.getElementById('create') as HTMLButtonElement).click();
    expect(player.setSteps).not.toHaveBeenCalled();
  });
});
