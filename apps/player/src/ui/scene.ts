// Scene: name, level, save (download), load (file picker), reset to default.
import type { Scene } from 'blueprint-sound';
import type { Player } from '../player.js';
import { cleanSceneName } from '../logic/scene-edit.js';
import { byId } from './dom.js';

export function mountScene(player: Player) {
  const name = byId<HTMLInputElement>('scene-name');
  const level = byId<HTMLInputElement>('scene-level');
  const save = byId<HTMLButtonElement>('scene-save');
  const load = byId<HTMLButtonElement>('scene-load');
  const reset = byId<HTMLButtonElement>('scene-reset');
  const file = byId<HTMLInputElement>('scene-file');
  const message = byId('scene-message');

  const say = (text: string, tone: 'ok' | 'error' = 'ok') => {
    message.textContent = text;
    message.dataset.tone = tone;
  };

  const render = (scene: Scene) => {
    if (document.activeElement !== name) name.value = scene.name;
    if (document.activeElement !== level) level.value = String(scene.volume ?? 0.8);
  };
  player.on('scene', ({ scene }) => render(scene));
  render(player.scene);

  name.addEventListener('input', () => player.setScene({ ...player.scene, name: name.value }));
  name.addEventListener('change', () => {
    const clean = cleanSceneName(name.value, player.definition.label);
    name.value = clean;
    player.setScene({ ...player.scene, name: clean });
  });
  level.addEventListener('input', () => player.setScene({ ...player.scene, volume: Number(level.value) }));

  save.addEventListener('click', () => {
    const clean = cleanSceneName(player.scene.name, player.definition.label);
    if (clean !== player.scene.name) player.setScene({ ...player.scene, name: clean });
    try {
      player.downloadScene();
      say(`Saved "${clean}.scene.json" to your downloads.`);
    } catch (err) {
      say(`Could not save: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  });

  load.addEventListener('click', () => file.click());
  file.addEventListener('change', async () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    try {
      const scene = await player.loadFile(f);
      say(`Loaded "${scene.name}" for ${player.definition.label}.`);
    } catch (err) {
      say(`Could not load ${f.name}: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  });

  // Reset asks twice (no pop-up dialogs: they block phones and screen readers).
  let armed: ReturnType<typeof setTimeout> | null = null;
  const disarm = () => {
    if (armed) clearTimeout(armed);
    armed = null;
    reset.textContent = 'Reset to default';
    reset.classList.remove('armed');
  };
  reset.addEventListener('click', () => {
    if (!armed) {
      reset.textContent = 'Press again to reset';
      reset.classList.add('armed');
      armed = setTimeout(disarm, 4000);
      return;
    }
    disarm();
    player.resetScene();
    say(`Back to the default Scene for ${player.definition.label}.`);
  });
  reset.addEventListener('blur', disarm);
}
