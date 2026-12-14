// Layers mode: what an open mapping can change about its sound. The sound
// itself stays (remove the mapping and create another to change it), except
// a tone the student made ("Change this tone" opens Create a tone again); its
// note, its SoundFont preset and, for an event, which note it plays each time.
// Then what else a signal changes in it: pitch, brightness, pan, space.
import type { Mapping, ReadableName } from 'blueprint-sound';
import { BODY_SIGNALS, bodyName, type Item } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { h, nextId, select } from '../../ui/dom.js';
import { amountOf, amountRange, amountText, modulationOf, modulationsOf, type LayersBase } from '../layers.js';
import { describeRecipe, LAYER_PARAM_LABELS, LAYER_PARAMS, MELODIES, recipeOf, type Layer, type LayerParam, type Melody } from '../layers-kit.js';
import { openToneMaker } from './tone-maker.js';
import { filledRange } from './range-fill.js';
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

  const recipe = recipeOf(layer.sound);
  if (recipe) box.append(toneLine(player, item, layer));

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

  // A background plays with no data: nothing follows the body.
  if (item.kind !== 'background') box.append(modulations(player, item, layer));

  const problem = (player.instrument as { problems?: ReadonlyMap<string, string> } | null)?.problems?.get(layer.id);
  if (problem) box.append(h('p', { class: 'line-note warn', textContent: problem }));
  return box;
}

/**
 * A tone the student made: a few words on it, and "Change this tone". The
 * window plays the changes live in the Scene ("With Breath"); closing it
 * without "Use this tone" puts the tone back as it was.
 */
function toneLine(player: SimplePlayer, item: Item, layer: Layer): HTMLElement {
  const recipe = recipeOf(layer.sound)!;
  const change = h('button', { type: 'button', class: 'text-button', textContent: 'Change this tone' });
  change.addEventListener('click', () => {
    const before = { sound: layer.sound, name: layer.name };
    let changed = false;
    const putBack = () => {
      if (!changed) return;
      changed = false;
      player.updateLayer(layer.id, before);
    };
    openToneMaker(player, {
      kind: layer.play === 'hold' ? 'signal' : 'event',
      recipe,
      name: layer.name,
      note: layer.note,
      follow: {
        label: bodyName(item),
        play: (sound) => {
          changed = true;
          player.updateLayer(layer.id, { sound });
        },
        stop: putBack,
      },
      onUse: (sound, name) => {
        changed = false;
        player.updateLayer(layer.id, { sound, name });
      },
      onClose: (used) => {
        if (!used) putBack();
      },
    });
  });
  return h('p', { class: 'creator-hint tone-line' }, h('span', { textContent: `Your tone: ${describeRecipe(recipe).toLowerCase()}` }), change);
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

/** Signals an event line's modulation can follow: the everyday ones first. */
const MOD_SIGNALS = BODY_SIGNALS.filter((c) => !c.more).map((c) => ({ value: c.name, label: c.label }));

/**
 * "Also changes": the layer's modulations, one thin Amount slider each, and
 * chips to add the ones it has not got yet. On a signal line they follow the
 * line's signal; on an event line each picks its signal (Calm to start).
 */
export function modulations(player: SimplePlayer, item: Item, layer: Layer): HTMLElement {
  const mods = modulationsOf(player.items, layer.id);
  const has = new Set(mods.map((m) => modulationOf(m)!.param));
  const labelId = nextId('d-mods');
  const box = h('div', { class: 'mods', attrs: { role: 'group', 'aria-labelledby': labelId } });
  box.append(h('p', { class: 'step-h', id: labelId, textContent: 'Also changes' }));

  for (const param of LAYER_PARAMS) {
    const mod = mods.find((m) => modulationOf(m)!.param === param);
    if (mod) box.append(modRow(player, item, mod, param));
  }

  const missing = LAYER_PARAMS.filter((p) => !has.has(p));
  if (missing.length) {
    const chips = h('div', { class: 'chips' });
    for (const param of missing) {
      const chip = h('button', { type: 'button', class: 'chip', textContent: `+ ${LAYER_PARAM_LABELS[param]}` });
      chip.addEventListener('click', () => {
        const added = player.addModulation(layer.id, param);
        // The line was drawn again: put the finger on the new slider.
        if (added) document.querySelector<HTMLElement>(`.mod-row[data-id="${added.id}"] input[type='range']`)?.focus();
      });
      chips.append(chip);
    }
    box.append(chips);
  }
  return box;
}

function modRow(player: SimplePlayer, parent: Item, mod: Item, param: LayerParam): HTMLElement {
  const id = nextId('d-amount');
  const amount = amountOf(param, (mod.mapping as { outRange?: [number, number] }).outRange);
  const name = LAYER_PARAM_LABELS[param];
  const out = h('output', { class: 'value', attrs: { for: id }, textContent: amountText(param, amount) });
  const input = filledRange(h('input', { type: 'range', id, min: '0', max: '1', step: '0.01', value: String(amount) }));
  input.setAttribute('aria-valuetext', amountText(param, amount));
  input.addEventListener('input', () => {
    const a = Number(input.value);
    out.textContent = amountText(param, a);
    input.setAttribute('aria-valuetext', out.textContent);
    player.update(mod.id, { outRange: amountRange(param, a) }, false);
  });

  const remove = h(
    'button',
    { type: 'button', class: 'icon-button line-action mod-remove', title: 'Remove', attrs: { 'aria-label': `Remove ${name.toLowerCase()}` } },
    cross(),
  );
  remove.addEventListener('click', () => player.remove(mod.id));

  // An event has no signal of its own: say which one moves this.
  let signal: HTMLElement | null = null;
  if (parent.kind === 'event') {
    const selectId = nextId('d-mod-from');
    const now = (mod.mapping as Mapping).from;
    const from = select(MOD_SIGNALS, now, { id: selectId, class: 'mod-from' });
    if (!MOD_SIGNALS.some((s) => s.value === now)) from.prepend(new Option(now, now, true, true));
    from.setAttribute('aria-label', `${name} follows`);
    from.addEventListener('change', () => player.update(mod.id, { from: from.value as ReadableName }));
    signal = from;
  }

  return h(
    'div',
    { class: 'field slider-field mod-row', attrs: { 'data-id': mod.id, 'data-param': param } },
    h('div', { class: 'slider-head' }, h('label', { htmlFor: id, textContent: name }), signal, h('span', { class: 'mod-end' }, out, remove)),
    input,
  );
}

function cross(): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M7 7l10 10M17 7L7 17');
  svg.append(path);
  return svg;
}
