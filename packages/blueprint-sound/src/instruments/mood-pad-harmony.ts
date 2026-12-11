/**
 * Mood Pad harmony: which notes sound for a given mood, chord step and density.
 * Pure functions, no audio, so tests can check the music directly.
 *
 * Mood runs through five modes of D, from dark and tense to bright and open
 * (the classic order of modal brightness): Phrygian, Aeolian (natural minor),
 * Dorian, Ionian (major), Lydian. Each mode has a four-chord progression; the
 * `chord` trigger moves one step. Dark modes use close voicings with a second
 * in the middle (tense clusters); bright modes spread over three octaves (open).
 */

export interface PadMode {
  name: string;
  /** Semitones above the key note. */
  scale: readonly number[];
  /** Scale degrees (0-based) of the chord roots, one per step. */
  progression: readonly number[];
  voicing: 'close' | 'mid' | 'open';
}

/** D, as in the starter drone pack, so the two can play together. */
export const PAD_KEY = 2;

export const PAD_MODES: readonly PadMode[] = [
  // i – bII – bvii – bII: Dm7, Ebmaj7, Cm7, Ebmaj7
  { name: 'Phrygian', scale: [0, 1, 3, 5, 7, 8, 10], progression: [0, 1, 6, 1], voicing: 'close' },
  // i – bVI – iv – v: Dm7, Bbmaj7, Gm7, Am7
  { name: 'Aeolian', scale: [0, 2, 3, 5, 7, 8, 10], progression: [0, 5, 3, 4], voicing: 'close' },
  // i – IV – bVII – IV: Dm7, G7, Cmaj7, G7
  { name: 'Dorian', scale: [0, 2, 3, 5, 7, 9, 10], progression: [0, 3, 6, 3], voicing: 'mid' },
  // I – vi – IV – V: Dmaj7, Bm7, Gmaj7, A7
  { name: 'Ionian', scale: [0, 2, 4, 5, 7, 9, 11], progression: [0, 5, 3, 4], voicing: 'open' },
  // I – II – V – II: Dmaj7, E7, Amaj7, E7
  { name: 'Lydian', scale: [0, 2, 4, 6, 7, 9, 11], progression: [0, 1, 4, 1], voicing: 'open' },
];

/** Mode index for a mood (0–1), with hysteresis around the boundaries so a wobbling signal does not flip modes. */
export function modeForMood(mood: number, current: number, hysteresis = 0.04): number {
  const step = 1 / (PAD_MODES.length - 1);
  const m = Math.min(1, Math.max(0, mood));
  const nearest = Math.round(m / step);
  if (nearest === current) return current;
  const up = nearest > current;
  const boundary = (current + (up ? 0.5 : -0.5)) * step;
  const past = up ? m - boundary : boundary - m;
  return past >= hysteresis ? nearest : current;
}

/** Number of chord tones (3–6) for a density (0–1), with hysteresis. */
export function toneCount(density: number, current: number, hysteresis = 0.03): number {
  const d = Math.min(1, Math.max(0, density));
  const raw = 3 + Math.min(3, Math.floor(d * 4));
  if (raw === current) return current;
  const up = raw > current;
  // The band edge next to the current band, on the side we are moving to.
  const edge = up ? (current - 2) / 4 : (current - 3) / 4;
  const past = up ? d - edge : edge - d;
  return past >= hysteresis ? raw : current;
}

/** Semitones from the chord root to the k-th scale step above it. */
function interval(scale: readonly number[], degree: number, k: number): number {
  const i = degree + k;
  return scale[i % 7]! + 12 * Math.floor(i / 7) - scale[degree]!;
}

/** The lowest MIDI note with this pitch class at or above `floor`. */
function noteAtOrAbove(pitchClass: number, floor: number): number {
  return floor + ((((pitchClass - floor) % 12) + 12) % 12);
}

export interface Chord {
  mode: PadMode;
  /** Scale degree of the chord root. */
  degree: number;
  /** MIDI notes, in tone priority order (root, third, fifth, seventh, ninth, extra). */
  notes: number[];
}

/**
 * The chord at a step of a mode's progression, with `count` tones (3–6):
 * root, third and fifth always, then the seventh, the ninth and an extra
 * octave of the root.
 */
export function padChord(modeIndex: number, step: number, count: number): Chord {
  const mode = PAD_MODES[Math.min(PAD_MODES.length - 1, Math.max(0, modeIndex))]!;
  const p = mode.progression;
  const degree = p[((step % p.length) + p.length) % p.length]!;
  const rootPc = (PAD_KEY + mode.scale[degree]!) % 12;
  const i = (k: number) => interval(mode.scale, degree, k);
  let tones: number[];
  if (mode.voicing === 'close') {
    // Within an octave around D3–D4; the "ninth" sits as a second in the middle: a tense cluster.
    const r = noteAtOrAbove(rootPc, 50);
    tones = [r, r + i(2), r + i(4), r + i(6), r + i(1), r - 12];
  } else if (mode.voicing === 'mid') {
    const b = noteAtOrAbove(rootPc, 43);
    tones = [b, b + 12 + i(2), b + i(4), b + i(6), b + i(8), b - 12];
  } else {
    // Open: root low, fifth, then the third as a tenth and the colours above.
    const b = noteAtOrAbove(rootPc, 38);
    tones = [b, b + 12 + i(2), b + i(4), b + 12 + i(6), b + 12 + i(8), b + 12];
  }
  const n = Math.min(6, Math.max(3, Math.round(count)));
  const notes: number[] = [];
  for (const t of tones) {
    if (notes.length >= n) break;
    if (!notes.includes(t)) notes.push(t);
  }
  return { mode, degree, notes };
}

/** Frequency of a MIDI note. */
export const midiToHz = (note: number, tuning = 440) => tuning * Math.pow(2, (note - 69) / 12);
