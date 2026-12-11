// The first window: New Scene or Upload a Scene (and Continue, when a Scene
// from an earlier visit is saved). The first click also starts the sound,
// because phones only allow audio after a tap.
import { INSTRUMENT_IDS } from 'blueprint-sound';
import type { BioStatus, InstrumentId } from 'blueprint-sound';
import { instruments } from '../../toolkit.js';
import { byId, h } from '../../ui/dom.js';
import type { SimplePlayer } from '../simple-player.js';
import { LAYERS_ID } from '../layers-kit.js';

/** One plain line per ready-made instrument, shorter than the package's descriptions. */
const SHORT: Record<Exclude<InstrumentId, typeof LAYERS_ID>, string> = {
  'heart-breath': 'A soft beat on each heartbeat and a drone that breathes.',
  'band-choir': 'Six voices, one for each brain band, from deep to high.',
  'mood-pad': 'A warm chord pad that turns from tense to open.',
  'drone-pack': 'Four looping layers in D that fade in and out.',
};

export interface Welcome {
  show(): void;
  hide(): void;
  /** Show an error on the first window. */
  fail(message: string): void;
}

export function mountWelcome(player: SimplePlayer, onOpen: () => void): Welcome {
  const welcome = byId('welcome');
  const stepStart = byId('step-start');
  const stepInstrument = byId('step-instrument');
  const newScene = byId<HTMLButtonElement>('new-scene');
  const openScene = byId<HTMLButtonElement>('open-scene');
  const cont = byId<HTMLButtonElement>('continue');
  const file = byId<HTMLInputElement>('scene-file');
  const error = byId('welcome-error');
  const statusText = byId('welcome-status-text');
  const demo = byId<HTMLButtonElement>('welcome-demo');
  const simdata = byId<HTMLButtonElement>('welcome-simdata');
  const back = byId<HTMLButtonElement>('back');
  const name = byId<HTMLInputElement>('new-name');
  const grid = byId('instrument-choices');
  const layers = byId<HTMLButtonElement>('layers-scene');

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
    stepStart.hidden = true;
    stepInstrument.hidden = false;
    layers.focus();
  });

  back.addEventListener('click', () => {
    stepInstrument.hidden = true;
    stepStart.hidden = false;
    newScene.focus();
  });

  // Layers first: the instruments below are examples, students mainly bring their own sounds.
  layers.addEventListener('click', () => {
    startSound();
    void player.newScene(LAYERS_ID, name.value.trim() || 'My Scene');
    onOpen();
  });

  for (const id of INSTRUMENT_IDS) {
    if (id === LAYERS_ID) continue; // it has its own button, above
    const def = instruments[id];
    const b = h(
      'button',
      { type: 'button', class: 'choice instrument', attrs: { 'data-instrument': id } },
      h('span', { class: 'choice-title', textContent: def.label }),
      h('span', { class: 'choice-text', textContent: SHORT[id] }),
    );
    b.addEventListener('click', () => {
      startSound();
      void player.newScene(id, name.value.trim() || 'My Scene');
      onOpen();
    });
    grid.append(b);
  }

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
      stepInstrument.hidden = true;
      stepStart.hidden = false;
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
