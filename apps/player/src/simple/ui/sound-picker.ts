// Layers mode, step 2 of "New mapping": choose the sound this mapping adds.
// Your sounds come first (files, packs, SoundFonts, SFZ), then the built-in
// ones. A chosen sound shows its options: the SoundFont preset, the note and,
// for an event, which notes it plays. "Listen" plays it once.
import type { Kind } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { h, nextId, select } from '../../ui/dom.js';
import { layerName, MELODY_LABELS, noteOptions, soundKey, type LayersBase } from '../layers.js';
import { MELODIES, TONE_HINTS, type Layer, type Melody, type SoundChoice } from '../layers-kit.js';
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

function hintOf(c: SoundChoice): string {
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

/** The options of a chosen sound: preset, note, melody, Listen. */
export function pickOptions(player: SimplePlayer, kind: Kind, pick: SoundPick, onChange: (pick: SoundPick) => void): HTMLElement {
  const box = h('div', { class: 'pick-options' });
  const base = player.base as LayersBase | null;
  if (pick.choice.kind === 'soundfont' && pick.choice.presets?.length) {
    const id = nextId('preset');
    const presets = select(pick.choice.presets.map((p) => ({ value: p, label: p })), pick.preset ?? pick.choice.presets[0]!, { id });
    presets.addEventListener('change', () => onChange({ ...pick, preset: presets.value }));
    box.append(h('div', { class: 'field' }, h('label', { htmlFor: id, textContent: 'Preset' }), presets));
  }
  const noteId = nextId('note');
  const own = pick.choice.kind === 'file' ? 'As recorded' : 'Default (D4)';
  const notes = select(
    [{ value: '', label: own }, ...noteOptions(base?.key, base?.scale).map((n) => ({ value: String(n.value), label: n.inScale ? `${n.label} ·` : n.label }))],
    pick.note === undefined ? '' : String(pick.note),
    { id: noteId },
  );
  notes.addEventListener('change', () => onChange({ ...pick, note: notes.value === '' ? undefined : Number(notes.value) }));
  box.append(h('div', { class: 'field' }, h('label', { htmlFor: noteId, textContent: 'Note' }), notes));
  if (kind === 'event') {
    const melodyId = nextId('melody');
    const melody = select(MELODIES.map((m) => ({ value: m, label: MELODY_LABELS[m] })), pick.melody, { id: melodyId });
    melody.addEventListener('change', () => onChange({ ...pick, melody: melody.value as Melody }));
    box.append(h('div', { class: 'field' }, h('label', { htmlFor: melodyId, textContent: 'Each time' }), melody));
  }
  const listen = h('button', { type: 'button', class: 'button small listen', textContent: 'Listen' });
  listen.addEventListener('click', () => {
    listen.disabled = true;
    player
      .preview(layerOfPick(pick, kind))
      .catch((err: unknown) => {
        listen.textContent = 'Could not play';
        listen.title = err instanceof Error ? err.message : String(err);
      })
      .finally(() => setTimeout(() => (listen.disabled = false), 300));
  });
  box.append(listen);
  return box;
}

/** Render the sound choices into `box`. */
export function renderSoundPicker(
  box: HTMLElement,
  player: SimplePlayer,
  sounds: Sounds,
  kind: Kind,
  pick: SoundPick | null,
  onPick: (pick: SoundPick) => void,
): void {
  box.replaceChildren();
  const add = h('button', { type: 'button', class: 'button small', textContent: 'Add your sounds…' });
  add.addEventListener('click', () => sounds.pickFiles());
  const tools = h('div', { class: 'picker-tools' }, add);
  if (sounds.canPickFolder) {
    const folder = h('button', { type: 'button', class: 'text-button', textContent: 'Add a folder' });
    folder.addEventListener('click', () => sounds.pickFolder());
    tools.append(folder);
  }
  tools.append(h('span', { class: 'muted small', textContent: 'WAV, MP3, a pack (folder or .zip), a SoundFont (.sf2) or an SFZ. You can also drop files here.' }));
  box.append(tools);

  const wanted = kind === 'signal' ? 'hold' : 'once';
  for (const [group, choices] of grouped(player.library.choices())) {
    const wrap = h('div', { class: 'choice-group' }, h('p', { class: 'group-label', textContent: group }));
    const grid = h('div', { class: 'sound-grid' });
    for (const c of choices) {
      const chosen = !!pick && soundKey(pick.choice.sound) === soundKey(c.sound);
      const b = h(
        'button',
        { type: 'button', class: 'pick', attrs: { 'aria-pressed': String(chosen) } },
        h('span', { class: 'pick-title' }, c.name, c.suits === wanted ? h('span', { class: 'badge', textContent: 'Fits' }) : null),
        h('span', { class: 'pick-text', textContent: hintOf(c) }),
      );
      b.addEventListener('click', () => onPick({ choice: c, preset: c.presets?.[0], melody: pick?.melody ?? (kind === 'event' && c.kind !== 'file' ? 'up' : 'same') }));
      grid.append(b);
    }
    wrap.append(grid);
    box.append(wrap);
  }
}
