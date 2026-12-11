// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as pkg from 'blueprint-sound';
import type { Bio } from 'blueprint-sound';
import { currentKit, startAudio, DEFAULT_VOLUME } from '../src/audio/kit.js';
import { isAppleTouchDevice, silentWav } from '../src/audio/silent-switch.js';
import { KEEP_AWAKE_MP4, KEEP_AWAKE_VIDEO_SECONDS, KEEP_AWAKE_WEBM } from '../src/audio/keep-awake-video.js';
import { keepAwakeSource } from '../src/audio/keep-awake.js';
import {
  ANDROID_UA,
  FakeAudioContext,
  IPHONE_UA,
  fakeWakeLock,
  flush,
  installFakeAudio,
  restorePage,
  setNavigator,
  setVisibility,
} from './audio-fakes.js';

let playSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  installFakeAudio();
  setNavigator('userAgent', ANDROID_UA);
  setNavigator('maxTouchPoints', 5);
  playSpy = vi.spyOn(HTMLMediaElement.prototype, 'play');
});

afterEach(async () => {
  await currentKit()?.close();
  vi.useRealTimers();
  vi.restoreAllMocks();
  restorePage();
});

const keepAwakeVideo = () => document.querySelector<HTMLVideoElement>('video[data-blueprint-sound="keep-awake"]');
const playedElements = () => playSpy.mock.contexts as HTMLMediaElement[];

function fakeBio() {
  let clock = () => performance.now() / 1000;
  const useClock = vi.fn((next: () => number) => {
    clock = next;
  });
  return { bio: { useClock, clock: () => clock() } as unknown as Bio & { clock: () => number }, useClock };
}

describe('startAudio: the master bus', () => {
  it('is exported from the package, with tapToStart', () => {
    expect(pkg.startAudio).toBe(startAudio);
    expect(typeof pkg.tapToStart).toBe('function');
  });

  it('wires input → volume → limiter → speakers', async () => {
    const kit = await startAudio();
    const ctx = FakeAudioContext.last;
    const [input, volume] = ctx.gains;
    expect(kit.ctx).toBe(ctx as unknown as AudioContext);
    expect(kit.input).toBe(input);
    expect(input!.outputs).toEqual([volume]);
    expect(volume!.outputs).toEqual([ctx.compressor]);
    expect(ctx.compressor!.outputs).toEqual([ctx.destination]);
  });

  it('sets the compressor up as a limiter', async () => {
    await startAudio();
    const limiter = FakeAudioContext.last.compressor!;
    expect(limiter.ratio.value).toBeGreaterThanOrEqual(20);
    expect(limiter.knee.value).toBe(0);
    expect(limiter.threshold.value).toBeLessThan(0);
    expect(limiter.threshold.value).toBeGreaterThanOrEqual(-6);
    expect(limiter.attack.value).toBeLessThanOrEqual(0.005);
  });

  it('starts at volume 0.8, or the volume given', async () => {
    let kit = await startAudio();
    expect(FakeAudioContext.last.gains[1]!.gain.value).toBe(DEFAULT_VOLUME);
    expect(DEFAULT_VOLUME).toBe(0.8);
    await kit.close();
    kit = await startAudio({ volume: 0.3 });
    expect(FakeAudioContext.last.gains[1]!.gain.value).toBe(0.3);
  });
});

