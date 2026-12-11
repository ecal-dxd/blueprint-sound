// The page's one AudioContext, its master bus, and what keeps it alive on phones.

import type { AudioKit, Bio, StartAudioOptions, Unsubscribe } from '../contracts.js';
import { KeepAwake } from './keep-awake.js';
import { SilentSwitch, preferPlaybackSession } from './silent-switch.js';

/** Master volume when none is given. */
export const DEFAULT_VOLUME = 0.8;

/** Time constant of volume changes, in seconds: quick, but never a click. */
const VOLUME_TIME_CONSTANT = 0.02;

/** How long startAudio() waits for the browser to start sound before it returns anyway. */
const START_TIMEOUT_MS = 1500;

/**
 * The limiter at the end of the bus. Instruments aim for peaks at −6 dBFS, so
 * it only acts when several play loud at once. (The Web Audio compressor adds
 * its own make-up gain, about +1.7 dB with these settings.)
 */
const LIMITER = { threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.25 } as const;

/** Events that count as a user gesture: audio may start or resume inside them. */
const GESTURE_EVENTS = ['pointerup', 'touchend', 'click', 'keydown'] as const;

const listenerOptions: AddEventListenerOptions = { capture: true, passive: true };

const noop = () => {};

/** The Bio clock's default (contracts.ts: Bio.clock). Restored on close(). */
const wallClock = () => performance.now() / 1000;

function audioContextClass(): typeof AudioContext | undefined {
  const scope = globalThis as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return scope.AudioContext ?? scope.webkitAudioContext;
}

function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** Kits that were closed, so helpers such as tapToStart() can stop watching them. */
const closedKits = new WeakSet<AudioKit>();

export function isClosed(kit: AudioKit): boolean {
  return closedKits.has(kit);
}

let shared: PageAudio | null = null;

/** The running page audio, if startAudio() was called and the kit is not closed. */
export function currentKit(): AudioKit | null {
  return shared?.kit ?? null;
}

/**
 * Start sound for this page and return its AudioKit.
 *
 * Call it from a tap or click: browsers, and phones above all, only start
 * audio inside a user gesture. Everything that needs the gesture happens
 * before this function returns its promise, so do not `await` anything before
 * calling it.
 *
 * There is one AudioContext per page. A second call returns the same kit
 * (and resumes it if the phone had stopped it); its options apply only where
 * given. After `close()`, the next call starts a new context.
 *
 * If the browser does not start sound (no tap, a call in progress...), the
 * promise still resolves after a short wait, with `running` false. The next
 * tap anywhere on the page starts it.
 */
export function startAudio(options: StartAudioOptions = {}): Promise<AudioKit> {
  try {
    let page = shared;
    // Someone closed kit.ctx directly: start again with a fresh context.
    if (page && page.ctx.state === 'closed') {
      void page.close();
      page = null;
    }
    if (page) page.configure(options);
    else page = shared = new PageAudio(options);
    page.unlock();
    const started = page;
    return started.whenRunning(START_TIMEOUT_MS).then(() => started.kit);
  } catch (error) {
    return Promise.reject(error);
  }
}

class PageAudio {
  readonly ctx: AudioContext;
  readonly kit: AudioKit;
  private readonly input: GainNode;
  private readonly volume: GainNode;
  private readonly limiter: DynamicsCompressorNode;
  private readonly silentSwitch: SilentSwitch;
  private readonly keepAwake = new KeepAwake();
  private keepAwakeWanted: boolean;
  private readonly listeners = new Set<(running: boolean) => void>();
  private readonly bios = new Set<Bio>();
  private lastRunning: boolean;
  private closed = false;

  private readonly onGesture = () => this.wake();
  private readonly onVisibility = () => {
    if (pageHidden()) {
      this.silentSwitch.pause();
      this.keepAwake.pause();
    } else {
      this.wake();
    }
  };
  private readonly onContextState = () => this.contextStateChanged();

  constructor(options: StartAudioOptions) {
    const Context = audioContextClass();
    if (!Context) throw new Error('blueprint-sound: this browser cannot play sound (it has no Web Audio).');

    // Before the context exists: ask Safari for the session that ignores the silent switch.
    preferPlaybackSession();

    const ctx = new Context();
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.volume = ctx.createGain();
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = LIMITER.threshold;
    this.limiter.knee.value = LIMITER.knee;
    this.limiter.ratio.value = LIMITER.ratio;
    this.limiter.attack.value = LIMITER.attack;
    this.limiter.release.value = LIMITER.release;
    this.volume.gain.value = clamp01(options.volume ?? DEFAULT_VOLUME);
    this.input.connect(this.volume);
    this.volume.connect(this.limiter);
    this.limiter.connect(ctx.destination);

    this.silentSwitch = new SilentSwitch(ctx.sampleRate);
    this.keepAwakeWanted = options.keepAwake ?? true;
    this.lastRunning = ctx.state === 'running';
    if (options.bio) this.useBio(options.bio);

    ctx.addEventListener('statechange', this.onContextState);
    if (typeof window !== 'undefined') {
      for (const type of GESTURE_EVENTS) window.addEventListener(type, this.onGesture, listenerOptions);
      window.addEventListener('pageshow', this.onGesture);
      window.addEventListener('focus', this.onGesture);
    }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVisibility);

