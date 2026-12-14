/**
 * Tones a student makes: a short recipe saved in the Scene, made into sound
 * by the browser when a layer first needs it, like the built-in tones. A
 * Scene with made tones needs no sound files, so it plays in any page.
 *
 *   "sound": { "tone": "soft", "recipe": { "character": "round", "brightness": 0.4, "thickness": 0.3 } }
 *
 * The recipe has a character (the shape of the wave), how bright, how thick
 * (several voices slightly out of tune with each other, spread left and
 * right), how much it moves (a slow pulse in its loudness), its octave, and
 * how it fades in and out. `tone` is the built-in tone closest to it: an older
 * player that does not know recipes plays that one instead.
 *
 * Each recipe is made at three notes (D2, D4, D6), as a loop of 2 seconds
 * that repeats without a seam, like the built-in tones.
 */
import type { LayerSound } from '../contracts.js';
import type { SampleSet, SampleZone } from './samples.js';
import { fit, hz, LOOP, midiOf, N, type Partial as Part, period, random, RATE, rootKeys, ROOTS, type ToneName, toneSampleSet } from './tones.js';

/** The shape of the wave: from a pure, soft note to a buzz, or noise with a pitch. */
export type ToneCharacter = 'soft' | 'round' | 'bright' | 'buzzy' | 'airy';

export const TONE_CHARACTERS: readonly ToneCharacter[] = ['soft', 'round', 'bright', 'buzzy', 'airy'];

export const TONE_CHARACTER_LABELS: Record<ToneCharacter, string> = {
  soft: 'Soft',
  round: 'Round',
  bright: 'Bright',
  buzzy: 'Buzzy',
  airy: 'Airy',
};

export const TONE_CHARACTER_HINTS: Record<ToneCharacter, string> = {
  soft: 'Almost a pure note, like a sine wave.',
  round: 'Hollow and round, like a flute.',
  bright: 'Full and rich, like strings or brass.',
  buzzy: 'Thin and nasal, like a reed or an old video game.',
  airy: 'Noise with a pitch, like wind or breath.',
};

/** A tone a student makes. Every number has a default, so a recipe can be short. */
export interface ToneRecipe {
  /** The shape of the wave. Default 'soft'. */
  character: ToneCharacter;
  /** 0 (dark, muffled) to 1 (bright, sharp). Default 0.5. */
  brightness: number;
  /** 0 (one voice) to 1 (many voices, out of tune with each other and spread left and right). Default 0. */
  thickness: number;
  /** 0 (still) to 1 (a fast, deep pulse in its loudness). Default 0. */
  movement: number;
  /** Octaves up or down from the note it plays: -2 to 2. Default 0. */
  octave: number;
  /** Seconds it takes to come in. Default 0.05. */
  fadeIn: number;
  /** Seconds it takes to go out once let go (or to die away, when it does not hold). Default 0.8. */
  fadeOut: number;
  /** True: it holds while it plays. False: it dies away over fadeOut, like a plucked string (for events). Default true. */
  holds: boolean;
}

/** A layer's sound made from a recipe. `tone` is the closest built-in tone (what older players play). */
export type MadeToneSound = { tone: ToneName; recipe: ToneRecipe };

export const DEFAULT_RECIPE: Readonly<ToneRecipe> = {
  character: 'soft',
  brightness: 0.5,
  thickness: 0,
  movement: 0,
  octave: 0,
  fadeIn: 0.05,
  fadeOut: 0.8,
  holds: true,
};

/** Limits of the numbers in a recipe. */
export const RECIPE_LIMITS = {
  octave: [-2, 2],
  fadeIn: [0, 10],
  fadeOut: [0.01, 20],
} as const;

