/**
 * Drone Pack (ticket T04): plays a pack (CONTEXT.md: Pack).
 *
 * Every layer loops without a seam between its loopStart and loopEnd. Each
 * layer id is an input (0–1, equal-power gain), and each one-shot event of the
 * pack is a trigger of the same name (eda.burst → trigger 'eda.burst').
 * Inputs are known only once the pack has loaded, so create() loads it first.
 *
 * Graph: per layer, looping source → trim (gainDb) → level → signal-lost gain → mix;
 * one-shots → one-shot bus → mix; mix → output.
 */
import type { EventName, Instrument, InstrumentDefinition, InstrumentOptions, LoadedPackRef, Mapping } from '../contracts.js';
import { loadDefaultPack } from '../packs/default-pack.js';
import { loadPackSound, packFileUrl } from '../packs/load.js';

/** Output trim, set so the starter pack sits near −20 dBFS RMS at default inputs. */
export const OUTPUT_GAIN = 0.55;
/** One-shots sit a little under the layers. */
const ONESHOT_GAIN = 0.4;
/** At most this many one-shots at once (phones). */
const MAX_ONESHOTS = 6;
const LEVEL_TAU = 0.15;
const LOST_TAU = 0.5;
const RETURN_TAU = 0.4;
/** Inputs a scene does not drive play at this level. */
const DEFAULT_LEVEL = 0.5;

const clamp01 = (x: number) => (Number.isFinite(x) ? Math.min(1, Math.max(0, x)) : 0);
/** Equal-power fade: half way (0.5) is −3 dB, so crossfading two layers keeps the loudness. */
export const equalPower = (x: number) => Math.sin((clamp01(x) * Math.PI) / 2);

// Decoded sounds, per audio context and URL, so switching instruments back and forth does not download again.
const decoded = new WeakMap<BaseAudioContext, Map<string, Promise<AudioBuffer>>>();
function sound(ctx: BaseAudioContext, pack: LoadedPackRef, file: string): Promise<AudioBuffer> {
  let cache = decoded.get(ctx);
  if (!cache) decoded.set(ctx, (cache = new Map()));
  const url = packFileUrl(pack, file);
  let p = cache.get(url);
  if (!p) {
    p = loadPackSound(ctx, pack, file);
    cache.set(url, p);
    p.catch(() => cache!.delete(url));
  }
  return p;
}

interface Layer {
  id: string;
  source: AudioBufferSourceNode;
  trim: GainNode;
  level: GainNode;
  lost: GainNode;
}

