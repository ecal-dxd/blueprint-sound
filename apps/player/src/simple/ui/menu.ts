// The parts that float over the page, on squircles. Top right: the four body
// Presets, always in view, and a black circle (SimData is live; grey while it
// is not) that opens the connection in words, the volume, and the key and
// scale of a Layers Scene. At the bottom, while a Scene is open: its name and
// New or upload on the left (studio.ts handles the name), Save Scene on the right.
import { PRESETS } from 'blueprint-sound';
import type { BioStatus } from 'blueprint-sound';
import { currentPreset } from '../../ui/signals.js';
import { byId, h } from '../../ui/dom.js';
import { MOOD_LABELS, simpleStatus } from '../mood.js';
import type { SimplePlayer } from '../simple-player.js';

/** What the circle means, in words, at the top of the open menu. */
const CONNECTION: Record<ReturnType<typeof simpleStatus>['pill'], string> = {
  live: 'SimData is live.',
  demo: 'Using the demo body.',
  connecting: 'Looking for SimData…',
  offline: "Can't reach SimData.",
};

export interface Menu {
  /** The Scene's key and scale show only while a Scene is open. */
  setSceneOpen(open: boolean): void;
  close(): void;
}

export function mountMenu(player: SimplePlayer, onLeave: () => void): Menu {
  const menu = byId('menu');
  const button = byId<HTMLButtonElement>('menu-button');
  const panel = byId('menu-panel');
  const pill = byId('pill');
  const connection = byId('menu-connection');
  const presetBox = byId('presets');
  const bodyNote = byId('body-note');
  const useSimData = byId<HTMLButtonElement>('use-simdata');
  const volume = byId<HTMLInputElement>('volume');
  const sceneGroup = byId('menu-scene');
  const save = byId<HTMLButtonElement>('save');
  const leave = byId<HTMLButtonElement>('leave');
  const error = byId('save-error');

  // ---------------------------------------------------------------- open

  const isOpen = () => button.getAttribute('aria-expanded') === 'true';
  const setOpen = (open: boolean) => {
    button.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
    menu.dataset.open = String(open);
  };
  button.addEventListener('click', () => setOpen(!isOpen()));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    button.focus();
  });
  // A tap or click anywhere else closes it (the Presets in the bar don't).
  document.addEventListener('pointerdown', (e) => {
    if (isOpen() && !menu.contains(e.target as Node)) setOpen(false);
  });

  // ---------------------------------------------------------------- connection

  const renderStatus = (s: BioStatus) => {
    const view = simpleStatus(s);
    pill.textContent = view.pillText;
    menu.dataset.connection = view.pill;
    connection.textContent = CONNECTION[view.pill];
    const demo = s.source === 'demo';
    bodyNote.textContent = demo
      ? 'The body buttons change the demo body in this page.'
      : 'The body buttons change SimData for every page and phone connected to it.';
    // The demo body is remembered between visits: always offer the way back.
    useSimData.hidden = !demo;
    for (const b of presetBox.querySelectorAll('button')) b.disabled = s.connection !== 'live';
  };
  useSimData.addEventListener('click', () => player.connectTo(false));
  player.on('status', renderStatus);

  // ---------------------------------------------------------------- body

  const presets = PRESETS.map((preset) => {
    const b = h('button', { type: 'button', class: 'menu-preset', textContent: MOOD_LABELS[preset], attrs: { 'aria-pressed': 'false', 'data-preset': preset } });
    b.addEventListener('click', () => player.setPreset(preset));
    presetBox.append(b);
    return { preset, b };
  });
  setInterval(() => {
    const active = currentPreset(player.bio);
    for (const { preset, b } of presets) b.setAttribute('aria-pressed', String(preset === active));
  }, 300);
  renderStatus(player.bio.status);

  // ---------------------------------------------------------------- volume

  volume.value = String(player.prefs.volume);
  volume.addEventListener('input', () => player.setVolume(Number(volume.value)));

  // ---------------------------------------------------------------- scene

  save.addEventListener('click', () => {
    error.hidden = true;
    player.download().catch((err: unknown) => {
      error.hidden = false;
      error.textContent = `The Scene could not be saved: ${err instanceof Error ? err.message : String(err)}`;
    });
  });
  leave.addEventListener('click', () => {
    setOpen(false);
    player.close();
    onLeave();
  });

  return {
    setSceneOpen(open) {
      sceneGroup.hidden = !open;
      error.hidden = true;
    },
    close: () => setOpen(false),
  };
}