describe('startAudio: starting', () => {
  it('resumes the context before it returns, so the tap still counts', () => {
    const pending = startAudio();
    // Synchronously, inside the same call stack as the tap.
    expect(FakeAudioContext.last.resumeCalls).toBe(1);
    expect(FakeAudioContext.last.sources[0]?.started).toBe(true);
    return pending;
  });

  it('resolves with a running kit', async () => {
    const kit = await startAudio();
    expect(kit.running).toBe(true);
  });

  it('keeps one AudioContext per page and returns the same kit', async () => {
    const a = await startAudio();
    const b = await startAudio({ volume: 0.5 });
    expect(b).toBe(a);
    expect(FakeAudioContext.instances).toHaveLength(1);
    const volume = FakeAudioContext.last.gains[1]!.gain;
    expect(volume.calls.at(-1)).toEqual(['setTargetAtTime', 0.5, 0, expect.any(Number)]);
  });

  it('starts a new context after close()', async () => {
    const a = await startAudio();
    await a.close();
    expect(FakeAudioContext.last.state).toBe('closed');
    expect(a.running).toBe(false);
    const b = await startAudio();
    expect(b).not.toBe(a);
    expect(FakeAudioContext.instances).toHaveLength(2);
  });

  it('starts a new context if someone closed kit.ctx directly', async () => {
    const a = await startAudio();
    await a.ctx.close();
    const b = await startAudio();
    expect(b).not.toBe(a);
    expect(b.running).toBe(true);
  });

  it('switches the Bio clock to the audio clock, and back on close()', async () => {
    const { bio, useClock } = fakeBio();
    const kit = await startAudio({ bio });
    expect(useClock).toHaveBeenCalledTimes(1);
    FakeAudioContext.last.currentTime = 12.5;
    expect(bio.clock()).toBe(12.5);
    await kit.close();
    expect(useClock).toHaveBeenCalledTimes(2);
    expect(bio.clock()).toBeCloseTo(performance.now() / 1000, 0);
  });

  it('accepts a Bio on a second call', async () => {
    await startAudio();
    const { bio, useClock } = fakeBio();
    await startAudio({ bio });
    expect(useClock).toHaveBeenCalledTimes(1);
  });

  it('rejects with a plain message when the browser has no Web Audio', async () => {
    vi.stubGlobal('AudioContext', undefined);
    await expect(startAudio()).rejects.toThrow(/cannot play sound/);
  });
});

describe('startAudio: volume', () => {
  it('ramps instead of jumping, from where it is now', async () => {
    const kit = await startAudio();
    const ctx = FakeAudioContext.last;
    const volume = ctx.gains[1]!.gain;
    ctx.currentTime = 3;
    volume.calls.length = 0;
    kit.setVolume(0.2);
    expect(volume.calls).toEqual([
      ['cancelAndHoldAtTime', 3],
      ['setTargetAtTime', 0.2, 3, expect.any(Number)],
    ]);
    const timeConstant = volume.calls[1]![3]!;
    expect(timeConstant).toBeGreaterThan(0.005);
    expect(timeConstant).toBeLessThan(0.1);
    expect(volume.value).toBe(DEFAULT_VOLUME); // no jump
  });

  it('holds the current value where cancelAndHoldAtTime is missing (Firefox)', async () => {
    const kit = await startAudio();
    const volume = FakeAudioContext.last.gains[1]!.gain as unknown as Record<string, unknown>;
    volume.cancelAndHoldAtTime = undefined;
    kit.setVolume(0.4);
    const calls = (volume as unknown as { calls: unknown[] }).calls;
    expect(calls.slice(-3)).toEqual([
      ['cancelScheduledValues', 0],
      ['setValueAtTime', DEFAULT_VOLUME, 0],
      ['setTargetAtTime', 0.4, 0, expect.any(Number)],
    ]);
  });

  it('clamps to 0–1 and ignores NaN', async () => {
    const kit = await startAudio();
    const volume = FakeAudioContext.last.gains[1]!.gain;
    kit.setVolume(3);
    expect(volume.calls.at(-1)?.[1]).toBe(1);
    kit.setVolume(-1);
    expect(volume.calls.at(-1)?.[1]).toBe(0);
    const before = volume.calls.length;
    kit.setVolume(Number.NaN);
    expect(volume.calls).toHaveLength(before);
  });
});

