// "Copy code", next to Save Scene: a window with the code that plays this
// Scene in a student's own page. A drop-down picks what to copy (a whole
// page, a page with a canvas, or only the code), the code shows below it,
// and Copy code puts it on the clipboard. code.ts writes the code.
//
// Phones open the player over plain http, where browsers keep the clipboard
// API away: the old copy command takes over, and if that fails too the code
// is selected so the student can copy it by hand.
import '../copy-code.css';
import type { Scene } from 'blueprint-sound';
import { h } from '../../ui/dom.js';
import { CODE_KIND_HINTS, CODE_KIND_LABELS, CODE_KINDS, codeTokens, sceneCode, type CodeInput, type CodeKind } from '../code.js';
import { hasSound, itemName, type Item } from '../items.js';
import { sceneFileName, type LayersScene, type SoundLibrary } from '../layers-kit.js';
import type { SimplePlayer } from '../simple-player.js';
import { soundLabels } from './labels.js';

const CLOSE = 'M7 7l10 10M17 7L7 17';
/** How long the button says "Copied". */
const COPIED_MS = 2000;

/** What the Scene's layers need besides the code: the .zip of own sounds, the starter pack. */
export function soundsOf(scene: Scene, library: Pick<SoundLibrary, 'filesOf' | 'has'>): { zip: string | null; starter: boolean; missing: boolean } {
  let own = false;
  let starter = false;
  let missing = false;
  for (const layer of (scene as Partial<LayersScene>).layers ?? []) {
    if (!('file' in layer.sound)) continue;
    if (library.filesOf(layer.sound).size) own = true;
    else if (library.has(layer.sound)) starter = true;
    else missing = own = true;
  }
  return { zip: own ? sceneFileName(scene).replace(/\.scene\.json$/, '.zip') : null, starter, missing };
}

/** Everything code.ts needs, from the player as it is now. */
export function codeInputOf(player: SimplePlayer): (CodeInput & { missing: boolean }) | null {
  const scene = player.scene;
  if (!scene) return null;
  const labels = soundLabels(player);
  const named = (kind: Item['kind']) => player.items.filter((i) => i.kind === kind).map((i) => itemName(i, labels));
  const sounds = soundsOf(scene, player.library);
  return { scene, names: { mappings: named('signal'), events: named('event'), background: named('background') }, ...sounds };
}

interface Built {
  dialog: HTMLDialogElement;
  choice: HTMLSelectElement;
  hint: HTMLElement;
  note: HTMLElement;
  noteText: HTMLElement;
  saveZip: HTMLButtonElement;
  code: HTMLElement;
  pre: HTMLElement;
  status: HTMLElement;
  copy: HTMLButtonElement;
}

let kind: CodeKind = 'page';

function icon(d: string): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const el = document.createElementNS(NS, 'svg');
  el.setAttribute('viewBox', '0 0 24 24');
  el.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', d);
  el.append(path);
  return el;
}

function build(): Built {
  const choice = h('select', { id: 'copy-code-kind', class: 'copy-code-kind', attrs: { 'aria-label': 'What to copy' } });
  for (const k of CODE_KINDS) choice.append(h('option', { value: k, textContent: CODE_KIND_LABELS[k] }));
  const hint = h('p', { class: 'creator-hint copy-code-hint' });
  const noteText = h('span');
  const saveZip = h('button', { type: 'button', class: 'text-button', textContent: 'Save Scene (.zip)' });
  const note = h('p', { class: 'copy-code-note', hidden: true }, noteText, saveZip);
  const code = h('code');
  const pre = h('pre', { class: 'copy-code-preview', tabIndex: 0, attrs: { 'aria-label': 'The code' } }, code);
  const status = h('p', { class: 'copy-code-status', attrs: { 'aria-live': 'polite' } });
  const copy = h('button', { type: 'button', class: 'button primary', id: 'copy-code-copy', textContent: 'Copy code' });
  const close = h('button', { type: 'submit', class: 'icon-button', value: 'cancel', attrs: { 'aria-label': 'Close' } }, icon(CLOSE));
  const dialog = h(
    'dialog',
    { class: 'creator copy-code', id: 'copy-code-window', attrs: { 'aria-labelledby': 'copy-code-h' } },
    h(
      'form',
      { method: 'dialog', class: 'creator-inner' },
      h('div', { class: 'creator-head' }, h('h2', { id: 'copy-code-h', textContent: 'Copy code' }), close),
      h('div', { class: 'copy-code-body' }, h('div', { class: 'copy-code-top' }, choice, hint), note, pre),
      h('div', { class: 'creator-foot' }, status, copy),
    ),
  );
  document.body.append(dialog);
  return { dialog, choice, hint, note, noteText, saveZip, code, pre, status, copy };
}

