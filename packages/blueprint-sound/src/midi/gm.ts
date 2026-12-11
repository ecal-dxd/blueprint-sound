// The General MIDI profile (docs/gm-profile.md): sounds and harmony for keyboards
// with built-in sounds. Every number a keyboard hears is decided here.

/** The states that get their own sound: 0 Baseline, 1 Meditation, 2 Stress, 3 Drowsiness. */
export type GmStateId = 0 | 1 | 2 | 3;

export interface GmState {
  label: string;
  /** General MIDI program number minus 1 (what a program change sends). */
  program: number;
  /** Scale steps in semitones above the key note. */
  scale: readonly number[];
  /** Scale degrees (0 = key note) of the chords, one per exhale, looping. */
  progression: readonly number[];
}

const IONIAN = [0, 2, 4, 5, 7, 9, 11];
const LYDIAN = [0, 2, 4, 6, 7, 9, 11];
const PHRYGIAN = [0, 1, 3, 5, 7, 8, 10];
const AEOLIAN = [0, 2, 3, 5, 7, 8, 10];

export const GM_STATES: Record<GmStateId, GmState> = {
  // Pad 1 "new age": D major, I IV vi V.
  0: { label: 'Baseline', program: 88, scale: IONIAN, progression: [0, 3, 5, 4] },
  // Pad 4 "choir": D Lydian, floating between I and II.
  1: { label: 'Meditation', program: 91, scale: LYDIAN, progression: [0, 1, 0, 4] },
  // FX 1 "rain": D Phrygian, i and the tense ♭II.
  2: { label: 'Stress', program: 96, scale: PHRYGIAN, progression: [0, 1, 0, 6] },
  // Tubular Bells: D minor, low and slow.
  3: { label: 'Drowsiness', program: 14, scale: AEOLIAN, progression: [0, 5, 3, 6] },
};

/** D3, the key note. The pad's bass sits between A2 and G♯3, below the upper voices. */
export const KEY_NOTE = 50;
/** Where the three upper voices of the first chord sit (around G4). */
const UPPER_CENTRE = 67;

export const GM_DRUM_CHANNEL = 10;
export const GM_KICK = 36;
export const GM_CRASH = 49;
export const GM_PAD_VELOCITY = 80;
/** How far the detuned copy drifts when coherence is 0, in cents (GM pitch-bend range is ±200 cents). */
export const GM_DETUNE_CENTS = 25;

/** 0–1 ranges of each GM controller, so nothing goes fully silent or harsh. */
export const GM_RANGES = {
  expression: [40, 127], // CC 11 from breath
  reverb: [16, 112], // CC 91 from calm
  brightness: [24, 120], // CC 74 from beta
  modulation: [0, 80], // CC 1 from beta
  heartbeat: [50, 127], // kick velocity from strength
  crash: [70, 127], // crash velocity from the EDA level
} as const satisfies Record<string, readonly [number, number]>;

export const scaleTo = (x: number, [lo, hi]: readonly [number, number]): number =>
  lo + (Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0)) * (hi - lo));

/** Pitch of a scale degree (it may be 7 or more: the next octave). */
const pitchOf = (scale: readonly number[], degree: number, base: number) =>
  base + 12 * Math.floor(degree / 7) + scale[((degree % 7) + 7) % 7]!;

/**
 * The pad chord for one step of a state's progression: a bass note and a
 * diatonic triad above it, voiced as close as possible to the previous chord
 * so the harmony moves smoothly with each breath.
 */
export function gmChord(stateId: GmStateId, step: number, previous: readonly number[] = []): number[] {
  const { scale, progression } = GM_STATES[stateId];
  const degree = progression[((step % progression.length) + progression.length) % progression.length]!;
  let bass = pitchOf(scale, degree, KEY_NOTE);
  if (bass > KEY_NOTE + 6) bass -= 12;
  const classes = [degree, degree + 2, degree + 4].map((d) => pitchOf(scale, d, KEY_NOTE) % 12);

  const prevUpper = previous.slice(1);
  let best: number[] = [];
  let bestCost = Infinity;
  for (let rotation = 0; rotation < 3; rotation++) {
    const order = [...classes.slice(rotation), ...classes.slice(0, rotation)];
    for (let start = 58; start <= 72; start++) {
      if (start % 12 !== order[0]) continue;
      const voicing = [start];
      for (const pc of order.slice(1)) {
        let next = voicing[voicing.length - 1]! + 1;
        while (next % 12 !== pc) next++;
        voicing.push(next);
      }
      // Move as little as possible from the previous chord, with a gentle pull back to the centre.
      const drift = Math.abs(voicing.reduce((a, b) => a + b, 0) / 3 - UPPER_CENTRE);
      const moved = prevUpper.length === 3 ? voicing.reduce((sum, note, i) => sum + Math.abs(note - prevUpper[i]!), 0) : 0;
      const cost = moved + 0.5 * drift;
      if (cost < bestCost) {
        bestCost = cost;
        best = voicing;
      }
    }
  }
  return [bass, ...best];
}

/** The pad's channel and its detuned copy's channel; neither is the drum channel 10. */
export function gmPadChannels(channel: number): [number, number] {
  const pad = channel === GM_DRUM_CHANNEL ? 1 : channel;
  let copy = (pad % 16) + 1;
  if (copy === GM_DRUM_CHANNEL) copy += 1;
  return [pad, copy];
}
