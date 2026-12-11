/**
 * Sample sets: recorded (or synthesised) sounds and the notes each one covers.
 * Every sound a layer plays is a Sample set: a SoundFont preset, an SFZ
 * instrument, one sound file, or a built-in tone.
 */
import { noteFromFileName } from './scale.js';

/** One sound of a Sample set, and the notes and velocities it plays. */
export interface SampleZone {
  buffer: AudioBuffer;
  /** Lowest and highest MIDI note it plays (inclusive). */
  keys: [number, number];
  /** Lowest and highest MIDI velocity it plays, 1–127 (inclusive). */
  velocities: [number, number];
  /** The MIDI note it sounds as recorded. */
  root: number;
  /** Extra tuning in cents. Default 0. */
  tune?: number;
  /** Cents per key: 100 is normal, 0 plays every key at the same pitch (drums). Default 100. */
  keytrack?: number;
  /** Loop start and end in seconds, for sounds that sustain. Without it, the sound plays once. */
  loop?: [number, number];
  /** Trim in dB. Default 0. */
  gainDb?: number;
  /** −1 (left) to 1 (right). Default 0. */
  pan?: number;
  /** Envelope, in seconds; sustain is a level 0–1. */
  attack?: number;
  hold?: number;
  decay?: number;
  sustain?: number;
  release?: number;
  /** Random choice between zones that share keys (SFZ lorand/hirand), 0–1. */
  random?: [number, number];
}

export type SampleSource = 'sf2' | 'sfz' | 'file' | 'tone';

/** What a layer plays: a set of zones. */
export interface SampleSet {
  /** Shown to students, e.g. "Grand Piano (piano.sf2)". */
  name: string;
  source: SampleSource;
  zones: SampleZone[];
}

/** The note a plain sound file plays as recorded, when its name holds none. */
export const FILE_ROOT = 62;

/** Audio files the browser may decode, by extension. */
export const AUDIO_EXTENSIONS = ['wav', 'wave', 'mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'flac', 'aif', 'aiff', 'webm'];

export function extensionOf(path: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(path);
  return m ? m[1]!.toLowerCase() : '';
}

export function isAudioFile(path: string): boolean {
  return AUDIO_EXTENSIONS.includes(extensionOf(path));
}

/** "rain-loop.wav" → "rain-loop", "Pads/Warm Pad.wav" → "Warm Pad". */
export function baseName(path: string): string {
  return path.replace(/^.*\//, '').replace(/\.[a-z0-9]+$/i, '');
}

/**
 * Decode a sound file. Explains in plain words when the browser cannot
 * (AIFF and OGG do not play everywhere: WAV and MP3 do).
 */
export async function decodeSound(ctx: BaseAudioContext, data: Blob | ArrayBuffer, name: string): Promise<AudioBuffer> {
  const bytes = data instanceof Blob ? await data.arrayBuffer() : data.slice(0);
  try {
    return await ctx.decodeAudioData(bytes);
  } catch (error) {
    const ext = extensionOf(name);
    const hint = ['aif', 'aiff', 'ogg', 'oga', 'opus', 'webm'].includes(ext)
      ? ` Not every browser plays .${ext} files: save it as WAV or MP3.`
      : ' Save it as WAV (16-bit) or MP3.';
    throw new Error(`The browser could not decode "${name}".${hint} (${(error as Error | undefined)?.message ?? 'decode error'})`);
  }
}

/** A Sample set from one sound: it covers every note, recorded at its root. */
export function singleSoundSet(buffer: AudioBuffer, name: string, root = noteFromFileName(name) ?? FILE_ROOT): SampleSet {
  return {
    name: baseName(name),
    source: 'file',
    zones: [{ buffer, keys: [0, 127], velocities: [1, 127], root, attack: 0.003, release: 0.08 }],
  };
}

/**
 * A Sample set from several sounds whose names say their note
 * ("kalimba C4.wav", "kalimba G4.wav"): each covers the notes nearest to it.
 */
export function multiSoundSet(sounds: { buffer: AudioBuffer; name: string }[], name: string): SampleSet {
  const rooted = sounds
    .map((s) => ({ ...s, root: noteFromFileName(s.name) ?? FILE_ROOT }))
    .sort((a, b) => a.root - b.root);
  const zones: SampleZone[] = rooted.map((s, i) => {
    const prev = rooted[i - 1];
    const next = rooted[i + 1];
    const lo = prev ? Math.floor((prev.root + s.root) / 2) + 1 : 0;
    const hi = next ? Math.floor((s.root + next.root) / 2) : 127;
    return { buffer: s.buffer, keys: [lo, Math.max(lo, hi)], velocities: [1, 127], root: s.root, attack: 0.003, release: 0.08 };
  });
  return { name, source: 'file', zones };
}

/**
 * The zones that play a note at a velocity (1–127). When no zone covers the
 * note, the nearest zone plays it, transposed: a layer never stays silent
 * because a SoundFont stops at two octaves.
 */
export function zonesFor(set: SampleSet, note: number, velocity = 100, random = Math.random()): SampleZone[] {
  const vel = Math.min(127, Math.max(1, Math.round(velocity)));
  const inVel = set.zones.filter((z) => vel >= z.velocities[0] && vel <= z.velocities[1]);
  const pool = inVel.length ? inVel : set.zones;
  let hits = pool.filter((z) => note >= z.keys[0] && note <= z.keys[1]);
  if (!hits.length && pool.length) {
    const distance = (z: SampleZone) => (note < z.keys[0] ? z.keys[0] - note : note - z.keys[1]);
    const best = Math.min(...pool.map(distance));
    const nearest = pool.filter((z) => distance(z) === best);
    // Several zones at that distance (a stereo pair, velocity layers): keep those of the nearest key range.
    const edge = note < nearest[0]!.keys[0] ? nearest[0]!.keys[0] : nearest[0]!.keys[1];
    hits = nearest.filter((z) => z.keys[0] === edge || z.keys[1] === edge);
  }
  const randomised = hits.filter((z) => z.random);
  if (randomised.length) {
    const picked = randomised.filter((z) => random >= z.random![0] && random < z.random![1]);
    return [...hits.filter((z) => !z.random), ...(picked.length ? picked : [randomised[0]!])];
  }
  return hits;
}

/** The pitch, as a playback rate, at which a zone plays a note. */
export function playbackRate(zone: SampleZone, note: number): number {
  const cents = (note - zone.root) * (zone.keytrack ?? 100) + (zone.tune ?? 0);
  return Math.pow(2, cents / 1200);
}

/** How long a set plays a note before its sound runs out, for sounds without a loop (seconds). */
export function longestZone(set: SampleSet): number {
  return set.zones.reduce((m, z) => Math.max(m, z.buffer.duration), 0);
}
