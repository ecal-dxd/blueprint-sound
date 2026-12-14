// Own sound per playlist step: a mapping can play only in some steps of a
// SimData playlist, named in its `steps` field, like
// { "from": "calm", "to": "pad", "steps": ["Stress", "Recovery"] }.
// In the other steps its sound fades out, as for Signal lost (about 2 s), and
// its events don't play. With no playlist playing, or no `steps`, it always
// plays.
//
// Contract change requested: `steps?: string[]` on Mapping and EventMapping.
// Until it lands, the Scene reader keeps it as an extra field and these
// helpers read it.
import type { EventMapping, Mapping } from '../contracts.js';
import type { PlaylistInfo } from '../core/playlist.js';
import type { Background } from './background.js';

/** What can name playlist steps: a mapping, an event mapping or a background. */
export type HasSteps = Mapping | EventMapping | Background;

const key = (name: string) => name.trim().toLowerCase();

/** The playlist steps a mapping plays in, by name, or null when it plays in every step. */
export function stepsOf(mapping: HasSteps): string[] | null {
  const raw = (mapping as { steps?: unknown }).steps;
  if (!Array.isArray(raw)) return null;
  const names = raw.filter((s): s is string => typeof s === 'string' && s.trim() !== '').map((s) => s.trim());
  return names.length ? names : null;
}

/** True when the mapping plays now: always, unless a playlist plays a step it does not name. Names match without case. */
export function playsInStep(mapping: HasSteps, playlist: PlaylistInfo | null): boolean {
  const steps = stepsOf(mapping);
  if (!steps || !playlist) return true;
  const now = key(playlist.stepName);
  return steps.some((s) => key(s) === now);
}

/** The mapping with these steps (null or an empty list: every step). */
export function withSteps<M extends HasSteps>(mapping: M, steps: readonly string[] | null): M {
  const { steps: _old, ...rest } = mapping as M & { steps?: unknown };
  return (steps && steps.length ? { ...rest, steps: [...steps] } : rest) as M;
}
