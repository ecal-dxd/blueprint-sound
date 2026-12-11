// DEV STAND-IN for T02 (startAudio, tapToStart). Delete when T02 lands on main.
import type { AudioKit, StartAudioOptions, Unsubscribe } from 'blueprint-sound';

let shared: AudioKit | null = null;

export async function startAudio(options: StartAudioOptions = {}): Promise<AudioKit> {
  if (shared) {
    const ctx = shared.ctx;
    options.bio?.useClock(() => ctx.currentTime);
    void ctx.resume();
    return shared;
  }
  const Ctor =
    globalThis.AudioContext ?? (globalThis as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctor({ latencyHint: 'playback' });
  const resumed = ctx.resume(); // inside the gesture
  const input = ctx.createGain();
  const volume = ctx.createGain();
  volume.gain.value = options.volume ?? 0.8;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3;
  limiter.knee.value = 0;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.2;
  input.connect(volume).connect(limiter).connect(ctx.destination);
  options.bio?.useClock(() => ctx.currentTime);

  const listeners = new Set<(running: boolean) => void>();
  ctx.onstatechange = () => listeners.forEach((l) => l(ctx.state === 'running'));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void ctx.resume();
  });

  shared = {
    ctx,
    input,
    setVolume(v: number) {
      volume.gain.setTargetAtTime(Math.min(1, Math.max(0, v)), ctx.currentTime, 0.03);
    },
    get running() {
      return ctx.state === 'running';
    },
    onStateChange(cb): Unsubscribe {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async close() {
      await ctx.close();
      shared = null;
    },
  };
  await resumed;
  return shared;
}

export function tapToStart(
  options: StartAudioOptions & { label?: string; container?: HTMLElement } = {},
): Promise<AudioKit> {
  return new Promise((resolve, reject) => {
    const overlay = document.createElement('div');
    overlay.className = 'dev-tap-overlay';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = options.label ?? 'Tap to start sound';
    overlay.append(button);
    (options.container ?? document.body).append(overlay);
    button.focus();
    button.addEventListener('click', () => {
      startAudio(options).then((kit) => {
        overlay.remove();
        resolve(kit);
      }, reject);
    });
  });
}