/** Starting points: recipes to start from, then change. */
export const TONE_STARTS: readonly { name: string; recipe: ToneRecipe }[] = [
  { name: 'Glow', recipe: { ...DEFAULT_RECIPE, character: 'soft', brightness: 0.35, thickness: 0.25, movement: 0.15, fadeIn: 0.4, fadeOut: 1.2 } },
  { name: 'Flute', recipe: { ...DEFAULT_RECIPE, character: 'round', brightness: 0.45, movement: 0.1, fadeIn: 0.12, fadeOut: 0.6 } },
  { name: 'Strings', recipe: { ...DEFAULT_RECIPE, character: 'bright', brightness: 0.45, thickness: 0.7, movement: 0.1, fadeIn: 0.6, fadeOut: 1.5 } },
  { name: 'Reed', recipe: { ...DEFAULT_RECIPE, character: 'buzzy', brightness: 0.5, thickness: 0.15, fadeIn: 0.08, fadeOut: 0.5 } },
  { name: 'Wind', recipe: { ...DEFAULT_RECIPE, character: 'airy', brightness: 0.5, thickness: 0.3, movement: 0.3, fadeIn: 0.8, fadeOut: 1.5 } },
  { name: 'Pluck', recipe: { ...DEFAULT_RECIPE, character: 'bright', brightness: 0.65, thickness: 0.1, fadeIn: 0, fadeOut: 0.7, holds: false } },
  { name: 'Mallet', recipe: { ...DEFAULT_RECIPE, character: 'round', brightness: 0.5, octave: 1, fadeIn: 0, fadeOut: 1.6, holds: false } },
  { name: 'Drop', recipe: { ...DEFAULT_RECIPE, character: 'soft', brightness: 0.2, octave: 1, fadeIn: 0, fadeOut: 0.35, holds: false } },
];

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
/** Rounded to a step, without float dust (0.7, not 0.7000000000000001), so saved recipes stay short. */
const round = (x: number, step: number) => Number((Math.round(x / step) * step).toFixed(3));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** A full recipe from a part of one: missing or wrong values become defaults, numbers are kept in range. */
export function toneRecipe(partial: Partial<ToneRecipe> = {}): ToneRecipe {
  const character = (TONE_CHARACTERS as readonly unknown[]).includes(partial.character) ? partial.character! : DEFAULT_RECIPE.character;
  return {
    character,
    brightness: round(clamp(num(partial.brightness, DEFAULT_RECIPE.brightness), 0, 1), 0.01),
    thickness: round(clamp(num(partial.thickness, DEFAULT_RECIPE.thickness), 0, 1), 0.01),
    movement: round(clamp(num(partial.movement, DEFAULT_RECIPE.movement), 0, 1), 0.01),
    octave: Math.round(clamp(num(partial.octave, DEFAULT_RECIPE.octave), RECIPE_LIMITS.octave[0], RECIPE_LIMITS.octave[1])),
    fadeIn: round(clamp(num(partial.fadeIn, DEFAULT_RECIPE.fadeIn), RECIPE_LIMITS.fadeIn[0], RECIPE_LIMITS.fadeIn[1]), 0.001),
    fadeOut: round(clamp(num(partial.fadeOut, DEFAULT_RECIPE.fadeOut), RECIPE_LIMITS.fadeOut[0], RECIPE_LIMITS.fadeOut[1]), 0.001),
    holds: typeof partial.holds === 'boolean' ? partial.holds : DEFAULT_RECIPE.holds,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const show = (v: unknown) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v));

/** Check a recipe from a file. Missing values get their default. Throws an Error a student can act on. */
export function parseToneRecipe(json: unknown): ToneRecipe {
  if (!isObject(json)) throw new Error(`"recipe" must be an object, like { "character": "round", "brightness": 0.4 } (found ${show(json)}).`);
  const problems: string[] = [];
  if (json.character !== undefined && !(TONE_CHARACTERS as readonly unknown[]).includes(json.character)) {
    problems.push(`"character" must be one of ${TONE_CHARACTERS.join(', ')} (found ${show(json.character)}).`);
  }
  for (const key of ['brightness', 'thickness', 'movement'] as const) {
    const v = json[key];
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 1)) problems.push(`"${key}" must be a number from 0 to 1 (found ${show(v)}).`);
  }
  if (json.octave !== undefined && (typeof json.octave !== 'number' || !Number.isInteger(json.octave) || json.octave < -2 || json.octave > 2)) {
    problems.push(`"octave" must be a whole number from -2 to 2 (found ${show(json.octave)}).`);
  }
  for (const key of ['fadeIn', 'fadeOut'] as const) {
    const [lo, hi] = RECIPE_LIMITS[key];
    const v = json[key];
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi)) problems.push(`"${key}" must be a number of seconds from ${lo} to ${hi} (found ${show(v)}).`);
  }
  if (json.holds !== undefined && typeof json.holds !== 'boolean') problems.push(`"holds" must be true or false (found ${show(json.holds)}).`);
  if (problems.length) throw new Error(`The tone's recipe: ${problems.join(' ')}`);
  return toneRecipe(json as Partial<ToneRecipe>);
}

