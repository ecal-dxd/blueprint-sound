// Layers mode, the sound step of "New mapping": the built-in tones and the
// sounds the student added (files, packs, SoundFonts, SFZ), as plain chips.
// The starter pack is not offered (see pickableChoices). The note, preset and
// melody are changed later, in the open mapping.
import type { Kind } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { h } from '../../ui/dom.js';
import { layerName, pickableChoices, soundKey } from '../layers.js';
import { TONE_HINTS, type Layer, type Melody, type SoundChoice } from '../layers-kit.js';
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

/** Render the sound choices into `box`: one chip per sound, the student's own first, then "Add your sounds". */
export function renderSoundPicker(
  box: HTMLElement,
  player: SimplePlayer,
  sounds: Sounds,
  kind: Kind,
  pick: SoundPick | null,
  onPick: (pick: SoundPick) => void,
): void {
  box.replaceChildren();
  const groups = grouped(pickableChoices(player.library));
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
  // "Add your sounds" ends the last row of chips.
  const add = h('button', { type: 'button', class: 'text-button more', textContent: 'Add your sounds' });
  add.title = 'WAV, MP3, a pack (folder or .zip), a SoundFont (.sf2) or an SFZ. You can also drop files on the page.';
  add.addEventListener('click', () => sounds.pickFiles());
  chips.append(add);
  if (!chips.parentElement) box.append(chips);
}
