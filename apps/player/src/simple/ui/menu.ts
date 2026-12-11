// The menu that floats at the top right, on a squircle. Closed, it shows one
// word for the connection (Live, Demo body, No SimData). Open, it holds the
// few things that are not about one mapping: the body (Presets), the volume,
// and the Scene file (save it, or go back to New or upload).
import { PRESETS } from 'blueprint-sound';
import type { BioStatus } from 'blueprint-sound';
import { currentPreset } from '../../ui/signals.js';
import { byId, h } from '../../ui/dom.js';
import { MOOD_LABELS, simpleStatus } from '../mood.js';
import type { SimplePlayer } from '../simple-player.js';

export interface Menu {
  /** The Scene part shows only while a Scene is open. */
  setSceneOpen(open: boolean): void;
  close(): void;
}

export function mountMenu(player: SimplePlayer, onLeave: () => void): Menu {
  const menu = byId('menu');
  const button = byId<HTMLButtonElement>('menu-button');
  const panel = byId('menu-panel');
  const pill = byId('pill');
  const presetBox = byId('presets');
  const bodyNote = byId('body-note');
  const useSimData = byId<HTMLButtonElement>('use-simdata');
  const volume = byId<HTMLInputElement>('volume');
  const sceneGroup = byId('menu-scene');
  const save = byId<HTMLButtonElement>('save');
  const leave = byId<HTMLButtonElement>('leave');
  const error = byId('menu-error');

  // ---------------------------------------------------------------- open

  const isOpen = () => button.getAttribute('aria-expanded') === 'true';
  const setOpen = (open: boolean) => {
    button.setAttribute('aria-expanded', String(open));
    panel.hidden = !open;
    menu.dataset.open = String(open);
    if (!open) error.hidden = true;
  };
  button.addEventListener('click', () => setOpen(!isOpen()));
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !isOpen()) return;
    setOpen(false);
    button.focus();
  });
  // A tap or click anywhere else closes it.
  document.addEventListener('pointerdown', (e) => {
    if (isOpen() && !menu.contains(e.target as Node)) setOpen(false);
  });

  // ---------------------------------------------------------------- connection

  const renderStatus = (s: BioStatus) => {
    const view = simpleStatus(s);
    pill.textContent = view.pillText;
    pill.dataset.pill = view.pill;
    const demo = s.source === 'demo';
    bodyNote.textContent = demo ? 'Changes the demo body in this page.' : 'Changes SimData for every page and phone connected to it.';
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
    player.download().then(
      () => setOpen(false),
      (err: unknown) => {
        error.hidden = false;
        error.textContent = `The Scene could not be saved: ${err instanceof Error ? err.message : String(err)}`;
      },
    );
  });
  leave.addEventListener('click', () => {
    setOpen(false);
    player.close();
    onLeave();
  });

  return {
    setSceneOpen(open) {
      sceneGroup.hidden = !open;
    },
    close: () => setOpen(false),
  };
}