/** The recipe of a layer's sound, or null for a built-in tone or a sound file. */
export function recipeOf(sound: LayerSound | null | undefined): ToneRecipe | null {
  const r = sound && 'tone' in sound ? (sound as Partial<MadeToneSound>).recipe : undefined;
  return isObject(r) ? (r as unknown as ToneRecipe) : null;
}

/** The built-in tone closest to a recipe: what a player that does not know recipes plays. */
export function closestTone(recipe: ToneRecipe): ToneName {
  if (recipe.character === 'airy') return 'air';
  if (recipe.holds) return recipe.thickness >= 0.4 || recipe.character === 'bright' ? 'pad' : 'soft';
  return recipe.character === 'soft' || recipe.character === 'round' ? 'bell' : 'pluck';
}

/** A layer's sound from a recipe: { tone, recipe }. */
export function madeToneSound(recipe: Partial<ToneRecipe>): MadeToneSound {
  const full = toneRecipe(recipe);
  return { tone: closestTone(full), recipe: full };
}

/** A recipe in a fixed form, so two recipes compare equal whatever their key order. */
export function recipeKey(recipe: ToneRecipe): string {
  const r = toneRecipe(recipe);
  return [r.character, r.brightness, r.thickness, r.movement, r.octave, r.fadeIn, r.fadeOut, r.holds ? 1 : 0].join(',');
}

/** A few words on a recipe, for students: "Round, bright, thick, dies away". */
export function describeRecipe(recipe: ToneRecipe): string {
  const r = toneRecipe(recipe);
  const words: string[] = [TONE_CHARACTER_LABELS[r.character]];
  if (r.brightness <= 0.25) words.push('dark');
  else if (r.brightness >= 0.7) words.push('bright');
  if (r.thickness >= 0.5) words.push('thick');
  else if (r.thickness >= 0.15) words.push('a little thick');
  if (r.movement >= 0.5) words.push('wobbly');
  else if (r.movement >= 0.15) words.push('moving');
  if (r.octave) words.push(`${Math.abs(r.octave)} octave${Math.abs(r.octave) > 1 ? 's' : ''} ${r.octave > 0 ? 'up' : 'down'}`);
  if (!r.holds) words.push('dies away');
  else if (r.fadeIn >= 0.5) words.push('fades in slowly');
  return words.join(', ');
}

// ------------------------------------------------------------- making the sound

/** Partials stay under this, so a note played an octave above its root stays under 22 kHz. */
const TOP_HZ = 11000;
/**
 * Loudness of a made tone (RMS of its loop), between the built-in Soft tone and
 * Warm pad. Peaks may pass 1 (the buffer holds floats; Layers turns every layer
 * down and the master bus limits), so thick tones are not much quieter.
 */
const TARGET_RMS = 0.34;
const PEAK = 1.6;
/** Detune of the voices of a thick tone, in cents at thickness 1, and how far apart they sit (-1 left to 1 right). */
const VOICES = [
  { cents: 0, pan: 0, gain: 1 },
  { cents: -11, pan: -0.5, gain: 0.7 },
  { cents: 11, pan: 0.5, gain: 0.7 },
  { cents: -24, pan: -1, gain: 0.5 },
  { cents: 24, pan: 1, gain: 0.5 },
];

/** How loud harmonic n is before the brightness: the character's own spectrum. */
function harmonic(character: ToneCharacter, n: number): number {
  switch (character) {
    case 'soft':
      return Math.pow(0.42, n - 1) / (n > 6 ? 4 : 1);
    case 'round':
      return n % 2 === 1 ? 1 / (n * n) : 0.02 / (n * n);
    case 'bright':
      return 1 / n;
    case 'buzzy': {
      // A narrow pulse (12 %): strong upper harmonics up to about the 8th.
      const d = 0.12;
      return Math.abs(Math.sin(Math.PI * n * d)) / (n * Math.sin(Math.PI * d));
    }
    default:
      return 1 / Math.sqrt(n);
  }
}

/** Brightness as a gentle low-pass, in harmonics: 0 keeps little above the note, 1 keeps up to the 41st. */
function brightnessGain(brightness: number, n: number): number {
  const cutoff = 1 + 40 * brightness * brightness;
  return 1 / Math.sqrt(1 + Math.pow(n / cutoff, 4));
}

