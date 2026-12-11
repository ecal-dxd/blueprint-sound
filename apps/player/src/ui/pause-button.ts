// The "Pause sound" / "Play sound" button in both views' headers.
import type { SoundPause } from '../logic/sound-pause.js';

export const PAUSE_LABEL = 'Pause sound';
export const PLAY_LABEL = 'Play sound';

/**
 * Wire a button to a SoundPause. The button stays hidden until `show()`
 * (there is nothing to pause before sound starts). With `iconOnly`, the label
 * goes to aria-label and title, for a round icon button.
 */
export function mountPauseButton(button: HTMLButtonElement, pause: SoundPause, iconOnly = false) {
  const label = button.querySelector<HTMLElement>('[data-label]');
  const render = () => {
    const text = pause.paused ? PLAY_LABEL : PAUSE_LABEL;
    button.dataset.paused = String(pause.paused);
    if (iconOnly) {
      button.setAttribute('aria-label', text);
      button.title = text;
    }
    if (label) label.textContent = text;
    else if (!iconOnly) button.textContent = text;
  };
  button.addEventListener('click', () => pause.toggle());
  pause.onChange(render);
  render();
  return {
    show() {
      button.hidden = false;
    },
    hide() {
      button.hidden = true;
    },
  };
}
