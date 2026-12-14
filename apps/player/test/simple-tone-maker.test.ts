// @vitest-environment happy-dom
// "Create a tone": its window (opened from New mapping), its slider scales and
// pictures, and the tones a student made coming back as sound choices.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { madeToneSound, recipeOf, toneRecipe, type Layer, type MadeToneSound } from '../src/simple/layers-kit.js';
import { forgetTones, madeToneChoices, MADE_TONES_GROUP, rememberTone } from '../src/simple/made-tones.js';
import { sameSource, soundKey } from '../src/simple/layers.js';
import { hintOf, layerOfPick } from '../src/simple/ui/sound-picker.js';
import { firstTone, forKind, openToneMaker, startsFor } from '../src/simple/ui/tone-maker.js';
import {
  envelopeAt,
  fadeInPosition,
  fadeInSeconds,
  fadeOutPosition,
  fadeOutSeconds,
  octaveText,
  secondsText,
  shapeSeconds,
} from '../src/simple/ui/tone-view.js';
import type { SimplePlayer } from '../src/simple/simple-player.js';
import { offline } from '../../../packages/blueprint-sound/test/instruments-t04-fake-audio.js';

describe('tone sliders', () => {
  it('fade in: 0 is instant, then 10 ms to 4 s, and back', () => {
    expect(fadeInSeconds(0)).toBe(0);
    expect(fadeInSeconds(1)).toBe(4);
    expect(fadeInSeconds(0.5)).toBeCloseTo(0.2, 2);
    for (const s of [0.02, 0.3, 2]) expect(fadeInSeconds(fadeInPosition(s))).toBeCloseTo(s, 1);
  });

  it('fade out: 50 ms to 8 s, and back', () => {
    expect(fadeOutSeconds(0)).toBe(0.05);
    expect(fadeOutSeconds(1)).toBe(8);
    for (const s of [0.1, 0.7, 3]) expect(fadeOutSeconds(fadeOutPosition(s))).toBeCloseTo(s, 1);
  });

  it('read as plain words', () => {
    expect(secondsText(0)).toBe('Instant');
    expect(secondsText(0.04)).toBe('40 ms');
    expect(secondsText(1.5)).toBe('1.5 s');
    expect(octaveText(0)).toBe('As played');
    expect(octaveText(-2)).toBe('2 lower');
    expect(octaveText(1)).toBe('1 higher');
  });
});

describe('the shape of an event tone', () => {
  it('rises over its fade in, then holds or dies away', () => {
    const holds = { fadeIn: 0.5, fadeOut: 1, holds: true };
    expect(envelopeAt(holds, 0.25)).toBeCloseTo(0.5, 5);
    expect(envelopeAt(holds, 1.2)).toBe(1);
    expect(envelopeAt(holds, 1.5 + 1)).toBeLessThan(0.05);
    const dies = { fadeIn: 0, fadeOut: 1, holds: false };
    expect(envelopeAt(dies, 0.01)).toBeGreaterThan(0.9);
    expect(envelopeAt(dies, 1)).toBeLessThan(0.05);
    expect(shapeSeconds(dies)).toBeGreaterThan(1);
  });
});

describe('starting points', () => {
  it('a signal starts from tones that hold; an event from short ones', () => {
    expect(startsFor('signal').every((s) => s.recipe.holds)).toBe(true);
    expect(firstTone('event').recipe.holds).toBe(false);
    expect(firstTone('signal').name).toBe('Glow');
  });

  it('a signal’s tone always holds', () => {
    expect(forKind(toneRecipe({ holds: false }), 'signal').holds).toBe(true);
    expect(forKind(toneRecipe({ holds: false }), 'event').holds).toBe(false);
  });
});

describe('tones a student made, as sound choices', () => {
  beforeEach(() => forgetTones());

  it('come back in "Your tones", newest first, once per recipe', () => {
    const a = toneRecipe({ character: 'round' });
    const b = toneRecipe({ character: 'buzzy' });
    rememberTone('Hum', a);
    rememberTone('Reedy', b);
    rememberTone('Hum again', a);
    const scene: Layer[] = [
      { id: 'x', name: 'Scene tone', sound: madeToneSound({ character: 'airy' }), play: 'hold' },
      { id: 'y', name: 'Bell', sound: { tone: 'bell' }, play: 'once' },
    ];
    const choices = madeToneChoices(scene);
    expect(choices.map((c) => c.name)).toEqual(['Hum again', 'Reedy', 'Scene tone']);
    expect(choices.every((c) => c.group === MADE_TONES_GROUP && c.kind === 'tone' && !c.builtIn)).toBe(true);
  });

  it('are told apart by recipe, not by the built-in tone they fall back to', () => {
    const a = madeToneSound({ character: 'round' });
    const b = madeToneSound({ character: 'round', brightness: 0.9 });
    expect(a.tone).toBe(b.tone);
    expect(soundKey(a)).not.toBe(soundKey(b));
    expect(sameSource(a, b)).toBe(false);
    expect(sameSource(a, { tone: a.tone })).toBe(false);
    expect(sameSource({ tone: 'bell' }, { tone: 'bell' })).toBe(true);
  });

  it('make a layer with the recipe, and say what they sound like', () => {
    const recipe = toneRecipe({ character: 'round', thickness: 0.6 });
    rememberTone('Hum', recipe);
    const [choice] = madeToneChoices([]);
    expect(hintOf(choice!)).toBe('your tone: round, thick');
    const layer = layerOfPick({ choice: choice!, melody: 'same' }, 'signal');
    expect(layer).toMatchObject({ name: 'Hum', play: 'hold' });
    expect(recipeOf(layer.sound)).toEqual(recipe);
  });
});