export async function createDronePack(ctx: BaseAudioContext, options: InstrumentOptions = {}): Promise<Instrument> {
  const pack = options.pack ?? (await loadDefaultPack());
  const { manifest } = pack;

  const layerBuffers = await Promise.all(manifest.layers.map((l) => sound(ctx, pack, l.file)));
  const oneshots = new Map<string, AudioBuffer[]>();
  for (const [event, files] of Object.entries(manifest.oneshots ?? {})) {
    const results = await Promise.allSettled((files ?? []).map((f) => sound(ctx, pack, f)));
    const ok = results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : []));
    for (const r of results) if (r.status === 'rejected') console.warn(`blueprint-sound: ${(r.reason as Error).message}`);
    if (ok.length > 0) oneshots.set(event, ok);
  }

  // --- Graph -----------------------------------------------------------------
  const output = ctx.createGain();
  output.gain.value = OUTPUT_GAIN;
  const oneshotBus = ctx.createGain();
  oneshotBus.gain.value = ONESHOT_GAIN;
  oneshotBus.connect(output);

  const t0 = ctx.currentTime;
  const layers = new Map<string, Layer>();
  manifest.layers.forEach((spec, i) => {
    const buffer = layerBuffers[i]!;
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    const loopStart = Math.min(spec.loopStart ?? 0, buffer.duration);
    const loopEnd = Math.min(spec.loopEnd ?? buffer.duration, buffer.duration);
    if (loopEnd > loopStart) {
      source.loopStart = loopStart;
      source.loopEnd = loopEnd;
    }
    const trim = ctx.createGain();
    trim.gain.value = Math.pow(10, (spec.gainDb ?? 0) / 20);
    const level = ctx.createGain();
    level.gain.value = 0;
    level.gain.setTargetAtTime(equalPower(DEFAULT_LEVEL), t0, LEVEL_TAU);
    const lost = ctx.createGain();
    source.connect(trim).connect(level).connect(lost).connect(output);
    source.start(t0);
    layers.set(spec.id, { id: spec.id, source, trim, level, lost });
  });

  const lostInputs = new Set<string>();
  const playing = new Set<AudioBufferSourceNode>();
  const nextShot = new Map<string, number>();
  let disposed = false;
  const at = (time?: number) => Math.max(ctx.currentTime, time ?? ctx.currentTime);

  const instrument: Instrument = {
    id: 'drone-pack',
    label: `Drone Pack: ${manifest.name}`,
    inputs: manifest.layers.map((l) => ({
      name: l.id,
      label: l.label,
      default: DEFAULT_LEVEL,
      description: `Level of the ${l.label} layer.`,
    })),
    triggers: [...oneshots.keys()].map((event) => ({
      name: event,
      label: event,
      description: `Plays one of the pack's ${event} sounds.`,
    })),
    output,

    set(input, value, time) {
      const layer = layers.get(input);
      if (disposed || !layer) return;
      layer.level.gain.setTargetAtTime(equalPower(value), at(time), LEVEL_TAU);
    },

    trigger(name, time, strength = 1) {
      const buffers = oneshots.get(name);
      if (disposed || !buffers || playing.size >= MAX_ONESHOTS) return;
      // Take the pack's sounds in turn, so two bursts in a row differ.
      const i = nextShot.get(name) ?? 0;
      nextShot.set(name, (i + 1) % buffers.length);
      const source = ctx.createBufferSource();
      source.buffer = buffers[i]!;
      const gain = ctx.createGain();
      gain.gain.value = 0.25 + 0.75 * clamp01(strength);
      source.connect(gain).connect(oneshotBus);
      playing.add(source);
      source.onended = () => {
        playing.delete(source);
        gain.disconnect();
      };
      source.start(at(time));
    },

    setLost(input, isLost, time) {
      const layer = layers.get(input);
      if (disposed || !layer || lostInputs.has(input) === isLost) return;
      if (isLost) lostInputs.add(input);
      else lostInputs.delete(input);
      layer.lost.gain.setTargetAtTime(isLost ? 0 : 1, at(time), isLost ? LOST_TAU : RETURN_TAU);
    },

    dispose() {
      if (disposed) return;
      disposed = true;
      const t = ctx.currentTime;
      for (const s of [...playing, ...[...layers.values()].map((l) => l.source)]) {
        try {
          s.stop(t);
        } catch {
          /* already stopped */
        }
      }
      for (const l of layers.values()) for (const n of [l.source, l.trim, l.level, l.lost]) n.disconnect();
      oneshotBus.disconnect();
      output.disconnect();
      playing.clear();
    },
  };
  return instrument;
}

/** The starter pack's default mappings (ticket T09 writes the same in packs/drone-starter/pack.json). */
const STARTER_MAPPINGS: Mapping[] = [
  { from: 'theta', to: 'sub', inRange: [0, 0.9], smoothing: 1 },
  { from: 'calm', to: 'body', inRange: [0.2, 1], smoothing: 1 },
  { from: 'coherence', to: 'air', inRange: [0.5, 1], curve: 'exp', smoothing: 1 },
  { from: 'beta', to: 'tension', inRange: [0.3, 1], smoothing: 1 },
];
const STARTER_EVENTS: EventName[] = ['eda.burst'];

export const dronePack: InstrumentDefinition = {
  id: 'drone-pack',
  label: 'Drone Pack',
  description:
    'Loops of sound in one key that fade in and out with your signals, plus one-shot sounds on events. Load your own pack later.',
  create: (ctx, options) => createDronePack(ctx, options),
  /** For the starter pack. For another pack, use packScene(pack). */
  defaultScene: {
    format: 'blueprint-sound/scene',
    version: 1,
    name: 'Drone Pack',
    instrument: 'drone-pack',
    mappings: STARTER_MAPPINGS,
    events: STARTER_EVENTS.map((e) => ({ from: e, to: e })),
    pack: 'drone-starter',
  },
};
