// "Create a tone": a window of its own, opened from New mapping (and from an
// open mapping whose sound is a tone made here). Left, a few big controls: a
// starting point, the character of the wave, brightness, thickness, movement
// and octave; for an event, how it fades in, holds or dies away, and fades
// out. Right, the tone itself: its name, its wave as it plays, and (for an
// event) its shape over time.
//
// It plays while it is open. "Steady" plays it on its own: a held note for a
// signal, a note every second or two for an event. "With Breath" plays it as
// the mapping will, driven by the live signal or event. Pause stops both.
//
// The tone is a recipe (made-tones.ts in the package), saved in the Scene: it
// needs no file and plays in the students' own pages too.
import '../tone-maker.css';
import type { Kind } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { h, nextId } from '../../ui/dom.js';
import { rememberTone } from '../made-tones.js';
import {
  describeRecipe,
  LAYERS_OUTPUT_GAIN,
  madeToneSound,
  playNote,
  recipeKey,
  recipeSampleSet,
  TONE_CHARACTER_HINTS,
  TONE_CHARACTER_LABELS,
  TONE_CHARACTERS,
  TONE_STARTS,
  toneRecipe,
  type AudioKit,
  type MadeToneSound,
  type SampleSet,
  type ToneCharacter,
  type ToneRecipe,
  type Voice,
} from '../layers-kit.js';
import { filledRange, syncRangeFill } from './range-fill.js';
import {
  amountText,
  drawShape,
  drawWave,
  fadeInPosition,
  fadeInSeconds,
  fadeOutPosition,
  fadeOutSeconds,
  octaveText,
  secondsText,
  shapeSeconds,
  type WaveSource,
} from './tone-view.js';

/** Hearing the tone with the signal or event the mapping will use. */
export interface ToneFollow {
  /** "Breath", "Heartbeat": what it follows. */
  label: string;
  /** Play this tone with it (called again after each change). */
  play(sound: MadeToneSound, name: string): void;
  /** Stop (Steady, Pause, or the window closes without the tone). */
  stop(): void;
}

export interface ToneMakerOptions {
  /** A signal holds the tone; an event plays it once each time. */
  kind: Kind;
  /** A tone to change. Default: a starting point. */
  recipe?: ToneRecipe;
  name?: string;
  /** The note it plays (MIDI). Default D4. */
  note?: number;
  follow?: ToneFollow | null;
  /** The button that takes the tone: "Use this tone" (default). */
  action?: string;
  onUse(sound: MadeToneSound, name: string): void;
  /** After the window closes: `used` is true after the button. */
  onClose?(used: boolean): void;
}

/** Starting points for each kind: tones that hold for a signal; for an event, the short ones first. */
export function startsFor(kind: Kind): readonly { name: string; recipe: ToneRecipe }[] {
  if (kind === 'signal') return TONE_STARTS.filter((s) => s.recipe.holds);
  return [...TONE_STARTS.filter((s) => !s.recipe.holds), ...TONE_STARTS.filter((s) => s.recipe.holds)];
}

/** The tone a new window starts with. */
export function firstTone(kind: Kind): { name: string; recipe: ToneRecipe } {
  return startsFor(kind)[0]!;
}

/** A signal's tone always holds (its signal sets the volume): the window keeps it so. */
export function forKind(recipe: ToneRecipe, kind: Kind): ToneRecipe {
  return kind === 'signal' && !recipe.holds ? { ...recipe, holds: true } : recipe;
}

const PLAY = 'M8 5.5v13l10.5-6.5z';
const PAUSE = 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z';
const CLOSE = 'M7 7l10 10M17 7L7 17';

function icon(d: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  el.append(path);
  return el;
}

/** Changes while a slider moves are heard at most this often (making a tone takes a few milliseconds). */
const THROTTLE_MS = 90;
/** A held preview note that changes sound comes in this fast (the old one goes as fast). */
const SWAP = 0.06;
const DEFAULT_NOTE = 62;

interface Built {
  dialog: HTMLDialogElement;
  controls: HTMLElement;
  name: HTMLInputElement;
  hint: HTMLElement;
  wave: HTMLCanvasElement;
  shape: HTMLCanvasElement;
  shapeBox: HTMLElement;
  listen: HTMLElement;
  hear: HTMLButtonElement;
  use: HTMLButtonElement;
  status: HTMLElement;
}

