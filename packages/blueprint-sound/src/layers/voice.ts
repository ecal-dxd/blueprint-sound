/**
 * Play one note of a Sample set: one buffer source per zone, through an
 * envelope (attack, hold, decay, sustain, release) and a panner.
 */
import { playbackRate, type SampleSet, type SampleZone, zonesFor } from './samples.js';

export interface NoteOptions {
  /** MIDI note. */
  note: number;
  /** MIDI velocity 1–127: picks velocity layers. Default 100. */
  velocity?: number;
  /** Linear gain. Default 1. */
  gain?: number;
  /** Audio time to start. */
  time: number;
  /** Seconds until the note is released. Undefined: it holds until stop(). */
  length?: number;
  /**
   * Loop even zones that have no loop points (the whole sound loops). For
   * layers that hold a sound for as long as the Scene plays.
   */
  forceLoop?: boolean;
  /** A node whose output (cents) is added to the note's detune: a layer's pitch. */
  detune?: AudioNode;
}

export interface Voice {
  /** Release the note at an audio time (default now). */
  stop(time?: number): void;
  /** Stop at once, without the release (a few ms fade). */
  kill(): void;
  /** Called once every source has ended. */
  onended: (() => void) | null;
}

const MIN_ATTACK = 0.002;
const MIN_RELEASE = 0.03;
/** setTargetAtTime reaches ~98 % after 4 time constants. */
const TAU = 4;

function startZone(ctx: BaseAudioContext, zone: SampleZone, o: NoteOptions, destination: AudioNode) {
  const t = o.time;
  const source = ctx.createBufferSource();
  source.buffer = zone.buffer;
  source.playbackRate.value = playbackRate(zone, o.note);
  if (zone.loop || o.forceLoop) {
    source.loop = true;
    const duration = zone.buffer.duration;
    const [a, b] = zone.loop ?? [0, duration];
    if (b > a && b <= duration + 1e-6) {
      source.loopStart = Math.max(0, a);
      source.loopEnd = Math.min(duration, b);
    }
  }

  const env = ctx.createGain();
  const peak = (o.gain ?? 1) * Math.pow(10, (zone.gainDb ?? 0) / 20);
  const attack = Math.max(MIN_ATTACK, zone.attack ?? MIN_ATTACK);
  const hold = Math.max(0, zone.hold ?? 0);
  const sustain = Math.min(1, Math.max(0, zone.sustain ?? 1));
  env.gain.value = 0;
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(peak, t + attack);
  if (sustain < 1) env.gain.setTargetAtTime(peak * sustain, t + attack + hold, Math.max(0.005, zone.decay ?? 0.3) / TAU);

  let out: AudioNode = env;
  let panner: StereoPannerNode | null = null;
  if (zone.pan && typeof ctx.createStereoPanner === 'function') {
    panner = ctx.createStereoPanner();
    panner.pan.value = Math.min(1, Math.max(-1, zone.pan));
    env.connect(panner);
    out = panner;
  }
  // Browsers without detune on buffer sources (old Safari) keep the note as it is.
  const detune = o.detune && source.detune ? source.detune : null;
  if (detune) o.detune!.connect(detune);
  source.connect(env);
  out.connect(destination);
  source.start(t);
  return { source, env, panner, detune, release: Math.max(MIN_RELEASE, zone.release ?? 0.2) };
}

/** Play a note now or later. Returns null when the set has no zone at all. */
export function playNote(ctx: BaseAudioContext, set: SampleSet, o: NoteOptions, destination: AudioNode): Voice | null {
  const zones = zonesFor(set, o.note, o.velocity ?? 100);
  if (!zones.length) return null;
  const parts = zones.map((z) => startZone(ctx, z, o, destination));
  let open = parts.length;
  let stopped = false;
  const voice: Voice = {
    onended: null,
    stop(time = ctx.currentTime) {
      if (stopped) return;
      stopped = true;
      const at = Math.max(time, o.time);
      for (const p of parts) {
        p.env.gain.cancelScheduledValues(at);
        p.env.gain.setTargetAtTime(0, at, p.release / TAU);
        try {
          p.source.stop(at + p.release * 1.5 + 0.05);
        } catch {
          /* already stopped */
        }
      }
    },
    kill() {
      stopped = true;
      const at = ctx.currentTime;
      for (const p of parts) {
        p.env.gain.cancelScheduledValues(at);
        p.env.gain.setTargetAtTime(0, at, 0.005);
        try {
          p.source.stop(at + 0.03);
        } catch {
          /* already stopped */
        }
      }
    },
  };
  for (const p of parts) {
    p.source.onended = () => {
      if (p.detune) {
        try {
          o.detune!.disconnect(p.detune);
        } catch {
          // The layer's pitch was unplugged first (the layer stopped).
        }
      }
      p.source.disconnect();
      p.env.disconnect();
      p.panner?.disconnect();
      if (--open === 0) voice.onended?.();
    };
  }
  if (o.length !== undefined) voice.stop(o.time + Math.max(0.01, o.length));
  return voice;
}
