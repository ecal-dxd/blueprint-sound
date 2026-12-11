// Layers mode: the sound part of an open mapping line. Change the sound, the
// SoundFont preset, the note and (events) which notes it plays; listen to it.
import type { Item } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { h, nextId, select } from '../../ui/dom.js';
import { layerName, MELODY_LABELS, noteOptions, soundKey, type LayersBase } from '../layers.js';
import { MELODIES, type Layer, type Melody } from '../layers-kit.js';

export interface LayerFields {
  /** The "Sound" field, beside the body part. */
  sound: HTMLElement;
  /** Preset, note, melody and Listen. */
  options: HTMLElement;
}

export function layerFields(player: SimplePlayer, item: Item, soundId: string): LayerFields {
  const layer = player.layers.find((l) => l.id === item.mapping.to);
  const choices = player.library.choices();
  if (!layer) {
    return { sound: h('div', { class: 'field' }, h('span', { class: 'field-label', textContent: 'Sound' }), h('p', { class: 'muted', textContent: 'This mapping has no layer.' })), options: h('div') };
  }
  const current = soundKey('file' in layer.sound ? { file: layer.sound.file } : layer.sound);
  const options = choices.map((c) => ({ value: soundKey('file' in c.sound ? { file: c.sound.file } : c.sound), label: c.name, group: c.group }));
  if (!options.some((o) => o.value === current)) {
    options.unshift({ value: current, label: `${layer.name} (not here: add it again)`, group: 'Missing' });
  }
  const soundSelect = select(options, current, { id: soundId });
  soundSelect.addEventListener('change', () => {
    const choice = choices.find((c) => soundKey('file' in c.sound ? { file: c.sound.file } : c.sound) === soundSelect.value);
    if (!choice) return;
    const preset = choice.presets?.[0];
    const sound = choice.kind === 'soundfont' && 'file' in choice.sound ? { file: choice.sound.file, preset } : choice.sound;
    player.updateLayer(layer.id, { sound, name: layerName(choice, preset) });
  });

  const box = h('div', { class: 'detail-row layer-options' });
  const choice = choices.find((c) => 'file' in c.sound && 'file' in layer.sound && c.sound.file === layer.sound.file);
  if (choice?.kind === 'soundfont' && choice.presets?.length && 'file' in layer.sound) {
    const id = nextId('d-preset');
    const presets = select(choice.presets.map((p) => ({ value: p, label: p })), layer.sound.preset ?? choice.presets[0]!, { id });
    presets.addEventListener('change', () => {
      if (!('file' in layer.sound)) return;
      player.updateLayer(layer.id, { sound: { file: layer.sound.file, preset: presets.value }, name: presets.value });
    });
    box.append(h('div', { class: 'field' }, h('label', { htmlFor: id, textContent: 'Preset' }), presets));
  }

  const base = player.base as LayersBase | null;
  const noteId = nextId('d-note');
  const own = 'tone' in layer.sound || choice?.kind !== 'file' ? 'Default' : 'As recorded';
  const notes = select(
    [{ value: '', label: own }, ...noteOptions(base?.key, base?.scale).map((n) => ({ value: String(n.value), label: n.inScale ? `${n.label} ·` : n.label }))],
    layer.note === undefined ? '' : String(layer.note),
    { id: noteId },
  );
  notes.addEventListener('change', () => {
    const patch: Partial<Layer> = { note: notes.value === '' ? undefined : Number(notes.value) };
    player.updateLayer(layer.id, patch);
  });
  box.append(h('div', { class: 'field' }, h('label', { htmlFor: noteId, textContent: 'Note' }), notes));

  if (layer.play === 'once') {
    const melodyId = nextId('d-melody');
    const melody = select(MELODIES.map((m) => ({ value: m, label: MELODY_LABELS[m] })), layer.melody ?? 'same', { id: melodyId });
    melody.addEventListener('change', () => player.updateLayer(layer.id, { melody: melody.value as Melody }));
    box.append(h('div', { class: 'field' }, h('label', { htmlFor: melodyId, textContent: 'Each time' }), melody));
  }

  const listen = h('button', { type: 'button', class: 'button small listen', textContent: 'Listen' });
  listen.addEventListener('click', () => {
    player.preview(layer).catch((err: unknown) => {
      listen.textContent = 'Could not play';
      listen.title = err instanceof Error ? err.message : String(err);
    });
  });
  box.append(listen);

  const problem = (player.instrument as { problems?: ReadonlyMap<string, string> } | null)?.problems?.get(layer.id);
  const sound = h(
    'div',
    { class: 'field' },
    h('label', { htmlFor: soundId, textContent: layer.play === 'hold' ? 'Sound (holds)' : 'Sound (plays once)' }),
    soundSelect,
    problem ? h('p', { class: 'note warn', textContent: problem }) : null,
  );
  return { sound, options: box };
}