let built: Built | null = null;
let current: ReturnType<typeof session> | null = null;

/** Build the window once (it lives at the end of <body>, above New mapping). */
function build(): Built {
  const name = h('input', {
    type: 'text',
    class: 'tone-name',
    id: 'tone-name',
    maxLength: 40,
    placeholder: 'Name your tone',
    attrs: { 'aria-label': 'Name of the tone', autocomplete: 'off', spellcheck: 'false' },
  });
  const wave = h('canvas', { class: 'tone-wave', attrs: { 'aria-hidden': 'true' } });
  const shape = h('canvas', { class: 'tone-shape', attrs: { 'aria-hidden': 'true' } });
  const shapeBox = h('div', { class: 'tone-shape-box' }, h('p', { class: 'tone-view-label', textContent: 'Each time it plays' }), shape);
  const hint = h('p', { class: 'creator-hint', attrs: { 'aria-live': 'polite' } });
  const listen = h('div', { class: 'tone-listen' });
  const close = h('button', { type: 'submit', class: 'icon-button', value: 'cancel', attrs: { 'aria-label': 'Close' } }, icon(CLOSE));
  const hear = h('button', { type: 'button', class: 'button hear', attrs: { 'aria-pressed': 'true' } });
  const use = h('button', { type: 'button', class: 'button primary', textContent: 'Use this tone' });
  const status = h('p', { class: 'preview', attrs: { 'aria-live': 'polite' } });
  const controls = h('div', { class: 'creator-choices tone-controls' });
  const dialog = h(
    'dialog',
    { class: 'creator tone-maker', id: 'tone-maker', attrs: { 'aria-labelledby': 'tone-maker-h' } },
    h(
      'form',
      { method: 'dialog', class: 'creator-inner' },
      h('div', { class: 'creator-head' }, h('h2', { id: 'tone-maker-h', textContent: 'Create a tone' }), close),
      h(
        'div',
        { class: 'creator-body' },
        controls,
        h('section', { class: 'creator-live tone-view', attrs: { 'aria-label': 'Your tone' } }, h('div', { class: 'live-head' }, name), hint, wave, shapeBox, listen),
      ),
      h('div', { class: 'creator-foot' }, status, hear, use),
    ),
  );
  document.body.append(dialog);
  return { dialog, controls, name, hint, wave, shape, shapeBox, listen, hear, use, status };
}

/** Open "Create a tone". Call it from a click or a tap: the tone starts to play. */
export function openToneMaker(player: SimplePlayer, options: ToneMakerOptions): void {
  if (!built || !built.dialog.isConnected) built = build();
  current?.end(false);
  current = session(player, built, options);
}