    const page = this;
    this.kit = {
      ctx,
      input: this.input,
      setVolume: (volume: number) => page.setVolume(volume),
      get running() {
        return page.running;
      },
      onStateChange: (callback: (running: boolean) => void) => page.onStateChange(callback),
      close: () => page.close(),
    };
  }

  get running(): boolean {
    return !this.closed && this.ctx.state === 'running';
  }

  /** Options given to a later startAudio() call. */
  configure(options: StartAudioOptions): void {
    if (options.volume !== undefined) this.setVolume(options.volume);
    if (options.keepAwake !== undefined) {
      this.keepAwakeWanted = options.keepAwake;
      if (!options.keepAwake) this.keepAwake.stop();
    }
    if (options.bio) this.useBio(options.bio);
  }

  /** Everything that needs the user's gesture. Synchronous on purpose. */
  unlock(): void {
    if (this.closed) return;
    this.silentSwitch.start();
    if (this.ctx.state !== 'running') {
      this.ctx.resume().catch(noop);
      this.playOneSilentSample();
    }
    if (this.keepAwakeWanted) this.keepAwake.start();
  }

  /** Try to get sound back after the phone stopped it. Works best inside a tap. */
  wake(): void {
    if (this.closed || pageHidden()) return;
    this.silentSwitch.resume();
    if (this.ctx.state !== 'running' && this.ctx.state !== 'closed') this.ctx.resume().catch(noop);
    if (this.keepAwakeWanted) this.keepAwake.resume();
  }

  setVolume(volume: number): void {
    if (this.closed || typeof volume !== 'number' || Number.isNaN(volume)) return;
    const gain = this.volume.gain;
    const now = this.ctx.currentTime;
    const param = gain as AudioParam & { cancelAndHoldAtTime?: (time: number) => AudioParam };
    if (typeof param.cancelAndHoldAtTime === 'function') {
      param.cancelAndHoldAtTime(now);
    } else {
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(gain.value, now);
    }
    gain.setTargetAtTime(clamp01(volume), now, VOLUME_TIME_CONSTANT);
  }

  onStateChange(callback: (running: boolean) => void): Unsubscribe {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  }

  whenRunning(timeoutMs: number): Promise<void> {
    if (this.running || this.closed) return Promise.resolve();
    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        off();
        resolve();
      };
      const timer = setTimeout(finish, timeoutMs);
      const off = this.onStateChange((running) => {
        if (running) finish();
      });
    });
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    closedKits.add(this.kit);
    if (shared === this) shared = null;

    this.ctx.removeEventListener('statechange', this.onContextState);
    if (typeof window !== 'undefined') {
      for (const type of GESTURE_EVENTS) window.removeEventListener(type, this.onGesture, listenerOptions);
      window.removeEventListener('pageshow', this.onGesture);
      window.removeEventListener('focus', this.onGesture);
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVisibility);

    this.silentSwitch.stop();
    this.keepAwake.stop();
    for (const bio of this.bios) bio.useClock(wallClock);
    this.bios.clear();
    try {
      this.input.disconnect();
      this.volume.disconnect();
      this.limiter.disconnect();
    } catch {
      // Already disconnected.
    }

    if (this.lastRunning) {
      this.lastRunning = false;
      this.emit(false);
    }
    this.listeners.clear();
    if (this.ctx.state !== 'closed') await this.ctx.close().catch(noop);
  }

  private useBio(bio: Bio): void {
    this.bios.add(bio);
    const ctx = this.ctx;
    bio.useClock(() => ctx.currentTime);
  }

  private contextStateChanged(): void {
    if (this.closed) return;
    const running = this.running;
    if (running !== this.lastRunning) {
      this.lastRunning = running;
      this.emit(running);
    }
    // Safari's own state for a phone call, Siri or another app's audio. It
    // often resumes by itself; asking again does no harm.
    if ((this.ctx.state as string) === 'interrupted' && !pageHidden()) this.ctx.resume().catch(noop);
  }

  private emit(running: boolean): void {
    for (const callback of [...this.listeners]) {
      try {
        callback(running);
      } catch (error) {
        console.error('blueprint-sound: an onStateChange callback failed', error);
      }
    }
  }

  /** Old iOS versions only unlocked Web Audio once a source started inside the tap. */
  private playOneSilentSample(): void {
    try {
      const source = this.ctx.createBufferSource();
      source.buffer = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      source.connect(this.ctx.destination);
      source.onended = () => source.disconnect();
      source.start(0);
    } catch {
      // Not needed on current browsers.
    }
  }
}
