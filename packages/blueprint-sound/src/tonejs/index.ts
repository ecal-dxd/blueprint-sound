/**
 * blueprint-sound/tonejs: an optional add-on to use Tone.js with the toolkit.
 *
 * The package never loads Tone.js: you load it and pass it in, so nothing
 * changes for pages that don't use it.
 *
 * ESM:  import { useTone, mapSignal, mapEvent } from 'blueprint-sound/tonejs'
 *       (CDN: https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/tonejs.js)
 * CDN:  <script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/tonejs.iife.js"></script> → window.BlueprintSoundToneJs
 *
 *   useTone(Tone, audio)                        Tone.js plays through the toolkit's audio, on one clock
 *   mapSignal(bio, signal, param, options)      a signal drives a Tone.js parameter (a Mapping in code)
 *   mapEvent(bio, event, instrument, options)   an Event, or a signal crossing a level, plays a Tone.js instrument
 *
 * Student guide: docs/students/tonejs.md.
 */
export { useTone, TONE_SCRIPT } from './link.js';
export { FRAME_TAU, LOST_TAU, mapSignal, RETURN_TAU, TEMPO_EVERY } from './signal.js';
export { DEFAULT_DURATION, DEFAULT_NOTE, mapEvent, MIN_GAP } from './event.js';
export type {
  CrossingOptions,
  EventCallback,
  EventOptions,
  MappedEvent,
  ParamLike,
  SignalCallback,
  SignalOptions,
  SignalTarget,
  ToneInstrumentLike,
  ToneLike,
  ToneNote,
  TonePlayerLike,
  TriggerTarget,
} from './types.js';