function session(player: SimplePlayer, ui: Built, o: ToneMakerOptions) {
  const kind = o.kind;
  const first = firstTone(kind);
  let recipe = forKind(toneRecipe(o.recipe ?? first.recipe), kind);
  /** The starting point the tone still is, if any. */
  let start: string | null = o.recipe ? (TONE_STARTS.find((s) => recipeKey(s.recipe) === recipeKey(recipe))?.name ?? null) : first.name;
  let name = o.name ?? first.name;
  /** The student typed a name: starting points no longer rename the tone. */
  let named = !!o.name && o.name !== start;
  let hearing = true;
  let mode: 'steady' | 'follow' = o.follow ? 'follow' : 'steady';
  let used = false;
  let ended = false;

  // ------------------------------------------------------------ sound

  let set: SampleSet | null = null;
  let madeKey = '';
  let wave: WaveSource | null = null;
  let audio: AudioKit | null = player.audio;
  // Phones start audio only inside the tap that opened the window.
  const ready: Promise<AudioKit> = audio ? Promise.resolve(audio) : player.startSound();
  void ready.then((a) => {
    audio = a;
    if (!ended) apply(true);
  });

  let out: GainNode | null = null;
  let held: { voice: Voice; gain: GainNode } | null = null;
  let repeat: ReturnType<typeof setTimeout> | null = null;

  function make(): SampleSet | null {
    if (!audio) return null;
    const key = recipeKey(recipe);
    if (set && key === madeKey) return set;
    set = recipeSampleSet(audio.ctx, recipe, name);
    madeKey = key;
    const middle = set.zones[1] ?? set.zones[0]!;
    // Samples in one cycle at the note the middle loop was made at.
    wave = { buffer: middle.buffer, cycle: middle.buffer.sampleRate / (440 * Math.pow(2, (middle.root + 12 * recipe.octave - 69) / 12)) };
    return set;
  }

  function output(a: AudioKit): GainNode {
    if (!out) {
      out = a.ctx.createGain();
      out.gain.value = LAYERS_OUTPUT_GAIN;
      out.connect(a.input);
    }
    return out;
  }

  function stopHeld(fade = SWAP) {
    if (!held || !audio) return;
    const { voice, gain } = held;
    const t = audio.ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setTargetAtTime(0, t, fade / 3);
    setTimeout(() => {
      voice.kill();
      gain.disconnect();
    }, fade * 1000 * 3 + 60);
    held = null;
  }

  function stopSteady() {
    stopHeld();
    if (repeat) clearTimeout(repeat);
    repeat = null;
  }

  /** Steady, for a signal: one held note. A change swaps it quickly, unless the fade in itself changed. */
  function playHeld(s: SampleSet, again: boolean) {
    if (!audio) return;
    const ctx = audio.ctx;
    stopHeld();
    const gain = ctx.createGain();
    gain.connect(output(audio));
    const zones = again ? s.zones.map((z) => ({ ...z, attack: Math.min(z.attack ?? 0, SWAP) })) : s.zones;
    const voice = playNote(ctx, { ...s, zones }, { note: o.note ?? DEFAULT_NOTE, time: ctx.currentTime + 0.01, forceLoop: true, gain: 0.8 }, gain);
    if (voice) held = { voice, gain };
    else gain.disconnect();
  }

  /** Steady, for an event: one note now, then again when it is over. */
  function playOnce() {
    if (!audio || !set) return;
    const ctx = audio.ctx;
    const gain = ctx.createGain();
    gain.connect(output(audio));
    const length = recipe.holds ? Math.max(0.002, recipe.fadeIn) + 1 : recipe.fadeOut * 1.2;
    const voice = playNote(ctx, set, { note: o.note ?? DEFAULT_NOTE, time: ctx.currentTime + 0.01, length, gain: 0.8 }, gain);
    if (!voice) return gain.disconnect();
    voice.onended = () => gain.disconnect();
    const every = Math.min(4, Math.max(1.2, shapeSeconds(recipe) + 0.3));
    repeat = setTimeout(playOnce, every * 1000);
  }

  let lastFadeIn = recipe.fadeIn;
  /** Hear the tone as it is now. `fresh`: start over (not a change of sound). */
  function apply(fresh = false) {
    if (ended) return;
    const s = make();
    render();
    if (!hearing) {
      stopSteady();
      o.follow?.stop();
      return;
    }
    if (mode === 'follow' && o.follow) {
      stopSteady();
      o.follow.play(madeToneSound(recipe), name.trim() || 'My tone');
      return;
    }
    o.follow?.stop();
    if (!s) return;
    if (kind === 'signal') {
      const again = !fresh && !!held && recipe.fadeIn === lastFadeIn;
      playHeld(s, again);
    } else if (fresh || !repeat) {
      stopSteady();
      playOnce();
    }
    lastFadeIn = recipe.fadeIn;
  }

  // Slider moves are heard a few times a second, and always at the end.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastApply = 0;
  function changed() {
    render();
    if (timer) return;
    const wait = Math.max(0, THROTTLE_MS - (performance.now() - lastApply));
    timer = setTimeout(() => {
      timer = null;
      lastApply = performance.now();
      apply();
    }, wait);
  }

  function setRecipe(next: Partial<ToneRecipe>, from: string | null = null) {
    recipe = forKind(toneRecipe({ ...recipe, ...next }), kind);
    start = from;
    changed();
  }

  // ------------------------------------------------------------ the page

  function slider(label: string, value: number, text: (v: number) => string, onInput: (v: number) => void, step = 0.01, min = 0, max = 1): HTMLElement {
    const id = nextId('tone');
    const out = h('output', { class: 'value', textContent: text(value), attrs: { for: id } });
    const input = filledRange(h('input', { type: 'range', id, min: String(min), max: String(max), step: String(step), value: String(value) }));
    input.setAttribute('aria-valuetext', text(value));
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = text(v);
      input.setAttribute('aria-valuetext', text(v));
      onInput(v);
    });
    syncRangeFill(input);
    return h('div', { class: 'field slider-field' }, h('div', { class: 'slider-head' }, h('label', { htmlFor: id, textContent: label }), out), input);
  }

  function step(title: string, ...children: (Node | null)[]): HTMLElement {
    const id = nextId('tone-step');
    return h('div', { class: 'creator-step', attrs: { role: 'group', 'aria-labelledby': id } }, h('h3', { class: 'step-h', id, textContent: title }), ...children);
  }

  function segmented(label: string, options: { value: string; label: string }[], value: string, onPick: (value: string) => void): HTMLElement {
    const group = h('div', { class: 'segmented', attrs: { role: 'radiogroup', 'aria-label': label } });
    for (const opt of options) {
      const b = h('button', { type: 'button', textContent: opt.label, attrs: { role: 'radio', 'aria-checked': String(opt.value === value) } });
      b.addEventListener('click', () => {
        for (const other of group.children) other.setAttribute('aria-checked', String(other === b));
        onPick(opt.value);
      });
      group.append(b);
    }
    return group;
  }

  /** The left side, from the recipe (again after a starting point is chosen). */
  function renderControls() {
    const starts = h('div', { class: 'chips' });
    for (const s of startsFor(kind)) {
      const b = h('button', { type: 'button', class: 'chip', textContent: s.name, attrs: { 'aria-pressed': String(start === s.name) } });
      b.addEventListener('click', () => {
        if (!named) {
          name = s.name;
          ui.name.value = name;
        }
        recipe = forKind(toneRecipe(s.recipe), kind);
        start = s.name;
        renderControls();
        lastApply = performance.now();
        apply(true);
      });
      starts.append(b);
    }

    const characterHint = h('p', { class: 'creator-hint', textContent: TONE_CHARACTER_HINTS[recipe.character] });
    const character = segmented(
      'Character',
      TONE_CHARACTERS.map((c) => ({ value: c, label: TONE_CHARACTER_LABELS[c] })),
      recipe.character,
      (c) => {
        characterHint.textContent = TONE_CHARACTER_HINTS[c as ToneCharacter];
        setRecipe({ character: c as ToneCharacter });
        pressStart();
      },
    );

    const sound = step(
      'Sound',
      slider('Brightness', recipe.brightness, (v) => amountText(v, 'Dark'), (v) => (setRecipe({ brightness: v }), pressStart())),
      slider('Thickness', recipe.thickness, (v) => amountText(v, 'One voice'), (v) => (setRecipe({ thickness: v }), pressStart())),
      slider('Movement', recipe.movement, (v) => amountText(v, 'Still'), (v) => (setRecipe({ movement: v }), pressStart())),
      slider('Octave', recipe.octave, octaveText, (v) => (setRecipe({ octave: v }), pressStart()), 1, -2, 2),
    );

    const parts: HTMLElement[] = [step('Start from', starts), step('Character', character, characterHint), sound];

    if (kind === 'event') {
      const fadeOutLabel = () => (recipe.holds ? 'Fade out' : 'Dies away over');
      const fadeOut = slider(fadeOutLabel(), fadeOutPosition(recipe.fadeOut), (p) => secondsText(fadeOutSeconds(p)), (p) => (setRecipe({ fadeOut: fadeOutSeconds(p) }), pressStart()));
      const holds = segmented(
        'Holds or dies away',
        [
          { value: 'dies', label: 'Dies away' },
          { value: 'holds', label: 'Holds' },
        ],
        recipe.holds ? 'holds' : 'dies',
        (v) => {
          setRecipe({ holds: v === 'holds' });
          const label = fadeOut.querySelector('label');
          if (label) label.textContent = fadeOutLabel();
          pressStart();
          apply(true);
        },
      );
      parts.push(
        step(
          'Each time',
          holds,
          slider('Fade in', fadeInPosition(recipe.fadeIn), (p) => secondsText(fadeInSeconds(p)), (p) => (setRecipe({ fadeIn: fadeInSeconds(p) }), pressStart())),
          fadeOut,
        ),
      );
    } else {
      parts.push(h('p', { class: 'creator-hint tone-note', textContent: 'A signal sets how loud it is, so it holds while it plays.' }));
    }
    ui.controls.replaceChildren(...parts);
  }

  /** The starting point chip stays pressed only while the tone is still that starting point. */
  function pressStart() {
    for (const b of ui.controls.querySelectorAll<HTMLButtonElement>('.chips .chip')) b.setAttribute('aria-pressed', String(b.textContent === start));
  }

  function renderListen() {
    ui.listen.replaceChildren();
    if (!o.follow) {
      ui.listen.append(h('p', { class: 'live-foot', textContent: 'Choose a part of the body in New mapping to hear it follow the body.' }));
      return;
    }
    ui.listen.append(
      segmented(
        'How to hear it',
        [
          { value: 'steady', label: 'Steady' },
          { value: 'follow', label: `With ${o.follow.label}` },
        ],
        mode,
        (v) => {
          mode = v as typeof mode;
          renderStatus();
          apply(true);
        },
      ),
    );
  }

  function renderStatus() {
    ui.hear.setAttribute('aria-pressed', String(hearing));
    ui.hear.replaceChildren(icon(hearing ? PAUSE : PLAY), document.createTextNode(hearing ? 'Pause' : 'Play'));
    ui.hear.setAttribute('aria-label', hearing ? 'Pause the tone' : 'Play the tone');
    ui.status.textContent = !hearing ? 'Paused' : mode === 'follow' && o.follow ? `Plays with ${o.follow.label}, live` : kind === 'signal' ? 'Plays steady' : 'Plays every few seconds';
  }

  /** The right side: words and pictures of the tone. */
  function render() {
    ui.hint.textContent = describeRecipe(recipe) + '.';
    ui.shapeBox.hidden = kind !== 'event';
    if (kind === 'event') drawShape(ui.shape, recipe);
  }

  // The wave moves while the window is open.
  const began = performance.now();
  let lastFrame = 0;
  const loop = (now: number) => {
    if (ended || !ui.dialog.open) return;
    requestAnimationFrame(loop);
    if (now - lastFrame < 33) return;
    lastFrame = now;
    drawWave(ui.wave, wave, hearing ? (now - began) / 1000 : 0);
  };

  // The name is only taken with the tone (renaming a layer while it plays would start it again).
  const onName = () => {
    name = ui.name.value;
    named = name.trim() !== '' && name !== start;
  };
  const onHear = () => {
    hearing = !hearing;
    renderStatus();
    apply(true);
  };
  const onUse = () => {
    used = true;
    const finalName = name.trim() || 'My tone';
    rememberTone(finalName, recipe);
    o.onUse(madeToneSound(recipe), finalName);
    ui.dialog.close();
  };
  const onClose = () => end(used);

  function end(wasUsed: boolean) {
    if (ended) return;
    ended = true;
    if (timer) clearTimeout(timer);
    stopSteady();
    // A tone used while it followed the body keeps playing: New mapping takes over from there.
    if (!(wasUsed && mode === 'follow' && hearing)) o.follow?.stop();
    const gain = out;
    out = null;
    setTimeout(() => gain?.disconnect(), 400);
    ui.name.removeEventListener('input', onName);
    ui.hear.removeEventListener('click', onHear);
    ui.use.removeEventListener('click', onUse);
    ui.dialog.removeEventListener('close', onClose);
    if (ui.dialog.open) ui.dialog.close();
    if (current?.end === end) current = null;
    o.onClose?.(wasUsed);
  }

  ui.name.value = name;
  ui.use.textContent = o.action ?? 'Use this tone';
  ui.name.addEventListener('input', onName);
  ui.hear.addEventListener('click', onHear);
  ui.use.addEventListener('click', onUse);
  ui.dialog.addEventListener('close', onClose);
  renderControls();
  renderListen();
  renderStatus();
  render();
  if (!ui.dialog.open) ui.dialog.showModal();
  ui.controls.scrollTop = 0;
  requestAnimationFrame(loop);
  if (audio) apply(true);

  return { end };
}
