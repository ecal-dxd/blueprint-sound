// Layers mode: what an open mapping can change about its sound. The sound
// itself stays (remove the mapping and create another to change it); its
// note, its SoundFont preset and, for an event, which note it plays each time.
import type { Item } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { h, nextId, select } from '../../ui/dom.js';
import type { LayersBase } from '../layers.js';
import { MELODIES, type Melody } from '../layers-kit.js';
import { noteSlider } from './note-slider.js';

/** Short words for the melody, so the four fit side by side. */
export const MELODY_SHORT: Record<Melody, string> = {
  same: 'Same',
  up: 'Up',
  down: 'Down',
  random: 'Random',
};

/** The sound fields of an open Layers mapping, or null when it has no layer. */
export function layerOptions(player: SimplePlayer, item: Item): HTMLElement | null {
  const layer = player.layers.find((l) => l.id === item.mapping.to);
  if (!layer) return null;
  const box = h('div', { class: 'layer-options' });
  const choice = player.library.choices().find((c) => 'file' in c.sound && 'file' in layer.sound && c.sound.file === layer.sound.file);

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
  box.append(
    noteSlider({
      key: base?.key,
      scale: base?.scale,
      note: layer.note,
      own: 'tone' in layer.sound || choice?.kind !== 'file' ? 'Default' : 'As recorded',
      onChange: (note) => player.updateLayer(layer.id, { note }),
    }),
  );

  if (layer.play === 'once') {
    const labelId = nextId('d-melody');
    const current = layer.melody ?? 'same';
    const group = h('div', { class: 'segmented', attrs: { role: 'radiogroup', 'aria-labelledby': labelId } });
    for (const m of MELODIES) {
      const b = h('button', { type: 'button', textContent: MELODY_SHORT[m], attrs: { role: 'radio', 'aria-checked': String(m === current) } });
      b.addEventListener('click', () => player.updateLayer(layer.id, { melody: m }));
      group.append(b);
    }
    box.append(h('div', { class: 'field' }, h('span', { class: 'field-label', id: labelId, textContent: 'Each time' }), group));
  }

  const problem = (player.instrument as { problems?: ReadonlyMap<string, string> } | null)?.problems?.get(layer.id);
  if (problem) box.append(h('p', { class: 'line-note warn', textContent: problem }));
  return box;
}

/** "Listen": plays the mapping's sound once. */
export function listenButton(player: SimplePlayer, item: Item): HTMLButtonElement | null {
  const layer = player.layers.find((l) => l.id === item.mapping.to);
  if (!layer) return null;
  const listen = h('button', { type: 'button', class: 'text-button', textContent: 'Listen' });
  listen.addEventListener('click', () => {
    player.preview(layer).catch((err: unknown) => {
      listen.textContent = 'Could not play';
      listen.title = err instanceof Error ? err.message : String(err);
    });
  });
  return listen;
}
