// The Simple view of the player: a guided way to build a Scene. Start empty,
// create mappings one by one (with suggestions), keep them in a library, and
// drag the ones you want to hear into the Scene. The Advanced view
// (index.html) stays as it is.
import './simple.css';
import type { AudioKit } from 'blueprint-sound';
import { byId } from '../ui/dom.js';
import { SimplePlayer } from './simple-player.js';
import { trackedFamilies } from './items.js';
import { simpleStatus } from './mood.js';
import { mountBackground } from './shader.js';
import { mountCreator } from './ui/creator.js';
import { mountStudio } from './ui/studio.js';
import { mountWelcome } from './ui/welcome.js';
import { describeStatus } from '../logic/status-text.js';

function boot() {
  const player = new SimplePlayer();
  const studioEl = byId('studio');
  const pill = byId('pill');
  const volume = byId<HTMLInputElement>('volume');
  const resume = byId('resume');

  const background = mountBackground(byId<HTMLCanvasElement>('bg'), {
    bio: () => player.bio,
    tracked: () => trackedFamilies(player.items),
    lost: () => simpleStatus(player.bio.status).lost,
  });
  player.on('bio', () => background.rebind());

  const welcome = mountWelcome(player, () => {
    welcome.hide();
    studioEl.hidden = false;
    window.scrollTo({ top: 0 });
    byId('new-mapping').focus({ preventScroll: true });
  });
  const creator = mountCreator(player, (item) => studio.welcomeItem(item));
  const studio = mountStudio(player, creator, () => {
    studioEl.hidden = true;
    welcome.show();
  });
  welcome.show();

  // The connection pill.
  const renderPill = () => {
    const view = describeStatus(player.bio.status);
    const simple = simpleStatus(player.bio.status);
    pill.textContent = simple.pillText;
    pill.dataset.pill = view.pill;
  };
  player.on('status', renderPill);
  renderPill();

  volume.value = String(player.prefs.volume);
  volume.addEventListener('input', () => player.setVolume(Number(volume.value)));

  // Phones stop the sound on a call or when the screen locks. The next tap
  // anywhere starts it again (startAudio listens for it); say so meanwhile.
  let watched: AudioKit | null = null;
  const watch = () => {
    const audio = player.audio;
    if (!audio || audio === watched) return;
    watched = audio;
    audio.onStateChange((running) => {
      resume.hidden = running;
    });
  };
  setInterval(watch, 500);

  // For the console: `simple.items`, `simple.scene`…
  (globalThis as { simple?: SimplePlayer }).simple = player;
}

boot();