describe('startAudio: interruptions', () => {
  it('reports running and not running', async () => {
    const kit = await startAudio();
    const seen: boolean[] = [];
    const off = kit.onStateChange((running) => seen.push(running));
    FakeAudioContext.allowResume = false;
    FakeAudioContext.last.setState('suspended');
    FakeAudioContext.last.setState('running');
    off();
    FakeAudioContext.last.setState('suspended');
    expect(seen).toEqual([false, true]);
  });

  it('resolves with running false when the browser refuses, and the next tap starts it', async () => {
    vi.useFakeTimers();
    FakeAudioContext.allowResume = false;
    const pending = startAudio();
    await vi.advanceTimersByTimeAsync(2000);
    const kit = await pending;
    expect(kit.running).toBe(false);

    const seen: boolean[] = [];
    kit.onStateChange((running) => seen.push(running));
    FakeAudioContext.allowResume = true;
    window.dispatchEvent(new Event('pointerup'));
    await flush();
    expect(kit.running).toBe(true);
    expect(seen).toEqual([true]);
  });

  it('resumes when the page comes back (iOS "interrupted")', async () => {
    const kit = await startAudio();
    const ctx = FakeAudioContext.last;
    FakeAudioContext.allowResume = false;
    setVisibility('hidden');
    ctx.setState('interrupted');
    expect(kit.running).toBe(false);
    const callsWhileHidden = ctx.resumeCalls;

    FakeAudioContext.allowResume = true;
    setVisibility('visible');
    await flush();
    expect(ctx.resumeCalls).toBeGreaterThan(callsWhileHidden);
    expect(kit.running).toBe(true);
  });

  it('asks to resume when interrupted while the page is visible', async () => {
    const kit = await startAudio();
    const ctx = FakeAudioContext.last;
    const before = ctx.resumeCalls;
    ctx.setState('interrupted');
    await flush();
    expect(ctx.resumeCalls).toBe(before + 1);
    expect(kit.running).toBe(true);
  });

  it('resumes on a tap anywhere, a key, or when the page is shown again', async () => {
    await startAudio();
    const ctx = FakeAudioContext.last;
    FakeAudioContext.allowResume = false;
    for (const type of ['touchend', 'click', 'keydown', 'pageshow', 'focus']) {
      ctx.setState('suspended');
      const before = ctx.resumeCalls;
      window.dispatchEvent(new Event(type));
      expect(ctx.resumeCalls, type).toBe(before + 1);
    }
  });

  it('does nothing on a tap while it runs', async () => {
    await startAudio();
    const ctx = FakeAudioContext.last;
    const before = ctx.resumeCalls;
    window.dispatchEvent(new Event('pointerup'));
    expect(ctx.resumeCalls).toBe(before);
  });

  it('stops listening after close()', async () => {
    const kit = await startAudio();
    const ctx = FakeAudioContext.last;
    await kit.close();
    const before = ctx.resumeCalls;
    window.dispatchEvent(new Event('pointerup'));
    setVisibility('visible');
    expect(ctx.resumeCalls).toBe(before);
  });

  it('reports not running on close()', async () => {
    const kit = await startAudio();
    const seen: boolean[] = [];
    kit.onStateChange((running) => seen.push(running));
    await kit.close();
    expect(seen).toEqual([false]);
  });
});

describe('startAudio: iPhone silent switch', () => {
  it('asks Safari for the playback audio session', async () => {
    const session = { type: 'auto' };
    setNavigator('audioSession', session);
    await startAudio();
    expect(session.type).toBe('playback');
  });

  it('on an iPhone, plays a silent looping <audio> inside the call', () => {
    setNavigator('userAgent', IPHONE_UA);
    const pending = startAudio({ keepAwake: false });
    const audio = playedElements().find((element) => element instanceof HTMLAudioElement);
    expect(audio).toBeDefined();
    expect(audio!.loop).toBe(true);
    expect(audio!.muted).toBe(false);
    expect(audio!.src).toMatch(/^data:audio\/wav;base64,/);
    return pending;
  });

  it('pauses it while the page is hidden and plays it again after', async () => {
    setNavigator('userAgent', IPHONE_UA);
    await startAudio({ keepAwake: false });
    const audio = playedElements().find((element) => element instanceof HTMLAudioElement)!;
    expect(audio.paused).toBe(false);
    setVisibility('hidden');
    expect(audio.paused).toBe(true);
    setVisibility('visible');
    expect(audio.paused).toBe(false);
  });

  it('stops it on close()', async () => {
    setNavigator('userAgent', IPHONE_UA);
    const kit = await startAudio({ keepAwake: false });
    const audio = playedElements().find((element) => element instanceof HTMLAudioElement)!;
    await kit.close();
    expect(audio.paused).toBe(true);
    expect(audio.getAttribute('src')).toBeNull();
  });

  it('leaves Android and computers alone', async () => {
    await startAudio({ keepAwake: false });
    expect(playedElements().some((element) => element instanceof HTMLAudioElement)).toBe(false);
  });

  it('knows an iPad that says it is a Mac', () => {
    const nav = (userAgent: string, maxTouchPoints: number) => ({ userAgent, maxTouchPoints }) as Navigator;
    expect(isAppleTouchDevice(nav(IPHONE_UA, 5))).toBe(true);
    expect(isAppleTouchDevice(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 5))).toBe(true);
    expect(isAppleTouchDevice(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15', 0))).toBe(false);
    expect(isAppleTouchDevice(nav(ANDROID_UA, 5))).toBe(false);
  });

  it('makes a valid silent 16-bit stereo WAV at the context rate', () => {
    const uri = silentWav(44100, 0.1);
    const bytes = Uint8Array.from(atob(uri.split(',')[1]!), (c) => c.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const text = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));
    expect(text(0)).toBe('RIFF');
    expect(text(8)).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(2); // channels
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint16(34, true)).toBe(16); // bits
    expect(view.getUint32(40, true)).toBe(4410 * 4);
    expect(bytes.length).toBe(44 + 4410 * 4);
    expect(bytes.subarray(44).every((b) => b === 0)).toBe(true);
  });
});

