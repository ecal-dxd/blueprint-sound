// Layers mode: the tones a student makes with "Create a tone". Each is a
// short recipe saved in the Scene ({ tone, recipe } as a layer's sound), so
// it needs no file. The tones made in this visit, and those the Scene already
// uses, come back as choices in New mapping ("Your tones").
import {
  describeRecipe,
  madeToneSound,
  recipeKey,
  recipeOf,
  type Layer,
  type MadeToneSound,
  type SoundChoice,
  type ToneRecipe,
} from './layers-kit.js';

export const MADE_TONES_GROUP = 'Your tones';
/** At most this many tones made in one visit are offered again. */
const KEEP = 12;

export interface MadeTone {
  name: string;
  recipe: ToneRecipe;
}

let made: MadeTone[] = [];

/** Remember a tone the student made (most recent first; the same recipe once). */
export function rememberTone(name: string, recipe: ToneRecipe): void {
  const key = recipeKey(recipe);
  made = [{ name, recipe }, ...made.filter((t) => recipeKey(t.recipe) !== key)].slice(0, KEEP);
}

/** Forget the tones made in this visit (tests). */
export function forgetTones(): void {
  made = [];
}

/** A made tone as a sound choice, like the built-in tones. */
export function madeToneChoice(name: string, recipe: ToneRecipe): SoundChoice {
  const sound: MadeToneSound = madeToneSound(recipe);
  return { sound, name, kind: 'tone', group: MADE_TONES_GROUP, suits: sound.recipe.holds ? 'hold' : 'once' };
}

/** The tones a student can choose again: those made in this visit, then those the Scene uses. */
export function madeToneChoices(layers: readonly Layer[]): SoundChoice[] {
  const seen = new Set<string>();
  const out: SoundChoice[] = [];
  const add = (name: string, recipe: ToneRecipe) => {
    const key = recipeKey(recipe);
    if (seen.has(key)) return;
    seen.add(key);
    out.push(madeToneChoice(name, recipe));
  };
  for (const t of made) add(t.name, t.recipe);
  for (const l of layers) {
    const recipe = recipeOf(l.sound);
    if (recipe) add(l.name, recipe);
  }
  return out;
}

/** "Round, bright, thick": a few words on a made tone. */
export function madeToneHint(sound: Layer['sound']): string | null {
  const recipe = recipeOf(sound);
  return recipe ? describeRecipe(recipe) : null;
}
