// Layers mode, the sound step of "New mapping": the tones the student made
// ("Create a tone" opens a window to make one), the sounds they added (files,
// packs, SoundFonts, SFZ) and the built-in tones, as plain chips. The starter
// pack is not offered (see pickableChoices). The note, preset and melody are
// changed later, in the open mapping.
import type { Kind } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { h } from '../../ui/dom.js';
import { layerName, pickableChoices, soundKey } from '../layers.js';
import { describeRecipe, recipeOf, TONE_HINTS, type Layer, type Melody, type SoundChoice } from '../layers-kit.js';
import { madeToneChoices } from '../made-tones.js';
import type { Sounds } from './sounds.js';

export interface SoundPick {
  choice: SoundChoice;
  preset?: string;
  /** Undefined: the sound's own note. */
  note?: number;
  melody: Melody;
}

/** The layer a pick makes (without its id: the player gives it one). */
export function layerOfPick(pick: SoundPick, kind: Kind): Omit<Layer, 'id'> {
  const sound = pick.choice.kind === 'soundfont' && 'file' in pick.choice.sound ? { file: pick.choice.sound.file, preset: pick.preset ?? pick.choice.presets?.[0] } : pick.choice.sound;
  const layer: Omit<Layer, 'id'> = { name: layerName(pick.choice, pick.preset), sound, play: kind === 'signal' ? 'hold' : 'once' };
  if (pick.note !== undefined) layer.note = pick.note;
  if (kind === 'event' && pick.melody !== 'same') layer.melody = pick.melody;
  return layer;
}

/** A few words on a sound: "a ringing bell", "a loop". */
export function hintOf(c: SoundChoice): string {
  const recipe = recipeOf(c.sound);
  if (recipe) return `your tone: ${describeRecipe(recipe).toLowerCase()}`;
  if (c.kind === 'tone' && 'tone' in c.sound) return TONE_HINTS[c.sound.tone];
  if (c.kind === 'soundfont') return `SoundFont · ${c.presets?.length ?? 0} preset${c.presets?.length === 1 ? '' : 's'}`;
  if (c.kind === 'sfz') return 'SFZ instrument';
  if (c.suits === 'hold') return 'a loop';
  if (c.suits === 'once') return 'a hit';
  return 'sound file';
}

/** Groups in the order students look for them: theirs first, built-in last. */
function grouped(choices: SoundChoice[]): [string, SoundChoice[]][] {
  const groups = new Map<string, SoundChoice[]>();
  const order = [...choices].sort((a, b) => Number(!!a.builtIn) - Number(!!b.builtIn));
  for (const c of order) {
    const list = groups.get(c.group) ?? [];
    list.push(c);
    groups.set(c.group, list);
  }
  return [...groups];
}

/**
 * Render the sound choices into `box`: one chip per sound, the student's own
 * first, then "Create a tone" (when `makeTone` is given) and "Add your sounds".
 */
export function renderSoundPicker(
  box: HTMLElement,
  player: SimplePlayer,
  sounds: Sounds,
  kind: Kind,
  pick: SoundPick | null,
  onPick: (pick: SoundPick) => void,
  makeTone?: () => void,
): void {
  box.replaceChildren();
  // The tone being tried in New mapping is offered with the others, so it stays chosen.
  const made = madeToneChoices(player.layers);
  if (pick && recipeOf(pick.choice.sound) && !made.some((c) => soundKey(c.sound) === soundKey(pick.choice.sound))) made.unshift(pick.choice);
  const groups = grouped([...made, ...pickableChoices(player.library)]);
  let chips = h('div', { class: 'chips' });
  for (const [group, choices] of groups) {
    chips = h('div', { class: 'chips' });
    for (const c of choices) {
      const chosen = !!pick && soundKey(pick.choice.sound) === soundKey(c.sound);
      const b = h('button', { type: 'button', class: 'chip', textContent: c.name, attrs: { 'aria-pressed': String(chosen) } });
      b.addEventListener('click', () => onPick({ choice: c, preset: c.presets?.[0], melody: kind === 'event' && c.kind !== 'file' ? 'up' : 'same' }));
      chips.append(b);
    }
    // Group names only help once there is more than one group.
    box.append(groups.length > 1 ? h('div', { class: 'chip-group' }, h('p', { class: 'chip-group-label', textContent: group }), chips) : chips);
  }
  // "Create a tone" and "Add your sounds" end the last row of chips.
  if (makeTone) {
    const create = h('button', { type: 'button', class: 'text-button more make-tone', textContent: 'Create a tone' });
    create.title = 'Make your own tone: its character, brightness, thickness, movement and octave.';
    create.addEventListener('click', makeTone);
    chips.append(create);
  }
  const add = h('button', { type: 'button', class: 'text-button more', textContent: 'Add your sounds' });
  add.title = 'WAV, MP3, a pack (folder or .zip), a SoundFont (.sf2) or an SFZ. You can also drop files on the page.';
  add.addEventListener('click', () => sounds.pickFiles());
  chips.append(add);
  if (!chips.parentElement) box.append(chips);
}