describe('startAudio: keep the screen on', () => {
  it('uses the Wake Lock API on secure pages and releases it on close()', async () => {
    const wakeLock = fakeWakeLock();
    const kit = await startAudio();
    await flush();
    expect(wakeLock.request).toHaveBeenCalledWith('screen');
    expect(keepAwakeVideo()).toBeNull();
    await kit.close();
    expect(wakeLock.sentinels[0]!.release).toHaveBeenCalled();
  });

  it('takes the wake lock again when the page comes back', async () => {
    const wakeLock = fakeWakeLock();
    await startAudio();
    await flush();
    setVisibility('hidden');
    wakeLock.sentinels[0]!.release(); // browsers drop it when the page hides
    setVisibility('visible');
    await flush();
    expect(wakeLock.request).toHaveBeenCalledTimes(2);
  });

  it('on plain http, plays a tiny video inside the call: not muted, not looping', () => {
    const pending = startAudio();
    const video = keepAwakeVideo();
    expect(video).not.toBeNull();
    expect(playedElements()).toContain(video);
    expect(video!.muted).toBe(false);
    expect(video!.loop).toBe(false);
    expect(video!.hasAttribute('playsinline')).toBe(true);
    expect(video!.getAttribute('aria-hidden')).toBe('true');
    expect(video!.src).toMatch(/^data:video\/(mp4|webm);base64,/);
    return pending;
  });

  it('picks MP4 where H.264 plays (iPhones), WebM elsewhere', () => {
    const video = document.createElement('video');
    const support = (supported: string[]) =>
      vi.spyOn(video, 'canPlayType').mockImplementation((type) => (supported.some((s) => type.startsWith(s)) ? 'maybe' : ''));
    support(['video/mp4', 'video/webm']);
    expect(keepAwakeSource(video)).toBe(KEEP_AWAKE_MP4);
    support(['video/webm']);
    expect(keepAwakeSource(video)).toBe(KEEP_AWAKE_WEBM);
    support([]);
    expect(keepAwakeSource(video)).toBe(KEEP_AWAKE_MP4);
  });

  it('jumps back before the video ends instead of looping', async () => {
    await startAudio();
    const video = keepAwakeVideo()!;
    let time = KEEP_AWAKE_VIDEO_SECONDS - 0.5;
    Object.defineProperty(video, 'currentTime', {
      configurable: true,
      get: () => time,
      set: (value: number) => {
        time = value;
      },
    });
    video.dispatchEvent(new Event('timeupdate'));
    expect(time).toBe(0);
  });

  it('pauses the video while hidden, plays it again after, removes it on close()', async () => {
    const kit = await startAudio();
    const video = keepAwakeVideo()!;
    setVisibility('hidden');
    expect(video.paused).toBe(true);
    setVisibility('visible');
    expect(video.paused).toBe(false);
    await kit.close();
    expect(video.paused).toBe(true);
    expect(keepAwakeVideo()).toBeNull();
  });

  it('falls back to the video when the wake lock is refused', async () => {
    fakeWakeLock({ refuse: true });
    await startAudio();
    await flush();
    expect(keepAwakeVideo()).not.toBeNull();
  });

  it('does neither with keepAwake: false', async () => {
    const wakeLock = fakeWakeLock();
    await startAudio({ keepAwake: false });
    await flush();
    expect(wakeLock.request).not.toHaveBeenCalled();
    expect(keepAwakeVideo()).toBeNull();
  });
});
