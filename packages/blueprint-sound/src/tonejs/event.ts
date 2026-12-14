// Optional Tone.js add-on: an Event or a Crossing plays a Tone.js instrument (mapEvent).
import type { Bio, BioEventMap, CrossEvent, CrossOptions, EventName, ReadableName, Unsubscribe } from '../contracts.js';
import { DERIVED, EVENTS, SIGNALS } from '../contracts.js';
import { audioNow, checkContext, PREFIX, report, toAudioTime } from './link.js';
import type { CrossingOptions, EventOptions, MappedEvent, ToneNote, TriggerTarget } from './types.js';

const READABLE: readonly string[] = [...SIGNALS, ...DERIVED];

/** The note a Tone.js instrument plays when no `note` is given: D, the toolkit's key. */
export const DEFAULT_NOTE = 'D4';
/** How long that note lasts when no `duration` is given. */
export const DEFAULT_DURATION = '8n';
/**
 * Two notes on one Tone.js instrument never start at exactly the same time:
 * Tone.js throws "Start time must be strictly greater than previous start
 * time". The later one moves this many seconds later.
 */
export const MIN_GAP = 0.001;

/** Tone.js instruments whose triggerAttackRelease() takes no note. */
const NO_NOTE = new Set(['NoiseSynth', 'Envelope', 'AmplitudeEnvelope', 'FrequencyEnvelope']);

type Call = (...args: unknown[]) => unknown;

/** The last start time on each target, so two starts never share a time. */
const lastStart = new WeakMap<object, number>();

function checkTarget(target: unknown, call: string): void {
  if (typeof target === 'function') return;
  if (typeof target === 'object' && target !== null) {
    const t = target as Record<string, unknown>;
    if (typeof t.triggerAttackRelease === 'function' || typeof t.start === 'function') return;
  }
  throw new Error(
    `${PREFIX} ${call}: the target must be a Tone.js instrument (new Tone.Synth(), new Tone.MembraneSynth()...), ` +
      `a Tone.js Player, or a function (time, event) => {}. It is ${target === null ? 'null' : typeof target}.`,
  );
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * An Event or a Crossing plays a Tone.js instrument, at the event's own time.
 *
 * `from` is an Event ('heartbeat', 'breath.in', 'eda.burst'...) or a signal:
 * then it plays each time the signal crosses `level` (0–1), going 'up'
 * (default), 'down' or 'both'. The target is a Tone.js instrument (it plays
 * `note` for `duration`), a Player (it starts), or your own function, called
 * with the audio time first. Returns a function that stops the mapping.
 *
 * ```js
 * mapEvent(bio, 'heartbeat', kick, { note: 'D1', velocity: (e) => 0.5 + 0.5 * e.strength });
 * mapEvent(bio, 'calm', bell, { level: 0.7, note: 'A5' });            // calm rises past 70%
 * mapEvent(bio, 'breath.in', (time) => noise.triggerAttackRelease('2n', time));
 * ```
 */
export function mapEvent<E extends EventName>(
  bio: Bio,
  from: E,
  target: TriggerTarget<BioEventMap[E]>,
  options?: EventOptions<BioEventMap[E]>,
): Unsubscribe;
export function mapEvent(bio: Bio, from: ReadableName, target: TriggerTarget<CrossEvent>, options: CrossingOptions): Unsubscribe;
export function mapEvent(
  bio: Bio,
  from: EventName | ReadableName,
  target: TriggerTarget<never>,
  options: EventOptions<never> & Partial<CrossOptions> = {},
): Unsubscribe {
  const call = `mapEvent(bio, '${String(from)}', …)`;
  const isEvent = (EVENTS as readonly string[]).includes(from);
  if (!isEvent && !READABLE.includes(from)) {
    throw new Error(
      `${PREFIX} ${call}: '${String(from)}' is not an event or a signal. Events are: ${EVENTS.join(', ')}. ` +
        `Signals (with a level to cross) are: ${READABLE.join(', ')}.`,
    );
  }
  checkTarget(target, call);
  if (typeof options !== 'object' || options === null) throw new Error(`${PREFIX} ${call}: the options must be an object, like { note: 'D4' }.`);
  if (!isEvent && options.level === undefined) {
    throw new Error(
      `${PREFIX} ${call}: a signal needs a level to cross, from 0 to 1, like mapEvent(bio, '${String(from)}', synth, { level: 0.7 }).`,
    );
  }
  checkContext(target, call);

  const opts = options as EventOptions<MappedEvent>;
  const play = player(target as TriggerTarget<MappedEvent>, opts);
  const key: object = target;

  const fire = (event: MappedEvent): void => {
    try {
      const now = audioNow(bio, target);
      let time = Math.max(toAudioTime(bio, event.time, now), now);
      const previous = lastStart.get(key);
      if (previous !== undefined && time < previous + MIN_GAP) time = previous + MIN_GAP;
      lastStart.set(key, time);
      play(time, event);
    } catch (err) {
      report(err);
    }
  };

  if (isEvent) return bio.on(from as EventName, fire as (event: BioEventMap[EventName]) => void);
  const cross: CrossOptions = { level: options.level! };
  if (options.direction !== undefined) cross.direction = options.direction;
  if (options.margin !== undefined) cross.margin = options.margin;
  return bio.onCross(from as ReadableName, cross, fire);
}

/** How to play the target for one event. */
function player(target: TriggerTarget<MappedEvent>, options: EventOptions<MappedEvent>): (time: number, event: MappedEvent) => void {
  if (typeof target === 'function') return (time, event) => target(time, event);
  const t = target as unknown as Record<string, unknown>;
  if (typeof t.triggerAttackRelease === 'function') {
    const trigger = (t.triggerAttackRelease as Call).bind(target);
    const takesNote = !NO_NOTE.has(String(t.name));
    return (time, event) => {
      const duration = options.duration ?? DEFAULT_DURATION;
      const v = typeof options.velocity === 'function' ? options.velocity(event) : options.velocity;
      const velocity = typeof v === 'number' && Number.isFinite(v) ? clamp01(v) : 1;
      if (!takesNote) {
        trigger(duration, time, velocity);
        return;
      }
      const note: ToneNote | ToneNote[] = typeof options.note === 'function' ? options.note(event) : (options.note ?? DEFAULT_NOTE);
      trigger(note, duration, time, velocity);
    };
  }
  const start = (t.start as Call).bind(target);
  return (time) => {
    start(time);
  };
}
