import schema from './bio-schema.json' with { type: 'json' };
import type { ReadableName, SignalName, StateId } from '../contracts.js';
import { SIGNALS } from '../contracts.js';

export { schema };

/** The [min, max] range that normalises a signal or derived value to 0–1. */
export function rangeOf(name: ReadableName): [number, number] {
  const s = (schema.signals as Record<string, { range: number[] }>)[name]
    ?? (schema.derived as Record<string, { range: number[] }>)[name];
  if (!s) throw new Error(`Unknown signal: ${name}`);
  return [s.range[0]!, s.range[1]!];
}

/** Normalise a value to 0–1 with the schema range, clamped. */
export function normalise(name: ReadableName, value: number): number {
  const [lo, hi] = rangeOf(name);
  const v = (value - lo) / (hi - lo);
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Signals that read exactly 0 while a sensor is detached. */
export const LOST_ON_DETACH: readonly SignalName[] = SIGNALS.filter(
  (name) => (schema.signals as Record<string, { lostOnDetach: boolean }>)[name]!.lostOnDetach,
);

/** Map a SimData state name (free text) to a numeric id. */
export function stateIdOf(stateName: string): StateId {
  for (const s of schema.states) {
    if (s.match && stateName.includes(s.match)) return s.id as StateId;
  }
  return 15;
}
