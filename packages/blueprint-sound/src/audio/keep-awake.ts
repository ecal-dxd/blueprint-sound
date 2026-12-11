// Keep the screen on while sound plays (phones).
//
// - Secure pages (https, localhost): the Screen Wake Lock API.
// - Plain http pages (phones on `npx blueprint-sound serve`, ADR 0003): no Wake
//   Lock there, so we play a tiny video, started inside the user's tap.
//
// The video is NOT muted and does NOT loop, unlike the usual advice, because
// both engines ignore such a video (checked in their source, December 2026):
// - WebKit keeps the display on only for a playing video that can produce
//   audio (not muted, volume > 0, with a sound track) and that does not have
//   `loop` set (HTMLMediaElement::shouldDisableSleep).
// - Chromium holds its video wake lock for a hidden or tiny video only when it
//   has audio with volume > 0 (VideoWakeLock::ShouldBeActive).
// So the video carries a silent sound track, and we jump back to its start
// before it ends instead of looping.

import { KEEP_AWAKE_MP4, KEEP_AWAKE_VIDEO_SECONDS, KEEP_AWAKE_WEBM } from './keep-awake-video.js';

export type KeepAwakeMethod = 'wake-lock' | 'video';

interface WakeLockSentinelLike extends EventTarget {
  readonly released: boolean;
  release(): Promise<void>;
}

interface WakeLockLike {
  request(type: 'screen'): Promise<WakeLockSentinelLike>;
}

const noop = () => {};

function wakeLockApi(): WakeLockLike | null {
  if (typeof navigator === 'undefined') return null;
  const api = (navigator as Navigator & { wakeLock?: WakeLockLike }).wakeLock;
  return api && typeof api.request === 'function' ? api : null;
}

/** MP4 where the browser plays H.264 and AAC (iPhones, Android), WebM otherwise. */
export function keepAwakeSource(video: HTMLVideoElement): string {
  const canPlay = (type: string) => {
    try {
      return video.canPlayType(type) !== '';
    } catch {
      return false;
    }
  };
  if (canPlay('video/mp4; codecs="avc1.42E01E, mp4a.40.2"')) return KEEP_AWAKE_MP4;
  if (canPlay('video/webm; codecs="vp8, opus"')) return KEEP_AWAKE_WEBM;
  return KEEP_AWAKE_MP4;
}

function pageHidden(): boolean {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

export class KeepAwake {
  private wanted = false;
  private useVideo: boolean;
  private sentinel: WakeLockSentinelLike | null = null;
  private requesting = false;
  private video: HTMLVideoElement | null = null;

  constructor() {
    this.useVideo = !wakeLockApi();
  }

  /** How the screen is kept on, or null when it is not asked to. */
  get method(): KeepAwakeMethod | null {
    if (!this.wanted) return null;
    return this.useVideo ? 'video' : 'wake-lock';
  }

  /** True while the wake lock is held or the video plays. */
  get active(): boolean {
    if (!this.wanted) return false;
    if (this.useVideo) return !!this.video && !this.video.paused;
    return !!this.sentinel && !this.sentinel.released;
  }

  /** Call inside a tap or click: the video fallback needs a user gesture. */
  start(): void {
    this.wanted = true;
    this.apply();
  }

  /** The page is visible again, or the user tapped: take the screen again. */
  resume(): void {
    if (this.wanted && !pageHidden()) this.apply();
  }

  /** The page is hidden: browsers drop the wake lock themselves; pause the video. */
  pause(): void {
    this.video?.pause();
  }

  stop(): void {
    this.wanted = false;
    const sentinel = this.sentinel;
    this.sentinel = null;
    if (sentinel && !sentinel.released) sentinel.release().catch(noop);
    const video = this.video;
    this.video = null;
    if (video) {
      video.pause();
      video.removeAttribute('src');
      try {
        video.load();
      } catch {
        // Already unloaded.
      }
      video.remove();
    }
  }

  private apply(): void {
    if (this.useVideo) this.playVideo();
    else this.requestWakeLock();
  }

  private requestWakeLock(): void {
    const api = wakeLockApi();
    if (!api) {
      this.useVideo = true;
      this.playVideo();
      return;
    }
    if (this.requesting || (this.sentinel && !this.sentinel.released)) return;
    this.requesting = true;
    let request: Promise<WakeLockSentinelLike>;
    try {
      request = api.request('screen');
    } catch (error) {
      request = Promise.reject(error);
    }
    request.then(
      (sentinel) => {
        this.requesting = false;
        if (!this.wanted) {
          sentinel.release().catch(noop);
          return;
        }
        this.sentinel = sentinel;
        sentinel.addEventListener('release', () => {
          if (this.sentinel === sentinel) this.sentinel = null;
        });
      },
      () => {
        // Refused (battery saver, permissions policy...): fall back to the
        // video. Outside a tap it may be refused too; the next tap retries.
        this.requesting = false;
        if (!this.wanted) return;
        this.useVideo = true;
        this.playVideo();
      },
    );
  }

  private playVideo(): void {
    if (typeof document === 'undefined') return;
    if (!this.video) this.video = this.createVideo();
    const video = this.video;
    if (!video.paused) return;
    try {
      const played = video.play();
      if (played) played.catch(noop);
    } catch {
      // Old engines throw instead of rejecting; the next tap retries.
    }
  }

  private createVideo(): HTMLVideoElement {
    const video = document.createElement('video');
    video.dataset.blueprintSound = 'keep-awake';
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('x-webkit-airplay', 'deny');
    video.setAttribute('aria-hidden', 'true');
    (video as HTMLVideoElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
    video.tabIndex = -1;
    video.controls = false;
    video.preload = 'auto';
    // See the top of this file: no `muted`, no `loop`.
    video.muted = false;
    video.loop = false;
    video.volume = 1;
    video.style.cssText =
      'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;border:0;margin:0;padding:0;';
    video.addEventListener('timeupdate', () => {
      if (video.currentTime > KEEP_AWAKE_VIDEO_SECONDS / 2) video.currentTime = 0;
    });
    video.addEventListener('ended', () => {
      if (this.wanted && this.video === video && !pageHidden()) this.playVideo();
    });
    video.src = keepAwakeSource(video);
    (document.body ?? document.documentElement).appendChild(video);
    return video;
  }
}
