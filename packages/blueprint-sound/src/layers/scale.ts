/**
 * Notes and scales for layers that play notes. MIDI numbers: 60 is middle C
 * (C4), 62 is D4. Note names follow the same octave numbers ("D4", "F#3", "Bb2").
 */

import type { ScaleName } from '../contracts.js';

export type { ScaleName };

export const SCALES = {
  pentatonic: [0, 2, 4, 7, 9],
  'minor-pentatonic': [0, 3, 5, 7, 10],
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  fifths: [0, 7],
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
} as const satisfies Record<ScaleName, readonly number[]>;
export const SCALE_NAMES = Object.keys(SCALES) as ScaleName[];

export const SCALE_LABELS: Record<ScaleName, string> = {
  pentatonic: 'Pentatonic (major)',
  'minor-pentatonic': 'Pentatonic (minor)',
  major: 'Major',
  minor: 'Minor',
  fifths: 'Root and fifth',
  chromatic: 'All notes',
};

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const STEPS: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

/** The key names a menu offers. */
export const KEYS = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** "D4" for 62. */
export function noteName(midi: number): string {
  const n = Math.round(midi);
  return `${NAMES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
}

/**
 * The MIDI number of a note name: "D4" → 62, "f#3" → 54, "Bb2" → 46. Without
 * an octave ("D") it is the pitch class 0–11. Returns null when it is not a note.
 */
export function parseNote(text: string): number | null {
  const m = /^\s*([a-gA-G])([#\u266fsb\u266d]?)(-?\d+)?\s*$/.exec(text);
  if (!m) return null;
  let pc = STEPS[m[1]!.toLowerCase()]!;
  if (m[2] === '#' || m[2] === '\u266f' || m[2] === 's') pc += 1; // ♯
  if (m[2] === 'b' || m[2] === '\u266d') pc -= 1; // ♭
  if (m[3] === undefined) return ((pc % 12) + 12) % 12;
  const midi = (Number(m[3]) + 1) * 12 + pc;
  return midi >= 0 && midi <= 127 ? midi : null;
}

/** The pitch class (0–11) of a key name such as "D" or "Bb". Unknown names give D. */
export function keyClass(key: string | undefined): number {
  const pc = key ? parseNote(key.replace(/\d+$/, '')) : null;
  return pc ?? 2;
}

/** Every MIDI note of a scale in a key, 0–127, low to high. */
export function scaleNotes(key: string | undefined, scale: ScaleName = 'pentatonic'): number[] {
  const root = keyClass(key);
  const steps = SCALES[scale] ?? SCALES.pentatonic;
  const out: number[] = [];
  for (let n = 0; n < 128; n++) if ((steps as readonly number[]).includes((((n - root) % 12) + 12) % 12)) out.push(n);
  return out;
}

/** The note of the scale nearest to `midi` (the lower one on a tie). */
export function snapToScale(midi: number, notes: readonly number[]): number {
  let best = notes[0] ?? midi;
  for (const n of notes) if (Math.abs(n - midi) < Math.abs(best - midi)) best = n;
  return best;
}

/** Move `steps` notes along the scale from `midi` (snapped first). */
export function stepInScale(midi: number, steps: number, notes: readonly number[]): number {
  if (!notes.length) return midi;
  const at = notes.indexOf(snapToScale(midi, notes));
  const i = Math.min(notes.length - 1, Math.max(0, at + steps));
  return notes[i]!;
}

/**
 * A root note guessed from a file name: "kalimba_C4.wav" → 60, "Piano A3 soft.wav"
 * → 57, "vox-f#2.wav" → 42. Null when the name holds no note.
 */
export function noteFromFileName(name: string): number | null {
  const base = name.replace(/^.*\//, '').replace(/\.[a-z0-9]+$/i, '');
  const m = /(?:^|[^a-z0-9])([a-gA-G](?:#|b|s)?-?\d)(?=$|[^a-z0-9])/.exec(base);
  if (!m) return null;
  return parseNote(m[1]!);
}
