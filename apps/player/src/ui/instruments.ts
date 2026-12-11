// The instrument picker: four radio cards with one-line descriptions.
import type { InstrumentId } from 'blueprint-sound';
import type { InstrumentState, Player } from '../player.js';
import { instruments, INSTRUMENT_IDS } from '../toolkit.js';
import { byId, h } from './dom.js';

export function instrumentStatusText(state: InstrumentState, audioStarted: boolean): string {
  const label = instruments[state.id].label;
  if (state.error) return state.error;
  if (!audioStarted) return 'Tap "Tap to start sound" to hear it.';
  if (state.loading) return `Loading ${label}…`;
  if (state.instrument) return `Playing ${label}.`;
  return '';
}

export function mountInstruments(player: Player) {
  const list = byId('instrument-list');
  const status = byId('instrument-status');
  const radios = new Map<InstrumentId, HTMLInputElement>();

  for (const id of INSTRUMENT_IDS) {
    if (id === 'layers') continue; // Layers needs your sounds: it lives in the Simple view
    const def = instruments[id];
    const descId = `inst-desc-${id}`;
    const radio = h('input', {
      type: 'radio',
      name: 'instrument',
      value: id,
      checked: id === player.selected,
      attrs: { 'aria-describedby': descId },
    });
    radio.addEventListener('change', () => {
      if (radio.checked) void player.selectInstrument(id);
    });
    radios.set(id, radio);
    list.append(
      h(
        'label',
        { class: 'inst-card' },
        radio,
        h('span', { class: 'inst-text' }, h('span', { class: 'inst-name', textContent: def.label }), h('span', { class: 'inst-desc', id: descId, textContent: def.description })),
      ),
    );
  }

  const render = (state: InstrumentState) => {
    const radio = radios.get(state.id);
    if (radio && !radio.checked) radio.checked = true;
    status.textContent = instrumentStatusText(state, !!player.audio);
    status.dataset.tone = state.error ? 'error' : 'ok';
  };
  player.on('instrument', render);
  player.on('audio', () => render(player.state));
  render(player.state);
}
