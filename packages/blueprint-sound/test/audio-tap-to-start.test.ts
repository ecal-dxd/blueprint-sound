// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { currentKit, startAudio } from '../src/audio/kit.js';
import { tapToStart } from '../src/audio/tap-to-start.js';
import { ANDROID_UA, FakeAudioContext, flush, installFakeAudio, restorePage, setNavigator } from './audio-fakes.js';

beforeEach(() => {
  installFakeAudio();
  setNavigator('userAgent', ANDROID_UA);
});

afterEach(async () => {
  await currentKit()?.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  restorePage();
});

const overlays = () => document.querySelectorAll<HTMLElement>('[data-blueprint-sound="tap-to-start"]');
const button = () => document.querySelector<HTMLButtonElement>('[data-blueprint-sound="tap-to-start"] button')!;

describe('tapToStart', () => {
  it('shows one full-page, accessible "Tap to start sound" button', async () => {
    void tapToStart();
    await flush();
    expect(overlays()).toHaveLength(1);
    const overlay = overlays()[0]!;
    expect(overlay.parentElement).toBe(document.body);
    expect(overlay.className).toBe('bs-tap');
    const tap = button();
    expect(tap.type).toBe('button');
    expect(tap.querySelector('.bs-tap-label')?.textContent).toBe('Tap to start sound');
    const hint = document.getElementById(tap.getAttribute('aria-describedby')!);
    expect(hint?.textContent).toBe('Turn your volume up.');
    expect(document.activeElement).toBe(tap);
    const style = document.getElementById('blueprint-sound-tap-style');
    expect(style?.textContent).toContain('position:fixed');
  });

  it('starts audio inside the tap, goes away and resolves with the kit', async () => {
    const pending = tapToStart();
    await flush();
    expect(FakeAudioContext.instances).toHaveLength(0); // nothing before the tap
    button().click();
    expect(FakeAudioContext.last.resumeCalls).toBe(1); // inside the click
    const kit = await pending;
    expect(kit.running).toBe(true);
    expect(kit.ctx).toBe(FakeAudioContext.last as unknown as AudioContext);
    expect(overlays()).toHaveLength(0);
  });

  it('passes options to startAudio', async () => {
    const useClock = vi.fn();
    const pending = tapToStart({ volume: 0.25, bio: { useClock } as never });
    await flush();
    button().click();
    await pending;
    expect(FakeAudioContext.last.gains[1]!.gain.value).toBe(0.25);
    expect(useClock).toHaveBeenCalledTimes(1);
  });

  it('takes a label and a container', async () => {
    const box = document.createElement('div');
    document.body.append(box);
    const pending = tapToStart({ label: 'Start the choir', container: box });
    await flush();
    const overlay = overlays()[0]!;
    expect(overlay.parentElement).toBe(box);
    expect(overlay.hasAttribute('data-in-container')).toBe(true);
    expect(box.style.position).toBe('relative');
    expect(button().textContent).toContain('Start the choir');
    button().click();
    await pending;
    expect(box.style.position).toBe('');
  });

  it('stays and asks again when the browser does not start sound', async () => {
    vi.useFakeTimers();
    FakeAudioContext.allowResume = false;
    const pending = tapToStart();
    await vi.advanceTimersByTimeAsync(0);
    button().click();
    await vi.advanceTimersByTimeAsync(2000);
    expect(overlays()).toHaveLength(1);
    expect(button().textContent).toContain('Tap again to start sound');

    FakeAudioContext.allowResume = true;
    button().click();
    const kit = await pending;
    expect(kit.running).toBe(true);
    expect(overlays()).toHaveLength(0);
  });

  it('ignores a second tap while starting', async () => {
    vi.useFakeTimers();
    FakeAudioContext.allowResume = false;
    void tapToStart();
    await vi.advanceTimersByTimeAsync(0);
    button().click();
    button().click();
    // One start (one unlock sample). The second tap only nudges resume() again.
    expect(FakeAudioContext.instances).toHaveLength(1);
    expect(FakeAudioContext.last.sources).toHaveLength(1);
    expect(button().textContent).toContain('Starting…');
  });

  it('resolves at once when sound already runs', async () => {
    const started = await startAudio();
    const kit = await tapToStart();
    expect(kit).toBe(started);
    expect(overlays()).toHaveLength(0);
  });

  it('shows a plain message without Web Audio, rejects, and closes on the next tap', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const pending = tapToStart();
    await flush();
    button().click();
    await expect(pending).rejects.toThrow(/cannot play sound/);
    expect(button().textContent).toContain('This browser cannot play sound');
    button().click();
    expect(overlays()).toHaveLength(0);
  });
});

describe('tapToStart: resume', () => {
  async function started(options: Parameters<typeof tapToStart>[0] = {}) {
    const pending = tapToStart(options);
    await vi.advanceTimersByTimeAsync(0);
    button().click();
    return pending;
  }

  it('shows "Tap to resume sound" when the phone stops the sound, and a tap brings it back', async () => {
    vi.useFakeTimers();
    const kit = await started();
    FakeAudioContext.allowResume = false;
    FakeAudioContext.last.setState('interrupted');
    await vi.advanceTimersByTimeAsync(1000);
    expect(overlays()).toHaveLength(1);
    expect(button().textContent).toContain('Tap to resume sound');

    FakeAudioContext.allowResume = true;
    button().click();
    await vi.advanceTimersByTimeAsync(0);
    expect(kit.running).toBe(true);
    expect(overlays()).toHaveLength(0);
  });

  it('shows nothing when the sound comes back by itself quickly', async () => {
    vi.useFakeTimers();
    await started();
    FakeAudioContext.allowResume = false;
    FakeAudioContext.last.setState('interrupted');
    await vi.advanceTimersByTimeAsync(300);
    FakeAudioContext.last.setState('running');
    await vi.advanceTimersByTimeAsync(2000);
    expect(overlays()).toHaveLength(0);
  });

  it('shows nothing with resume: false', async () => {
    vi.useFakeTimers();
    await started({ resume: false });
    FakeAudioContext.allowResume = false;
    FakeAudioContext.last.setState('suspended');
    await vi.advanceTimersByTimeAsync(2000);
    expect(overlays()).toHaveLength(0);
  });

  it('stops watching after close()', async () => {
    vi.useFakeTimers();
    const kit = await started();
    await kit.close();
    await vi.advanceTimersByTimeAsync(2000);
    expect(overlays()).toHaveLength(0);
  });
});
