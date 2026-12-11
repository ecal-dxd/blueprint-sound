// "Tap to start sound": a full-screen button that starts audio from the user's tap.

import type { AudioKit, StartAudioOptions } from '../contracts.js';
import { currentKit, isClosed, startAudio } from './kit.js';

export interface TapToStartOptions extends StartAudioOptions {
  /** The button's text. Default "Tap to start sound". */
  label?: string;
  /**
   * Where the overlay goes. Default: the whole page. With a container, the
   * overlay covers only that element.
   */
  container?: HTMLElement;
  /**
   * When the phone stops the sound later (a call, the screen locked, another
   * app), show "Tap to resume sound" until a tap brings it back. Default true.
   * Set it to false if your page shows its own button: use `kit.running` and
   * `kit.onStateChange()`, and call `startAudio()` again from a tap.
   */
  resume?: boolean;
}

const TEXT = {
  start: 'Tap to start sound',
  resume: 'Tap to resume sound',
  hint: 'Turn your volume up.',
  starting: 'Starting…',
  again: 'Tap again to start sound',
  failed: 'This browser cannot play sound. Tap to close.',
};

/** Wait this long before offering "Tap to resume sound", so a quick automatic resume shows nothing. */
const RESUME_DELAY_MS = 800;

const STYLE_ID = 'blueprint-sound-tap-style';

const CSS = `
.bs-tap{position:fixed;top:0;right:0;bottom:0;left:0;z-index:2147483647;display:flex;margin:0;padding:0;
background:rgba(12,12,14,.94);-webkit-tap-highlight-color:transparent}
.bs-tap[data-in-container]{position:absolute}
.bs-tap-button{all:unset;box-sizing:border-box;flex:1 1 auto;display:flex;flex-direction:column;align-items:center;
justify-content:center;gap:.75em;min-height:100%;padding:2rem;cursor:pointer;color:#fff;text-align:center;
font:600 clamp(1.75rem,7vw,3rem)/1.2 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
touch-action:manipulation;-webkit-user-select:none;user-select:none}
.bs-tap-button:focus-visible{outline:2px solid rgba(255,255,255,.7);outline-offset:-14px}
.bs-tap-hint{font-weight:400;font-size:clamp(1rem,4.5vw,1.25rem);opacity:.85}
`;

let hintCount = 0;

function addStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = CSS;
  (document.head ?? document.documentElement).appendChild(style);
}

function whenBodyReady(): Promise<void> {
  if (document.body) return Promise.resolve();
  return new Promise((resolve) => {
    document.addEventListener('DOMContentLoaded', () => resolve(), { once: true });
  });
}

interface Overlay {
  readonly element: HTMLElement;
  readonly button: HTMLButtonElement;
  setLabel(text: string): void;
  setHint(text: string): void;
  remove(): void;
}

function createOverlay(label: string, container: HTMLElement | undefined, onTap: () => void): Overlay {
  addStyle();
  const element = document.createElement('div');
  element.className = 'bs-tap';
  element.dataset.blueprintSound = 'tap-to-start';

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'bs-tap-button';
  const labelSpan = document.createElement('span');
  labelSpan.className = 'bs-tap-label';
  labelSpan.textContent = label;
  const hint = document.createElement('span');
  hint.className = 'bs-tap-hint';
  hint.id = `bs-tap-hint-${++hintCount}`;
  hint.setAttribute('aria-live', 'polite');
  hint.textContent = TEXT.hint;
  button.setAttribute('aria-describedby', hint.id);
  button.append(labelSpan, hint);
  element.append(button);
  button.addEventListener('click', onTap);

  // Inside a container, cover only the container: it needs a position.
  let restorePosition: string | null = null;
  const parent = container ?? document.body;
  if (container) {
    element.dataset.inContainer = '';
    const position = getComputedStyle(container).position;
    if (!position || position === 'static') {
      restorePosition = container.style.position;
      container.style.position = 'relative';
    }
  }
  parent.appendChild(element);
  try {
    button.focus({ preventScroll: true });
  } catch {
    // Old engines: no focus options.
  }

  return {
    element,
    button,
    setLabel: (text) => {
      labelSpan.textContent = text;
    },
    setHint: (text) => {
      hint.textContent = text;
    },
    remove: () => {
      button.removeEventListener('click', onTap);
      element.remove();
      if (container && restorePosition !== null) container.style.position = restorePosition;
    },
  };
}

/**
 * Show a full-screen "Tap to start sound" button. The tap starts audio
 * (see startAudio), the button goes away, and the promise resolves with the
 * AudioKit. If sound is already running, it resolves at once.
 *
 * ```js
 * const audio = await tapToStart({ bio });
 * ```
 */
export async function tapToStart(options: TapToStartOptions = {}): Promise<AudioKit> {
  const { label = TEXT.start, container, resume = true, ...startOptions } = options;

  const running = currentKit();
  if (running?.running) {
    const kit = await startAudio(startOptions);
    if (resume) watchForResume(kit, container);
    return kit;
  }

  await whenBodyReady();
  return new Promise<AudioKit>((resolve, reject) => {
    let busy = false;
    let failed = false;
    const overlay = createOverlay(label, container, () => {
      if (failed) {
        overlay.remove();
        return;
      }
      if (busy) return;
      busy = true;
      overlay.setHint(TEXT.starting);
      // Called right inside the click: the gesture is what lets sound start.
      startAudio(startOptions).then(
        (kit) => {
          busy = false;
          if (kit.running) {
            overlay.remove();
            if (resume) watchForResume(kit, container);
            resolve(kit);
          } else {
            overlay.setLabel(TEXT.again);
            overlay.setHint(TEXT.hint);
          }
        },
        (error: unknown) => {
          busy = false;
          failed = true;
          overlay.setLabel(TEXT.failed);
          overlay.setHint('');
          reject(error);
        },
      );
    });
  });
}

/** Kits that already have a resume watcher, so two tapToStart() calls do not show two overlays. */
const watched = new WeakSet<AudioKit>();

function watchForResume(kit: AudioKit, container: HTMLElement | undefined): void {
  if (watched.has(kit) || isClosed(kit)) return;
  watched.add(kit);

  let overlay: Overlay | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    overlay?.remove();
    overlay = null;
  };
  const stop = () => {
    clearTimeout(timer);
    hide();
    off();
    document.removeEventListener('visibilitychange', schedule);
    watched.delete(kit);
  };
  const check = () => {
    if (isClosed(kit)) return stop();
    if (kit.running || document.visibilityState === 'hidden') return hide();
    if (overlay) return;
    overlay = createOverlay(TEXT.resume, container, () => {
      // startAudio() on the same page resumes the shared context inside this tap.
      startAudio().then((again) => {
        if (again.running) hide();
      }, noop);
    });
  };
  function schedule() {
    clearTimeout(timer);
    if (isClosed(kit)) return stop();
    if (kit.running) return hide();
    timer = setTimeout(check, RESUME_DELAY_MS);
  }
  const off = kit.onStateChange(schedule);
  document.addEventListener('visibilitychange', schedule);
}

function noop(): void {}
