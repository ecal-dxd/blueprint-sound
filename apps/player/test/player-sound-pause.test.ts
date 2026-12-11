// "Pause sound" in both views: one gain between the instruments and the output.
// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import type { AudioKit } from 'blueprint-sound';
import { SoundPause } from '../src/logic/sound-pause.js';
import { mountPauseButton, PAUSE_LABEL, PLAY_LABEL } from '../src/ui/pause-button.js';

function fakeKit(currentTime = 0) {
  const events: Array<{ value: number; time: number; tau: number }> = [];
  const input = { name: 'input' };
  const node = {
    connected: [] as unknown[],
    gain: {
      value: 1,
      cancelScheduledValues() {},
      setTargetAtTime(value: number, time: number, tau: number) {
        events.push({ value, time, tau });
      },
    },
    connect(to: unknown) {
      node.connected.push(to);
      return to;
    },
    disconnect() {
      node.connected = [];
    },
  };
  let made = 0;
  const kit = {
    ctx: {
      currentTime,
      createGain() {
        made++;
        return node;
      },
    },
    input,
  } as unknown as AudioKit;
  return { kit, node, events, input, made: () => made };
}

describe('SoundPause', () => {
  it('makes one gain per AudioKit, connected to its input', () => {
    const { kit, node, input, made } = fakeKit();
    const pause = new SoundPause();
    expect(pause.input(kit)).toBe(node);
    expect(pause.input(kit)).toBe(node);
    expect(made()).toBe(1);
    expect(node.connected).toEqual([input]);
  });

  it('fades out and back in, and tells listeners', () => {
    const { kit, events } = fakeKit(4);
    const pause = new SoundPause();
    pause.input(kit);
    const heard: boolean[] = [];
    pause.onChange((p) => heard.push(p));
    pause.toggle();
    pause.set(true); // no change
    pause.toggle();
    expect(heard).toEqual([true, false]);
    expect(events.map((e) => e.value)).toEqual([0, 1]);
    expect(events[0]!.time).toBe(4);
    expect(events[0]!.tau).toBeCloseTo(0.1);
  });

  it('starts silent when paused before sound starts', () => {
    const { kit, node } = fakeKit();
    const pause = new SoundPause();
    pause.set(true);
    pause.input(kit);
    expect(node.gain.value).toBe(0);
  });
});

describe('the pause button', () => {
  it('switches between Pause sound and Play sound, and shows when asked', () => {
    const pause = new SoundPause();
    const button = document.createElement('button');
    button.hidden = true;
    const view = mountPauseButton(button, pause);
    expect(button.textContent).toBe(PAUSE_LABEL);
    button.click();
    expect(pause.paused).toBe(true);
    expect(button.textContent).toBe(PLAY_LABEL);
    expect(button.dataset.paused).toBe('true');
    view.show();
    expect(button.hidden).toBe(false);
  });

  it('puts the label in aria-label and title for an icon button', () => {
    const pause = new SoundPause();
    const button = document.createElement('button');
    button.innerHTML = '<svg></svg>';
    mountPauseButton(button, pause, true);
    expect(button.getAttribute('aria-label')).toBe(PAUSE_LABEL);
    expect(button.querySelector('svg')).not.toBeNull();
    pause.set(true);
    expect(button.title).toBe(PLAY_LABEL);
  });
});
