// The Blueprint Sound player (CONTEXT.md: Player): hear the four instruments
// driven by SimData, change their mappings, save and load Scenes.
import './style.css';
import { Player } from './player.js';
import { standIns } from './toolkit.js';
import { byId } from './ui/dom.js';
import { mountConnection } from './ui/connection.js';
import { mountInstruments } from './ui/instruments.js';
import { mountMappings } from './ui/mappings.js';
import { mountPauseButton } from './ui/pause-button.js';
import { mountScene } from './ui/scene.js';
import { mountSignals } from './ui/signals.js';
import { mountSimDataControls } from './ui/simdata.js';

function boot() {
  let player: Player;
  try {
    player = new Player();
  } catch (err) {
    const message = byId('conn-message');
    message.hidden = false;
    message.dataset.tone = 'error';
    message.textContent = `The player could not start: ${err instanceof Error ? err.message : String(err)}`;
    throw err;
  }

  mountConnection(player);
  mountInstruments(player);
  mountSignals(player);
  mountMappings(player);
  mountScene(player);
  mountSimDataControls(player);
  const pauseButton = mountPauseButton(byId<HTMLButtonElement>('pause-sound'), player.pause);
  player.on('audio', () => pauseButton.show());

  if (standIns.length) {
    const note = byId('dev-note');
    note.hidden = false;
    note.textContent = `Development build: stand-ins for ${standIns.join(', ')}.`;
  }

  player.start().catch((err: unknown) => {
    console.error(err);
    const status = byId('instrument-status');
    status.dataset.tone = 'error';
    status.textContent = `Sound could not start: ${err instanceof Error ? err.message : String(err)}. Reload the page and tap again.`;
  });

  // For the console: `player.bio.n('breath')`, `player.scene`…
  (globalThis as { player?: Player }).player = player;
}

boot();
