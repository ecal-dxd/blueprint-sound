// Labels of the running instrument's inputs and triggers, for mapping names.
import type { SoundLabels } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';

export function soundLabels(player: SimplePlayer): SoundLabels {
  const inst = player.instrument;
  return {
    inputs: new Map((inst?.inputs ?? []).map((i) => [i.name, i.label || i.name])),
    triggers: new Map((inst?.triggers ?? []).map((t) => [t.name, t.label || t.name])),
  };
}