/** Show code in the preview, comments in grey. */
export function renderCode(target: HTMLElement, text: string): void {
  target.replaceChildren(
    ...codeTokens(text).map((t) => (t.kind === 'comment' ? h('span', { class: 'code-comment', textContent: t.text }) : document.createTextNode(t.text))),
  );
}

/**
 * Put text on the clipboard. The clipboard API needs https or localhost; on
 * plain http (phones), a hidden textarea and the old copy command. Resolves
 * false when neither works.
 */
export async function copyText(text: string, within: HTMLElement = document.body): Promise<boolean> {
  try {
    if (globalThis.isSecureContext && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Refused (no permission, not focused): try the old way.
  }
  // Inside the open window: outside a modal <dialog>, nothing can be selected.
  const area = h('textarea', { value: text, readOnly: true, class: 'copy-code-hidden', attrs: { 'aria-hidden': 'true', tabindex: '-1' } });
  within.append(area);
  try {
    area.select();
    area.setSelectionRange(0, text.length); // iOS Safari
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

/** Select the code in the preview, for a copy by hand. */
function selectCode(el: HTMLElement) {
  const selection = getSelection();
  if (!selection) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function mountCopyCode(player: SimplePlayer, button: HTMLButtonElement): { open(): void } {
  let ui: Built | null = null;
  let text = '';
  let timer: ReturnType<typeof setTimeout> | null = null;

  const render = (u: Built) => {
    const input = codeInputOf(player);
    if (!input) return;
    text = sceneCode(kind, input);
    u.choice.value = kind;
    u.hint.textContent = CODE_KIND_HINTS[kind];
    renderCode(u.code, text);
    u.pre.scrollTop = 0;
    u.pre.scrollLeft = 0;

    const notes: string[] = [];
    if (!hasSound(player.items)) notes.push('Your Scene is silent: create a mapping first.');
    if (input.zip) {
      notes.push(
        input.missing
          ? `Some of your sounds are missing here: add them again, then Save Scene and put "${input.zip}" next to your page.`
          : `Your own sounds can't be written in code. Save Scene and put "${input.zip}" next to your page.`,
      );
    }
    u.note.hidden = !notes.length;
    u.noteText.textContent = notes.join(' ');
    u.saveZip.hidden = !input.zip;
    u.status.textContent = '';
    u.copy.textContent = 'Copy code';
  };

  const open = () => {
    if (!ui || !ui.dialog.isConnected) {
      const u = (ui = build());
      u.choice.addEventListener('change', () => {
        kind = u.choice.value as CodeKind;
        render(u);
      });
      u.saveZip.addEventListener('click', () => {
        player.download().catch((err: unknown) => {
          u.status.textContent = `The Scene could not be saved: ${err instanceof Error ? err.message : String(err)}`;
        });
      });
      u.copy.addEventListener('click', () => {
        void copyText(text, u.dialog).then((ok) => {
          if (timer) clearTimeout(timer);
          if (ok) {
            u.copy.textContent = 'Copied';
            u.status.textContent = 'Paste it into your page.';
            timer = setTimeout(() => {
              u.copy.textContent = 'Copy code';
              u.status.textContent = '';
            }, COPIED_MS);
          } else {
            selectCode(u.code);
            u.status.textContent = 'The code is selected: copy it with Ctrl+C (⌘C on a Mac).';
          }
        });
      });
    }
    render(ui);
    if (!ui.dialog.open) ui.dialog.showModal();
    ui.copy.focus();
  };

  button.addEventListener('click', open);
  return { open };
}
