// The first window: New Scene or Upload a Scene (and Continue, when a Scene
// from an earlier visit is saved). The first click also starts the sound,
// because phones only allow audio after a tap.
//
// A new Scene is always a Layers Scene with the built-in tones (students can
// add their own sounds). The example instruments are not offered here any
// more; a saved Scene that uses one still opens.
import type { BioStatus } from 'blueprint-sound';
import { byId } from '../../ui/dom.js';
import type { SimplePlayer } from '../simple-player.js';
import { LAYERS_ID } from '../layers-kit.js';

export interface Welcome {
  show(): void;
  hide(): void;
  /** Show an error on the first window. */
  fail(message: string): void;
}

export function mountWelcome(player: SimplePlayer, onOpen: () => void): Welcome {
  const welcome = byId('welcome');
  const newScene = byId<HTMLButtonElement>('new-scene');
  const openScene = byId<HTMLButtonElement>('open-scene');
  const cont = byId<HTMLButtonElement>('continue');
  const file = byId<HTMLInputElement>('scene-file');
  const error = byId('welcome-error');
  const statusText = byId('welcome-status-text');
  const demo = byId<HTMLButtonElement>('welcome-demo');
  const simdata = byId<HTMLButtonElement>('welcome-simdata');

  const fail = (message: string) => {
    error.hidden = false;
    error.textContent = message;
  };

  const startSound = () => {
    player.startSound().catch((err: unknown) => {
      console.error(err);
      fail('This browser could not start sound. Reload the page and try again.');
    });
  };

  newScene.addEventListener('click', () => {
    startSound();
    error.hidden = true;
    void player.newScene(LAYERS_ID, 'My Scene');
    onOpen();
  });

  openScene.addEventListener('click', () => {
    startSound();
    error.hidden = true;
    file.click();
  });

  file.addEventListener('change', () => {
    const chosen = file.files?.[0];
    file.value = '';
    if (!chosen) return;
    player.openFile(chosen).then(onOpen, (err: unknown) => {
      fail(`This file can't be opened: ${err instanceof Error ? err.message : String(err)}`);
    });
  });

  cont.addEventListener('click', () => {
    const draft = player.draft;
    if (!draft) return;
    startSound();
    void player.open(draft);
    onOpen();
  });

  demo.addEventListener('click', () => player.connectTo(true));
  simdata.addEventListener('click', () => player.connectTo(false));

  const renderStatus = (s: BioStatus) => {
    const isDemo = s.source === 'demo';
    if (s.connection === 'live') statusText.textContent = isDemo ? 'Using the demo body (no SimData needed).' : 'SimData is live on this laptop.';
    else if (s.connection === 'connecting') statusText.textContent = isDemo ? 'Starting the demo body…' : 'Looking for SimData…';
    else statusText.textContent = isDemo ? 'The demo body stopped. Reload the page.' : "Can't reach SimData. Open it on this laptop, or use the demo body.";
    demo.hidden = isDemo || s.connection === 'live';
    simdata.hidden = !isDemo;
    welcome.dataset.connection = s.connection;
  };
  player.on('status', renderStatus);
  renderStatus(player.bio.status);

  return {
    show() {
      welcome.hidden = false;
      const draft = player.draft;
      cont.hidden = !draft;
      if (draft) cont.textContent = `Continue “${draft.name}” (${player.labelOf(draft)})`;
    },
    hide() {
      welcome.hidden = true;
    },
    fail,
  };
}