describe('the Create a tone window', () => {
  const player = { audio: null, startSound: () => new Promise(() => {}) } as unknown as SimplePlayer;

  beforeEach(() => {
    document.body.innerHTML = '';
    forgetTones();
  });
  afterEach(() => {
    document.querySelector<HTMLDialogElement>('#tone-maker')?.close();
  });

  const buttons = (selector: string) => [...document.querySelectorAll<HTMLButtonElement>(selector)];
  const byText = (selector: string, text: string) => buttons(selector).find((b) => b.textContent === text)!;

  it('starts from a starting point, and gives the tone to New mapping', () => {
    const onUse = vi.fn<(sound: MadeToneSound, name: string) => void>();
    const onClose = vi.fn();
    openToneMaker(player, { kind: 'event', onUse, onClose });
    const dialog = document.querySelector<HTMLDialogElement>('#tone-maker')!;
    expect(dialog.open).toBe(true);
    const name = document.querySelector<HTMLInputElement>('#tone-name')!;
    expect(name.value).toBe('Pluck');
    // An event can choose how it ends.
    expect(byText('.segmented button', 'Dies away').getAttribute('aria-checked')).toBe('true');

    byText('.chips .chip', 'Mallet').click();
    expect(name.value).toBe('Mallet');
    byText('.segmented button', 'Buzzy').click();
    // The tone is no longer the starting point.
    expect(byText('.chips .chip', 'Mallet').getAttribute('aria-pressed')).toBe('false');

    byText('.creator-foot button', 'Use this tone').click();
    expect(onUse).toHaveBeenCalledTimes(1);
    const [sound, usedName] = onUse.mock.calls[0]!;
    expect(usedName).toBe('Mallet');
    expect(sound.recipe).toMatchObject({ character: 'buzzy', octave: 1, holds: false });
    expect(onClose).toHaveBeenCalledWith(true);
    // It comes back as a choice.
    expect(madeToneChoices([]).map((c) => c.name)).toEqual(['Mallet']);
  });

  it('keeps a name the student typed, and a signal’s tone holds', () => {
    const onUse = vi.fn<(sound: MadeToneSound, name: string) => void>();
    openToneMaker(player, { kind: 'signal', onUse });
    expect(buttons('.segmented button').some((b) => b.textContent === 'Dies away')).toBe(false);
    const name = document.querySelector<HTMLInputElement>('#tone-name')!;
    name.value = 'Lungs';
    name.dispatchEvent(new Event('input'));
    byText('.chips .chip', 'Strings').click();
    expect(name.value).toBe('Lungs');
    byText('.creator-foot button', 'Use this tone').click();
    expect(onUse.mock.calls[0]![1]).toBe('Lungs');
    expect(onUse.mock.calls[0]![0].recipe.holds).toBe(true);
  });

  it('follows the body when it can, and stops following when closed without the tone', () => {
    const follow = { label: 'Breath', play: vi.fn(), stop: vi.fn() };
    const onClose = vi.fn();
    openToneMaker({ ...player, audio: { ctx: offline(0.1).ctx } } as unknown as SimplePlayer, { kind: 'signal', follow, onUse: vi.fn(), onClose });
    expect(byText('.tone-listen button', 'With Breath').getAttribute('aria-checked')).toBe('true');
    expect(follow.play).toHaveBeenCalledTimes(1);
    expect(follow.play.mock.calls[0]![1]).toBe('Glow');
    document.querySelector<HTMLDialogElement>('#tone-maker')!.close();
    expect(follow.stop).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledWith(false);
  });

  it('opens again on a tone to change it', () => {
    const recipe = toneRecipe({ character: 'airy', brightness: 0.2 });
    openToneMaker(player, { kind: 'signal', recipe, name: 'Wind of mine', onUse: vi.fn() });
    expect(document.querySelector<HTMLInputElement>('#tone-name')!.value).toBe('Wind of mine');
    expect(byText('.segmented button', 'Airy').getAttribute('aria-checked')).toBe('true');
    expect(buttons('.chips .chip').every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);
  });
});