/** Add a slow pulse in loudness: each partial gets two neighbours, `rate` Hz away (amplitude modulation). */
function withMovement(partials: Part[], movement: number, phase = 0): Part[] {
  if (movement <= 0) return partials;
  const depth = 0.7 * movement;
  // On the loop's grid (0.5 Hz steps), so the loop stays seamless: 0.5 Hz when barely moving, 4 Hz at the most.
  const rate = Math.max(1, Math.round((0.5 + 3.5 * movement * movement) * LOOP)) / LOOP;
  const out: Part[] = [];
  for (const p of partials) {
    out.push(p);
    const ph = p.phase ?? 0;
    if (p.f - rate > 0) out.push({ f: p.f - rate, a: (p.a * depth) / 2, phase: ph + Math.PI / 2 + phase });
    out.push({ f: p.f + rate, a: (p.a * depth) / 2, phase: ph - Math.PI / 2 - phase });
  }
  return out;
}

/** The partials of one channel of a recipe at fundamental f. `side`: -1 left, 0 mono, 1 right. */
function partialsOf(r: ToneRecipe, f: number, side: number, seed: number): Part[] {
  const rnd = random(seed);
  const out: Part[] = [];
  if (r.character === 'airy') {
    // Noise in soft bands around the note and its harmonics: thickness widens the bands.
    const width = 0.025 + 0.07 * r.thickness;
    const levels: number[] = [0];
    for (let n = 1; n * f < TOP_HZ; n++) levels.push(harmonic('airy', n) * brightnessGain(r.brightness, n));
    let last = levels.length - 1;
    while (last > 0 && levels[last]! < 0.01) last--;
    if (last < 1) return out;
    const lo = Math.max(1, Math.floor(f * Math.pow(2, -3 * width) * LOOP));
    const hi = Math.min(Math.floor(TOP_HZ * LOOP), Math.ceil(last * f * Math.pow(2, 3 * width) * LOOP));
    // One pass over the loop's grid: each step hears its nearest harmonics' bands.
    for (let k = lo; k <= hi; k++) {
      const fk = k / LOOP;
      const near = Math.round(fk / f);
      let a = 0;
      for (let n = Math.max(1, near - 1); n <= Math.min(last, near + 1); n++) {
        const d = Math.log2(fk / (n * f)) / width;
        if (d * d < 9) a += levels[n]! * Math.exp(-d * d);
      }
      if (a > 0.002) out.push({ f: fk, a: a * (0.55 + 0.45 * rnd()), phase: rnd() * 2 * Math.PI });
    }
    return out;
  }
  const thick = r.thickness;
  const voices = thick < 0.01 ? [VOICES[0]!] : VOICES;
  voices.forEach((v, i) => {
    // Extra voices come in with thickness; in stereo, each side hears the voices on its side louder.
    const presence = i === 0 ? 1 : i < 3 ? Math.min(1, thick * 2) : Math.min(1, thick * 1.5);
    const place = v.pan * Math.min(1, thick * 1.5) * 0.85;
    const sideGain = side === 0 ? 1 : Math.sqrt(0.5 * (1 + side * place)) * Math.SQRT2;
    const gain = v.gain * presence * sideGain;
    if (gain <= 0) return;
    // Out of tune enough to shimmer, not throb, even when barely thick.
    const cents = v.cents * (0.4 + 0.6 * thick);
    for (let n = 1; n * f < TOP_HZ; n++) {
      // The note itself stays one voice (mostly): a thick tone shimmers above it, its loudness stays steady.
      const upper = i === 0 ? 1 : n === 1 ? 0.12 : n === 2 ? 0.45 : n === 3 ? 0.8 : 1;
      const a = harmonic(r.character, n) * brightnessGain(r.brightness, n) * gain * upper;
      if (a < 1e-4) continue;
      let fn = n * f * Math.pow(2, cents / 1200);
      if (i > 0) {
        // On the loop's grid, but never on the centre voice's partial: at least one step away (a slow beat).
        const centre = Math.round(n * f * LOOP);
        let k = Math.round(fn * LOOP);
        const min = i < 3 ? 1 : 2;
        if (Math.abs(k - centre) < min) k = centre + Math.sign(v.cents) * min;
        fn = k / LOOP;
      }
      out.push({ f: fn, a, phase: i === 0 ? 0 : rnd() * 2 * Math.PI });
    }
  });
  return out;
}

