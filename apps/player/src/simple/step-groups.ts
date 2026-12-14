// Own sound per playlist step: which mappings play in which steps, grouped
// for the Scene list. A mapping names its steps (`steps`, read with
// stepsOf); one that names none plays in every step.
import { stepsOf } from 'blueprint-sound';
import type { Item } from './items.js';

export interface StepGroup {
  /** Stable key: '' for every step, else the step names joined. */
  key: string;
  /** "Every step", "Stress", "Stress and Recovery". */
  label: string;
  /** The steps, in the playlist's order; null for every step. */
  steps: string[] | null;
  items: Item[];
  /** These mappings play in the step playing now. */
  now: boolean;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** "Stress", "Stress and Recovery", "Rest, Stress and Recovery"; "Every step" for null. */
export function stepsLabel(steps: readonly string[] | null): string {
  if (!steps || !steps.length) return 'Every step';
  if (steps.length === 1) return steps[0]!;
  return `${steps.slice(0, -1).join(', ')} and ${steps.at(-1)}`;
}

/** A mapping's steps in the playlist's order (names it does not know go last, as written). */
export function orderedSteps(steps: readonly string[], order: readonly string[]): string[] {
  const at = (s: string) => {
    const i = order.findIndex((o) => same(o, s));
    return i < 0 ? order.length : i;
  };
  return [...steps].sort((a, b) => at(a) - at(b));
}

/** True when these chosen steps include this step (by name, without case). */
export function namesStep(steps: readonly string[], step: string): boolean {
  return steps.some((s) => same(s, step));
}

/** Show the Scene list by step: while a playlist plays, or once a mapping names steps. */
export function groupsShown(items: readonly Item[], playlistPlays: boolean): boolean {
  return playlistPlays || items.some((i) => stepsOf(i.mapping) !== null);
}

/**
 * The Scene's mappings by the steps they play in: every step first, then in
 * the playlist's order. `order`: the playlist's step names; `playing`: the
 * step playing now (null without a playlist).
 */
export function groupByStep(items: readonly Item[], order: readonly string[], playing: string | null): StepGroup[] {
  const groups = new Map<string, StepGroup>();
  for (const item of items) {
    const raw = stepsOf(item.mapping);
    const steps = raw ? orderedSteps(raw, order) : null;
    const key = steps ? steps.map((s) => s.toLowerCase()).join('|') : '';
    let g = groups.get(key);
    if (!g) {
      const now = playing === null || !steps || namesStep(steps, playing);
      groups.set(key, (g = { key, label: stepsLabel(steps), steps, items: [], now }));
    }
    g.items.push(item);
  }
  const first = (g: StepGroup) => {
    if (!g.steps) return -1;
    const i = order.findIndex((o) => same(o, g.steps![0]!));
    return i < 0 ? order.length : i;
  };
  return [...groups.values()].sort((a, b) => first(a) - first(b) || (a.steps?.length ?? 0) - (b.steps?.length ?? 0));
}

/** How many mappings play only in this step (not in every step): the steps bar's count. */
export function ownSoundsIn(items: readonly Item[], step: string): number {
  return items.filter((i) => {
    const steps = i.on ? stepsOf(i.mapping) : null;
    return steps !== null && namesStep(steps, step);
  }).length;
}
