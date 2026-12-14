// The Simple view of the player, its first page (index.html): a guided way to
// build a Scene. Start empty, create mappings one by one (with suggestions);
// each one plays at once and can be muted or removed. A visualizer shows the
// body and the sound. A menu floats at the top right with the rest.
import './simple.css';
import './menu.css';
import type { AudioKit } from 'blueprint-sound';
import { byId } from '../ui/dom.js';
import { SimplePlayer } from './simple-player.js';
import { trackedFamilies } from './items.js';
import { simpleStatus } from './mood.js';
import { mountBackground } from './shader.js';
import { mountCopyCode } from './ui/copy-code.js';
import { mountCreator } from './ui/creator.js';
import { mountMenu } from './ui/menu.js';
import { mountPlaylist } from './ui/playlist.js';
import { PlaylistControl } from './playlist.js';
import { mountStudio } from './ui/studio.js';
import { mountSounds } from './ui/sounds.js';
import { mountWelcome } from './ui/welcome.js';
import { mountPauseButton } from '../ui/pause-button.js';

function boot() {
  const player = new SimplePlayer();
  const studioEl = byId('studio');
  const resume = byId('resume');

  const background = mountBackground(byId<HTMLCanvasElement>('bg'), {
    bio: () => player.bio,
    tracked: () => trackedFamilies(player.items),
    lost: () => simpleStatus(player.bio.status).lost,
  });
  player.on('bio', () => background.rebind());

  const menu = mountMenu(player, () => {
    studioEl.hidden = true;
    menu.setSceneOpen(false);
    welcome.show();
  });
  const openStudio = () => {
    welcome.hide();
    studioEl.hidden = false;
    menu.setSceneOpen(true);
    window.scrollTo({ top: 0 });
    byId('new-mapping').focus({ preventScroll: true });
  };
  const welcome = mountWelcome(player, openStudio);
  // Playlists: Playlist in the top bar starts one; the steps bar in the studio shows it and loops a part.
  const playlist = new PlaylistControl(player);
  mountPlaylist(player, playlist, menu);
  // Files dropped on the first window: a Scene opens, sounds start a Layers Scene.
  const sounds = mountSounds(player, (files) => {
    player.startSound().catch(() => undefined);
    player.openFiles(files).then(openStudio, (err: unknown) => welcome.fail(err instanceof Error ? err.message : String(err)));
  });
  const creator = mountCreator(player, sounds, playlist, (item) => studio.welcomeItem(item));
  const studio = mountStudio(player, creator, playlist);
  // Copy code (next to Save Scene): the code that plays this Scene in a student's own page.
  mountCopyCode(player, byId<HTMLButtonElement>('copy-code'));
  welcome.show();

  // Pause sound (in the menu, next to the volume): shown once an instrument plays.
  const pauseButton = mountPauseButton(byId<HTMLButtonElement>('pause-sound'), player.pause, true);
  player.on('instrument', ({ loading, error }) => {
    if (!loading && !error && player.audio) pauseButton.show();
  });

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

  // For the console: `simple.items`, `simple.scene`…, and `playlist.snapshot`.
  (globalThis as { simple?: SimplePlayer }).simple = player;
  (globalThis as { playlist?: PlaylistControl }).playlist = playlist;
}

boot();
