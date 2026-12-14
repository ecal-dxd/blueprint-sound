// Type check only (npm run typecheck), never run: the Tone.js add-on accepts
// the real Tone.js 15 objects students pass it, and refuses the usual mistakes.
// `tone` is a devDependency for this file alone; the package never imports it.
import type * as ToneJs from 'tone';
import type { AudioKit, Bio } from 'blueprint-sound';
import { mapEvent, mapSignal, useTone } from '../src/tonejs/index.js';

declare const Tone: typeof ToneJs;
declare const audio: AudioKit;
declare const bio: Bio;
declare const filter: ToneJs.Filter;
declare const synth: ToneJs.Synth;
declare const pad: ToneJs.PolySynth;
declare const kick: ToneJs.MembraneSynth;
declare const noise: ToneJs.NoiseSynth;
declare const player: ToneJs.Player;
declare const gain: ToneJs.Gain;
declare const lfo: ToneJs.LFO;
declare const native: AudioParam;

export function realTone(): void {
  useTone(Tone, audio);

  mapSignal(bio, 'calm', filter.frequency, { outRange: [300, 3000], curve: 'exp' });
  mapSignal(bio, 'breath', synth.volume, { outRange: [-30, -6], lost: 'hold' });
  mapSignal(bio, 'bpm', Tone.getTransport().bpm, { outRange: [40, 180] });
  mapSignal(bio, 'focus', lfo.frequency, { outRange: [1, 8] });
  mapSignal(bio, 'alpha', gain.gain, { contrast: 0.5, smoothing: 1 });
  mapSignal(bio, 'eda.tonic', native);
  mapSignal(bio, 'heart.phase', (value, time) => synth.detune.setValueAtTime(value * 100, time));

  mapEvent(bio, 'heartbeat', kick, { note: 'D1', velocity: (e) => 0.4 + 0.6 * e.strength });
  mapEvent(bio, 'calm', pad, { level: 0.7, note: ['D4', 'A4', 'E5'], duration: '2n' });
  mapEvent(bio, 'focus', synth, { level: 0.6, direction: 'both', note: (e) => (e.direction === 'up' ? 'A4' : 'D4') });
  mapEvent(bio, 'breath.in', noise, { duration: '2n' });
  mapEvent(bio, 'eda.burst', player);
  mapEvent(bio, 'heartbeat', (time, e) => synth.triggerAttackRelease('D2', '8n', time, e.strength));

  // @ts-expect-error a signal needs a level to cross
  mapEvent(bio, 'calm', synth);
  // @ts-expect-error the filter's parameter (filter.frequency), not the filter
  mapSignal(bio, 'calm', filter);
  // @ts-expect-error not a signal
  mapSignal(bio, 'clam', gain.gain);
  // @ts-expect-error a heartbeat has no direction
  mapEvent(bio, 'heartbeat', synth, { note: (e) => (e.direction === 'up' ? 'A4' : 'D4') });
}
