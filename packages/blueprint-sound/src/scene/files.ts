// Ticket T05: save and load .scene.json files in the browser.
import type { Scene } from '../contracts.js';
import { parseScene, sceneToJSON } from './parse.js';

/** A file name that works on macOS, Windows, iOS and Android. */
export function sceneFileName(scene: Pick<Scene, 'name'>): string {
  const base = (scene.name ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .slice(0, 80);
  return `${base || 'scene'}.scene.json`;
}

/** Browser only: save the scene as `<name>.scene.json`. Call it from a click or tap. */
export function downloadScene(scene: Scene): void {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('downloadScene() works in a browser only. Elsewhere, save the text of sceneToJSON(scene) as a file.');
  }
  const blob = new Blob([sceneToJSON(scene)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sceneFileName(scene);
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari on iOS reads the blob after click() returns: free it later, not now.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Browser only: read a File from an <input type="file"> and parse it. */
export async function loadSceneFile(file: File): Promise<Scene> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    throw new Error(`Could not read "${file.name}".`);
  }
  try {
    return parseScene(text);
  } catch (err) {
    throw new Error(`"${file.name}" can't be loaded. ${(err as Error).message}`);
  }
}
