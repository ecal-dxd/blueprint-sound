// The Simple view of the player, its first page (index.html): a guided way to
// build a Scene. Start empty, create mappings one by one (with suggestions),
// keep them in a library, and drag the ones you want to hear into the Scene.
// The Advanced view (advanced.html) has every control.
import './simple.css';
import type { AudioKit } from 'blueprint-sound';
import { byId } from '../ui/dom.js';
import { SimplePlayer } from './simple-player.js';
import { trackedFamilies } from './items.js';
import { simpleStatus } from './mood.js';
import { mountBackground } from './shader.js';
import { mountCreator } from './ui/creator.js';
import { mountStudio } from './ui/studio.js';
import { mountSounds } from './ui/sounds.js';
import { mountWelcome } from './ui/welcome.js';
import { describeStatus } from '../logic/status-text.js';
import { mountPauseButton } from '../ui/pause-button.js';

function boot() {
  const player = new SimplePlayer();
  const studioEl = byId('studio');
  const pill = byId('pill');
  const volume = byId<HTMLInputElement>('volume');
  const resume = byId('resume');
  const useSimData = byId<HTMLButtonElement>('use-simdata');

  const background = mountBackground(byId<HTMLCanvasElement>('bg'), {
    bio: () => player.bio,
    tracked: () => trackedFamilies(player.items),
    lost: () => simpleStatus(player.bio.status).lost,
  });
  player.on('bio', () => background.rebind());

  const openStudio = () => {
    welcome.hide();
    studioEl.hidden = false;
    window.scrollTo({ top: 0 });
    byId('new-mapping').focus({ preventScroll: true });
  };
  const welcome = mountWelcome(player, openStudio);
  // Files dropped on the first window: a Scene opens, sounds start a Layers Scene.
  const sounds = mountSounds(player, (files) => {
    player.startSound().catch(() => undefined);
    player.openFiles(files).then(openStudio, (err: unknown) => welcome.fail(err instanceof Error ? err.message : String(err)));
  });
  const creator = mountCreator(player, sounds, (item) => studio.welcomeItem(item));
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
    // The demo body is remembered between visits: always offer the way back.
    useSimData.hidden = player.bio.status.source !== 'demo';
  };
  useSimData.addEventListener('click', () => player.connectTo(false));
  player.on('status', renderPill);
  renderPill();

  // Pause sound: shown once an instrument plays.
  const pauseButton = mountPauseButton(byId<HTMLButtonElement>('pause-sound'), player.pause, true);
  player.on('instrument', ({ loading, error }) => {
    if (!loading && !error && player.audio) pauseButton.show();
  });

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
