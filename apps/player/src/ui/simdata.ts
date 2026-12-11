// SimData controls: Presets, pause, detach and normalize. They change the
// simulator for everyone connected to it, so the panel says so.
import { PRESETS } from 'blueprint-sound';
import type { BioStatus, PresetKey } from 'blueprint-sound';
import type { Player } from '../player.js';
import { describeStatus } from '../logic/status-text.js';
import { byId, h } from './dom.js';
import { currentPreset } from './signals.js';

export const PRESET_LABELS: Record<PresetKey, string> = {
  baseline: 'Baseline',
  meditation: 'Meditation',
  stress: 'Stress',
  drowsiness: 'Drowsiness',
};

const SHARED_NOTE =
  'These buttons change SimData itself, for everyone connected to it: your other pages and phones, and anyone else using the same SimData.';
const DEMO_NOTE = 'Demo is on: these buttons change only the demo inside this page.';

export function mountSimDataControls(player: Player) {
  const note = byId('simdata-note');
  const presetBox = byId('preset-buttons');
  const pause = byId<HTMLButtonElement>('sim-pause');
  const detach = byId<HTMLButtonElement>('sim-detach');
  const normalize = byId<HTMLButtonElement>('sim-normalize');
  // The connection bar announces the status; this copy is for eyes only, next
  // to the buttons, because on a phone the bar is far up the page.
  const simStatus = byId('sim-status');

  const presetButtons = PRESETS.map((preset) => {
    const b = h('button', { type: 'button', textContent: PRESET_LABELS[preset], attrs: { 'aria-pressed': 'false' } });
    b.addEventListener('click', () => player.send({ type: 'SET_PRESET', preset }));
    presetBox.append(b);
    return { preset, b };
  });

  pause.addEventListener('click', () => player.send({ type: 'SET_PAUSED', paused: !player.bio.status.paused }));
  detach.addEventListener('click', () => player.send({ type: 'TRIGGER_ARTIFACT', artifact: 'detach' }));
  normalize.addEventListener('click', () => player.send({ type: 'TRIGGER_ARTIFACT', artifact: 'none' }));

  const render = (status: BioStatus) => {
    const live = status.connection === 'live';
    const demo = status.source === 'demo';
    note.textContent = demo ? DEMO_NOTE : SHARED_NOTE;
    note.classList.toggle('warn', !demo);
    for (const { b } of presetButtons) b.disabled = !live;
    pause.disabled = detach.disabled = normalize.disabled = !live;
    pause.textContent = status.paused ? `Play ${demo ? 'the demo' : 'SimData'}` : `Pause ${demo ? 'the demo' : 'SimData'}`;
    detach.disabled = !live || status.detached;
    const view = describeStatus(status);
    simStatus.textContent = view.message ?? '';
    simStatus.dataset.tone = view.tone;
  };
  player.on('status', render);
  render(player.bio.status);

  // The active Preset comes from the stream (anyone can change it), so poll it.
  setInterval(() => {
    const active = currentPreset(player.bio);
    for (const { preset, b } of presetButtons) b.setAttribute('aria-pressed', String(preset === active));
  }, 300);
}
