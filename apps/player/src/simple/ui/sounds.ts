// Layers mode: adding sounds. The "Add sounds" button, dropping files or
// folders anywhere on the page, the key and scale of melodies, and a note
// when sounds are missing (after a reload, or a .scene.json without its .zip).
import type { SimplePlayer } from '../simple-player.js';
import { byId } from '../../ui/dom.js';
import { dragHasFiles, filesFromDrop, filesFromInput, KEYS, LAYERS_ID, SCALE_LABELS, SCALE_NAMES, type AddResult, type ScaleName } from '../layers-kit.js';
import type { LayersBase } from '../layers.js';

export interface Sounds {
  /** Open the file picker (call from a click or tap). */
  pickFiles(): void;
  /** Open the folder picker (laptops). */
  pickFolder(): void;
  /** Can this browser pick a folder? Phones cannot. */
  readonly canPickFolder: boolean;
  /** Called after sounds were added, with what happened. */
  onAdded(listener: (summary: string) => void): void;
}

/** A short sentence about what was added. */
export function summarise(result: AddResult): string {
  const parts: string[] = [];
  const count = (n: number, one: string) => `${n} ${one}${n > 1 ? 's' : ''}`;
  if (result.packs.length) parts.push(`the pack${result.packs.length > 1 ? 's' : ''} ${result.packs.map((p) => `“${p.name}”`).join(', ')}`);
  const soundfonts = result.added.filter((p) => /\.sf[23]$/i.test(p)).length;
  if (soundfonts) parts.push(count(soundfonts, 'SoundFont'));
  const sfz = result.added.filter((p) => /\.sfz$/i.test(p)).length;
  if (sfz) parts.push(count(sfz, 'SFZ instrument'));
  const sounds = result.added.filter((p) => !/\.(json|sfz|sf2|sf3)$/i.test(p)).length;
  if (sounds) parts.push(count(sounds, 'sound file'));
  const list = parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0];
  let text = list ? `Added ${list}.` : 'Nothing was added.';
  if (result.skipped.length) {
    const first = result.skipped[0]!;
    text += ` Left out ${result.skipped.length === 1 ? `“${first.path}”: ${first.reason}` : `${result.skipped.length} files (e.g. “${first.path}”: ${first.reason})`}.`;
  }
  return text;
}

export function mountSounds(player: SimplePlayer, openScene: (files: [string, Blob][]) => void): Sounds {
  const addButton = byId<HTMLButtonElement>('add-sounds');
  const filesInput = byId<HTMLInputElement>('sound-files');
  const folderInput = byId<HTMLInputElement>('sound-folder');
  const overlay = byId('drop-overlay');
  const note = byId('sounds-note');
  const noteText = byId('sounds-note-text');
  const noteAction = byId<HTMLButtonElement>('sounds-note-action');
  const keyScale = byId('key-scale');
  const keySelect = byId<HTMLSelectElement>('scene-key');
  const scaleSelect = byId<HTMLSelectElement>('scene-scale');
  const studio = byId('studio');
  const listeners = new Set<(summary: string) => void>();
  let lastSummary = '';
  /** A message for an example instrument (not Layers). */
  let notice = '';

  const canPickFolder = 'webkitdirectory' in folderInput && !/iPhone|iPad|Android/i.test(navigator.userAgent);

  async function add(files: [string, Blob][]) {
    if (!files.length) return;
    if (studio.hidden) {
      // On the first window: a Scene in the files opens; sounds start a Layers Scene.
      openScene(files);
      return;
    }
    if (!player.isLayers) {
      notice = 'Your own sounds play in a Layers Scene. Choose “New or upload”, then New Scene, then Layers.';
      render();
      return;
    }
    try {
      const result = await player.addSounds(files);
      lastSummary = summarise(result);
      if (result.scenes.length) lastSummary += ' This .zip holds a Scene too: open it with “New or upload”.';
    } catch (err) {
      lastSummary = `These files could not be added: ${err instanceof Error ? err.message : String(err)}`;
    }
    for (const l of listeners) l(lastSummary);
    render();
    // The summary is news: it goes after a while.
    const shown = lastSummary;
    setTimeout(() => {
      if (lastSummary !== shown) return;
      lastSummary = '';
      render();
    }, 12_000);
  }

  filesInput.addEventListener('change', () => {
    const files = filesFromInput(filesInput.files);
    filesInput.value = '';
    void add(files);
  });
  folderInput.addEventListener('change', () => {
    const files = filesFromInput(folderInput.files);
    folderInput.value = '';
    void add(files);
  });
  addButton.addEventListener('click', () => filesInput.click());
  noteAction.addEventListener('click', () => filesInput.click());

  // Drop files or folders anywhere on the page.
  let depth = 0;
  const show = (on: boolean) => {
    overlay.hidden = !on;
    document.body.classList.toggle('dropping', on);
  };
  window.addEventListener('dragenter', (e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    depth++;
    show(true);
  });
  window.addEventListener('dragover', (e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  });
  window.addEventListener('dragleave', (e) => {
    if (!dragHasFiles(e)) return;
    depth = Math.max(0, depth - 1);
    if (depth === 0) show(false);
  });
  window.addEventListener('drop', (e) => {
    if (!dragHasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    show(false);
    const data = e.dataTransfer;
    if (data) void filesFromDrop(data).then(add);
  });

  // Key and scale of melodies
  for (const k of KEYS) keySelect.append(new Option(`Key ${k}`, k));
  for (const name of SCALE_NAMES) scaleSelect.append(new Option(SCALE_LABELS[name], name));
  const changeKey = () => player.setKeyScale(keySelect.value, scaleSelect.value as ScaleName);
  keySelect.addEventListener('change', changeKey);
  scaleSelect.addEventListener('change', changeKey);

  function render() {
    const layers = player.isLayers;
    addButton.hidden = !layers;
    keyScale.hidden = !layers;
    if (layers) {
      const base = player.base as LayersBase | null;
      keySelect.value = base?.key ?? 'D';
      scaleSelect.value = base?.scale ?? 'pentatonic';
    }
    const missing = player.missing;
    const problems = (player.instrument as { problems?: ReadonlyMap<string, string> } | null)?.problems;
    const problemText = problems && problems.size ? [...problems.values()].find((p) => !/is not here/.test(p)) : undefined;
    note.dataset.tone = layers && (missing.length || problemText) ? 'warn' : '';
    if (layers && missing.length) {
      note.hidden = false;
      noteText.textContent = `Some sounds of this Scene are not here: ${missing.slice(0, 3).join(', ')}${missing.length > 3 ? '…' : ''}. Add them again (or open the Scene's .zip). Those layers stay silent until then.`;
      noteAction.hidden = false;
    } else if (layers && problemText) {
      note.hidden = false;
      noteText.textContent = problemText;
      noteAction.hidden = true;
    } else if (layers && lastSummary) {
      note.hidden = false;
      noteText.textContent = lastSummary;
      noteAction.hidden = true;
    } else if (!layers && notice) {
      note.hidden = false;
      noteText.textContent = notice;
      noteAction.hidden = true;
    } else {
      note.hidden = true;
    }
  }
  player.on('sounds', render);
  player.on('instrument', render);
  player.on('base', (base) => {
    if ((base.instrument as string) !== (LAYERS_ID as string)) lastSummary = '';
    notice = '';
    render();
  });
  render();

  return {
    pickFiles: () => filesInput.click(),
    pickFolder: () => folderInput.click(),
    canPickFolder,
    onAdded: (l) => listeners.add(l),
  };
}
