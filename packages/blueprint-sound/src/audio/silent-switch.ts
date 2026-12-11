// iPhone silent switch.
//
// On iOS, Web Audio alone plays in the "ambient" audio session, which the
// silent switch mutes. Two things move a page to the "playback" session:
//
// 1. `navigator.audioSession.type = 'playback'` (Safari 16.4 and later).
// 2. An HTML <audio> element that plays audibly. WebKit picks the playback
//    session as soon as any <audio> or <video> element that can produce sound
//    is playing (MediaSessionManagerCocoa::updateSessionState). It does not
//    look at the samples, so a silent file counts, as long as the element is
//    not muted. This is the long-standing fallback (unmute-ios-audio,
//    swevans/unmute).
//
// We do both. The <audio> element must start inside the user's tap.

/** Duration of the generated silent WAV, in seconds. It loops. */
const SILENCE_SECONDS = 0.1;

interface AudioSessionLike {
  type: string;
}

/** iPhone, iPod, or an iPad (which reports itself as a Mac with a touch screen). */
export function isAppleTouchDevice(nav: Navigator = navigator): boolean {
  const ua = nav.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua)) return true;
  return /Macintosh/.test(ua) && (nav.maxTouchPoints ?? 0) > 1;
}

/**
 * Ask Safari for the playback audio session, so the silent switch does not
 * mute Web Audio. Returns false where the Audio Session API does not exist.
 */
export function preferPlaybackSession(nav: Navigator = navigator): boolean {
  const session = (nav as Navigator & { audioSession?: AudioSessionLike }).audioSession;
  if (!session) return false;
  try {
    session.type = 'playback';
    return session.type === 'playback';
  } catch {
    return false;
  }
}

/**
 * A silent 16-bit stereo WAV at the audio context's sample rate, as a data URI.
 * 16-bit at the context's rate, not 8-bit: on iOS, Web Audio is mixed with the
 * HTML audio stream, and a low-quality file is reported to lower the quality
 * of everything else.
 */
export function silentWav(sampleRate: number, seconds = SILENCE_SECONDS): string {
  const rate = Math.max(8000, Math.round(sampleRate) || 48000);
  const channels = 2;
  const bytesPerSample = 2;
  const frames = Math.max(1, Math.round(rate * seconds));
  const dataBytes = frames * channels * bytesPerSample;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) bytes[offset + i] = text.charCodeAt(i);
  };
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // fmt chunk size
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, bytesPerSample * 8, true);
  ascii(36, 'data');
  view.setUint32(40, dataBytes, true);
  // The samples stay 0: silence.

  let binary = '';
  const chunk = 0x2000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:audio/wav;base64,${btoa(binary)}`;
}

const noop = () => {};

/**
 * Keeps a silent <audio> element playing on iPhones and iPads, so the silent
 * switch does not mute the page. Does nothing on other devices.
 */
export class SilentSwitch {
  private element: HTMLAudioElement | null = null;
  private readonly enabled: boolean;

  constructor(
    private readonly sampleRate: number,
    enabled: boolean = isAppleTouchDevice(),
  ) {
    this.enabled = enabled && typeof document !== 'undefined';
  }

  /** True while the silent element plays. */
  get playing(): boolean {
    return !!this.element && !this.element.paused;
  }

  /** Start, or restart. Call it inside a tap or click the first time. */
  start(): void {
    if (!this.enabled) return;
    if (!this.element) this.element = this.create();
    this.play();
  }

  /** Play again if the system paused it (page hidden, Control Center...). */
  resume(): void {
    if (this.element && this.element.paused) this.play();
  }

  /** Pause while the page is hidden, so the lock screen shows no player for it. */
  pause(): void {
    this.element?.pause();
  }

  stop(): void {
    const element = this.element;
    if (!element) return;
    this.element = null;
    element.pause();
    element.removeAttribute('src');
    try {
      element.load();
    } catch {
      // Some engines throw on load() without a source: it is already unloaded.
    }
  }

  private create(): HTMLAudioElement {
    const element = document.createElement('audio');
    element.setAttribute('x-webkit-airplay', 'deny');
    element.dataset.blueprintSound = 'silent-switch';
    (element as HTMLAudioElement & { disableRemotePlayback?: boolean }).disableRemotePlayback = true;
    element.controls = false;
    element.preload = 'auto';
    element.loop = true;
    // Not muted and full volume, or WebKit does not count it as audible.
    element.muted = false;
    element.volume = 1;
    element.src = silentWav(this.sampleRate);
    return element;
  }

  private play(): void {
    const element = this.element;
    if (!element) return;
    try {
      const played = element.play();
      // Refused without a tap: the next tap tries again (see resume()).
      if (played) played.catch(noop);
    } catch {
      // Old engines throw instead of rejecting.
    }
  }
}