/** Scale channels together to the target loudness, with peaks under PEAK. */
function level(channels: Float32Array[]) {
  let sum = 0;
  let peak = 0;
  let count = 0;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i]!;
      sum += v * v;
      peak = Math.max(peak, Math.abs(v));
    }
    count += ch.length;
  }
  const rms = Math.sqrt(sum / Math.max(1, count));
  if (rms <= 0 || peak <= 0) return;
  const gain = Math.min(TARGET_RMS / rms, PEAK / peak);
  for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i]! *= gain;
}

/** What changes the waveform (not the note, nor the fades): the loops made for it can be shared. */
const soundKey = (r: ToneRecipe) => [r.character, r.brightness, r.thickness, r.movement].join(',');

/** The loop of a recipe at one root: mono, or stereo for a thick tone. */
function loopAt(ctx: BaseAudioContext, r: ToneRecipe, root: number): AudioBuffer {
  const f = fit(hz(root));
  const stereo = r.thickness >= 0.01 || (r.character === 'airy' && r.thickness > 0);
  const seed = root * 7919 + TONE_CHARACTERS.indexOf(r.character) * 104729;
  const channels = stereo
    ? [
        period(withMovement(partialsOf(r, f, -1, seed), r.movement, 0)),
        // The right side pulses a quarter turn later: a thick tone that moves also moves around.
        period(withMovement(partialsOf(r, f, 1, r.character === 'airy' ? seed + 1 : seed), r.movement, (Math.PI / 2) * Math.min(1, r.thickness * 2))),
      ]
    : [period(withMovement(partialsOf(r, f, 0, seed), r.movement))];
  level(channels);
  const buffer = ctx.createBuffer(channels.length, N, RATE);
  channels.forEach((ch, i) => buffer.getChannelData(i).set(ch));
  return buffer;
}

/** Recently made loops, per audio context: dragging a slider makes many, so only the last few are kept. */
const CACHE_SIZE = 8;
const made = new WeakMap<BaseAudioContext, Map<string, AudioBuffer[]>>();

function loops(ctx: BaseAudioContext, r: ToneRecipe): AudioBuffer[] {
  let cache = made.get(ctx);
  if (!cache) made.set(ctx, (cache = new Map()));
  const key = soundKey(r);
  let buffers = cache.get(key);
  if (buffers) {
    // Most recently used last.
    cache.delete(key);
    cache.set(key, buffers);
    return buffers;
  }
  buffers = ROOTS.map((root) => loopAt(ctx, r, root));
  cache.set(key, buffers);
  while (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return buffers;
}

/**
 * A recipe as a Sample set: three loops (made once, then reused), its octave,
 * and how it fades in and out. It works with an OfflineAudioContext too.
 */
export function recipeSampleSet(ctx: BaseAudioContext, recipe: Partial<ToneRecipe>, name = 'Made tone'): SampleSet {
  const r = toneRecipe(recipe);
  const shift = 12 * r.octave;
  const zones: SampleZone[] = loops(ctx, r).map((buffer, i) => {
    const [lo, hi] = rootKeys(i);
    const root = midiOf(fit(hz(ROOTS[i]!)));
    const zone: SampleZone = {
      buffer,
      keys: [Math.max(0, lo - shift), Math.min(127, hi - shift)],
      velocities: [1, 127],
      // Played an octave up, a note sounds as the loop made an octave above it.
      root: root - shift,
      loop: [0, LOOP],
      attack: Math.max(0.002, r.fadeIn),
      release: Math.max(0.03, r.fadeOut),
    };
    if (!r.holds) {
      zone.sustain = 0;
      zone.decay = Math.max(0.03, r.fadeOut);
    }
    return zone;
  });
  return { name, source: 'tone', zones };
}

/** The Sample set of a sound that needs no file: a built-in tone, or a tone made from a recipe. Null for sound files. */
export function builtInSampleSet(ctx: BaseAudioContext, sound: LayerSound): SampleSet | null {
  if (!('tone' in sound)) return null;
  const recipe = recipeOf(sound);
  return recipe ? recipeSampleSet(ctx, recipe) : toneSampleSet(ctx, sound.tone);
}
