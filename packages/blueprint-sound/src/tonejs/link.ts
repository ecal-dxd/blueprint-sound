// Optional Tone.js add-on: Tone.js plays through the toolkit's own audio, on
// one clock with SimData's events.
import type { AudioKit, Bio } from '../contracts.js';
import type { ToneLike } from './types.js';

export const PREFIX = 'blueprint-sound/tonejs:';

/** The Tone.js build the docs and recipes load (and the tests use). */
export const TONE_SCRIPT = 'https://cdn.jsdelivr.net/npm/tone@15.1.22/build/Tone.js';

interface Link {
  tone: ToneLike;
  audio: AudioKit;
}

let link: Link | null = null;

interface ToneNodeLike {
  connect(destination: AudioNode): unknown;
  disconnect(): unknown;
}

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;

/**
 * Make Tone.js play through the toolkit's audio. Call it once, right after
 * `await startAudio({ bio })` inside the click, then make your Tone.js
 * instruments.
 *
 * - Tone.js uses the toolkit's AudioContext, so the times SimData's events
 *   carry are Tone.js times too.
 * - What you send `.toDestination()` goes through the toolkit's volume and
 *   limiter, so `audio.setVolume()` turns Tone.js down too.
 * - The sound is already started: you don't need `Tone.start()` (it does no harm).
 *
 * ```js
 * const audio = await startAudio({ bio });
 * useTone(Tone, audio);
 * const synth = new Tone.Synth().toDestination();
 * ```
 */
export function useTone(Tone: ToneLike, audio: AudioKit): void {
  if (!isObject(Tone) || typeof Tone.setContext !== 'function' || typeof Tone.getContext !== 'function') {
    throw new Error(
      `${PREFIX} useTone(Tone, audio): the first argument must be Tone.js. Load it before your own script: <script src="${TONE_SCRIPT}"></script>`,
    );
  }
  if (!isObject(audio) || !isObject(audio.ctx) || !isObject(audio.input)) {
    throw new Error(`${PREFIX} useTone(Tone, audio): the second argument must be the audio from \`await startAudio({ bio })\`.`);
  }
  if (link && link.tone === Tone && link.audio === audio) return;

  (Tone.setContext as (context: BaseAudioContext) => void)(audio.ctx);
  const context = Tone.getContext();
  if (!isObject(context) || context.rawContext !== audio.ctx) {
    throw new Error(`${PREFIX} useTone(Tone, audio): Tone.js did not take the toolkit's AudioContext. Use Tone.js 14.7 or later.`);
  }

  // Tone's own output (where .toDestination() goes) now feeds the toolkit's bus
  // instead of the speakers, so the toolkit's volume and limiter apply to it.
  const destination = typeof Tone.getDestination === 'function' ? Tone.getDestination() : Tone.Destination;
  const output = isObject(destination) ? (destination.output as ToneNodeLike | undefined) : undefined;
  if (!output || typeof output.connect !== 'function' || typeof output.disconnect !== 'function') {
    throw new Error(`${PREFIX} useTone(Tone, audio): this Tone.js has no Destination to connect. Use Tone.js 14.7 or later.`);
  }
  output.disconnect();
  output.connect(audio.input);

  link = { tone: Tone, audio };

  // Phones open the page over plain http (ADR 0003), where browsers have no
  // AudioWorklet: the few Tone.js nodes built on it fail there.
  if ((audio.ctx as { audioWorklet?: unknown }).audioWorklet === undefined) {
    console.info(`${PREFIX} ${PLAIN_HTTP_NOTE}`);
  }
}

/**
 * The Tone.js nodes built on AudioWorklet, which browsers only give to https
 * and localhost pages: they fail on plain http (phones, ADR 0003).
 */
export const WORKLET_NODES = ['Freeverb', 'JCReverb', 'PluckSynth', 'BitCrusher', 'FeedbackCombFilter', 'LowpassCombFilter'];

/** Shown on plain http pages (phones). */
export const PLAIN_HTTP_NOTE =
  `This page is plain http (as on a phone), so these Tone.js nodes do not work here: ${WORKLET_NODES.join(', ')}. ` +
  'For space, use Tone.Reverb instead of Freeverb or JCReverb.';

/** The AudioContext useTone() shared with Tone.js, if it was called. */
export function linkedContext(): BaseAudioContext | null {
  return link?.audio.ctx ?? null;
}

/** For tests: forget useTone(). */
export function resetLink(): void {
  link = null;
}

/** A Tone.js object's own context (Tone objects carry one), or null. */
function contextOf(target: unknown): { currentTime: number; rawContext?: unknown } | null {
  if (!isObject(target) && typeof target !== 'function') return null;
  const context = (target as { context?: unknown }).context;
  if (isObject(context) && typeof context.currentTime === 'number') return context as { currentTime: number; rawContext?: unknown };
  return null;
}

const warned = new WeakSet<object>();

/** Say once per object, in the console, when a Tone.js object was made before useTone(). */
export function checkContext(target: unknown, call: string): void {
  const shared = linkedContext();
  const own = contextOf(target);
  if (!shared || !own || own.rawContext === undefined || own.rawContext === shared) return;
  if (warned.has(target as object)) return;
  warned.add(target as object);
  console.warn(
    `${PREFIX} ${call}: this Tone.js object plays in another AudioContext than the toolkit, so you may hear nothing. ` +
      'Make your Tone.js instruments after useTone(Tone, audio), inside the click. ' +
      'Tone.Transport, Tone.Destination and Tone.context also stay on that other AudioContext: ' +
      'use Tone.getTransport(), Tone.getDestination() and Tone.getContext() instead.',
  );
}

/** Now, on the audio clock that `target` plays on. */
export function audioNow(bio: Bio, target?: unknown): number {
  const own = contextOf(target);
  if (own) return own.currentTime;
  const shared = linkedContext();
  return shared ? shared.currentTime : bio.clock();
}

/**
 * A time on the Bio clock (an event's `time`) as a time on the audio clock.
 * With startAudio({ bio }) the two clocks are one and this changes nothing.
 */
export function toAudioTime(bio: Bio, time: number, now: number): number {
  return time - bio.clock() + now;
}

const reported = new Set<string>();

/** Errors from Tone.js or the student's function: once each, in the console, without stopping the stream. */
export function report(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  if (reported.has(message)) return;
  reported.add(message);
  console.error(PREFIX, err);
}
