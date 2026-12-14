// Crossings in the Simple view: an event mapping whose `from` is a signal
// fires its sound each time that signal crosses a level (CONTEXT.md:
// Crossing). The package does the work (bio.onCross, the runner); this is
// what the page needs around it: words, a starting level, and the moments a
// recorded trace crossed, to draw them.
import type { CrossDirection, EventMapping, ReadableName } from 'blueprint-sound';
import { CROSS_MARGIN, CrossDetector, crossOf } from 'blueprint-sound';
import type { Item } from './items.js';

export type CrossFields = Pick<EventMapping, 'level' | 'direction' | 'margin'>;

/** The three directions, in the order the page shows them. */
export const DIRECTIONS: readonly CrossDirection[] = ['up', 'down', 'both'];

export const DIRECTION_LABELS: Record<CrossDirection, string> = { up: 'Up', down: 'Down', both: 'Both' };

/** A crossing, as an item of the Scene. */
export function isCrossing(item: Pick<Item, 'kind' | 'mapping'>): boolean {
  return item.kind === 'event' && crossOf(item.mapping as EventMapping) !== null;
}

/** A level as students read it: "70%". */
export function percent(level: number): string {
  return `${Math.round(Math.min(1, Math.max(0, level)) * 100)}%`;
}

/** "over 70%", "under 70%", "crosses 70%": after the signal's name in a mapping's name. */
export function crossWords(mapping: CrossFields): string {
  const level = percent(mapping.level ?? 0.5);
  const direction = mapping.direction ?? 'up';
  return direction === 'up' ? `over ${level}` : direction === 'down' ? `under ${level}` : `crosses ${level}`;
}

/** What a direction means, for the hint under it. */
export function directionHint(direction: CrossDirection, signal: string, level: number): string {
  const at = percent(level);
  if (direction === 'up') return `Plays each time ${signal} rises past ${at}.`;
  if (direction === 'down') return `Plays each time ${signal} falls past ${at}.`;
  return `Plays each time ${signal} passes ${at}, going up or down.`;
}

/**
 * A level to start from: the middle of where the signal went in the recent
 * trace, so it crosses within seconds. 0.5 without data.
 */
export function startLevel(values: ArrayLike<number>): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i]!;
    if (!Number.isFinite(v)) continue;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  if (!(hi >= lo)) return 0.5;
  const mid = (lo + hi) / 2;
  return Math.round(Math.min(0.98, Math.max(0.02, mid)) * 100) / 100;
}

/** Where (indices) a recorded trace crossed, for marks on it. Same rule as the package. */
export function crossingsIn(values: ArrayLike<number>, mapping: CrossFields): { index: number; direction: 'up' | 'down' }[] {
  const detector = new CrossDetector({ level: mapping.level ?? 0.5, direction: mapping.direction ?? 'up', margin: mapping.margin ?? CROSS_MARGIN });
  const out: { index: number; direction: 'up' | 'down' }[] = [];
  for (let i = 0; i < values.length; i++) {
    const direction = detector.step(values[i]!);
    if (direction) out.push({ index: i, direction });
  }
  return out;
}

/**
 * Follows the Scene's crossings on the page (a flash on a line, a mark in the
 * visualizer), one detector per mapping, started again when its level,
 * direction or signal changes.
 */
export class CrossWatch {
  private readonly detectors = new Map<string, { key: string; detector: CrossDetector }>();

  /** Read the signal now for one crossing mapping; says when it crossed. NaN (no data, lost) is skipped. */
  step(id: string, mapping: EventMapping, n: number): 'up' | 'down' | null {
    const cross = crossOf(mapping);
    if (!cross) return null;
    const key = `${cross.signal}|${cross.level}|${cross.direction ?? 'up'}|${cross.margin ?? CROSS_MARGIN}`;
    let entry = this.detectors.get(id);
    if (!entry || entry.key !== key) {
      entry = { key, detector: new CrossDetector(cross) };
      this.detectors.set(id, entry);
    }
    return entry.detector.step(n);
  }

  /** Forget mappings that are gone. */
  keep(ids: Iterable<string>): void {
    const keep = new Set(ids);
    for (const id of [...this.detectors.keys()]) if (!keep.has(id)) this.detectors.delete(id);
  }
}

/** The signal a crossing reads. */
export function crossSignal(mapping: EventMapping): ReadableName | null {
  return crossOf(mapping)?.signal ?? null;
}
