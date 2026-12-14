// Small helpers about SimData's signals, shared by the Simple view's parts.
import { PRESETS, stateIdOf } from 'blueprint-sound';
import type { Bio, ReadableName, SignalName } from 'blueprint-sound';

/** The signal whose loss a derived value follows. */
export function sourceOf(name: ReadableName): SignalName {
  if (name === 'heart.phase') return 'bpm';
  if (name === 'breath.phase' || name === 'breath.rate') return 'breath';
  return name;
}

/** The Preset SimData is in now, from its state name, or null (playback, playlists…). */
export function currentPreset(bio: Bio) {
  const frame = bio.frame;
  // A playlist step is named freely ("Cognitive Stress Surge"): it is not a Preset.
  if (!frame || frame.raw.mode === 'playlist') return null;
  const id = stateIdOf(frame.state);
  return id <= 3 ? PRESETS[id]! : null;
}
