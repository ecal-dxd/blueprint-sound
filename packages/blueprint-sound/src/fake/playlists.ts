/**
 * The demo body's playlists: our own short scenarios in SimData's playlist
 * format, so playlists (and looping a part of one in the Player) work with no
 * SimData. The fake has no recordings: for each step it moves toward the
 * Preset that the recording's name (or else the step's name) sounds like
 * (presetOfStep). It does the same for a real SimData playlist sent to it.
 */
import type { ArtifactKind, PresetKey } from '../contracts.js';
import type { SimDataPlaylist, SimDataPlaylistStep } from '../core/playlist.js';

export const DEMO_PLAYLISTS: readonly SimDataPlaylist[] = [
  {
    id: 'demo_stress_and_recovery',
    name: 'Stress and recovery',
    description: 'Rest, a sudden stress, then a slow recovery.',
    loop: true,
    transitionType: 'smooth',
    transitionDuration: 3,
    steps: [
      { id: 'step_1', name: 'Rest', recordingFile: 'baseline_rest.json', durationSeconds: 20 },
      { id: 'step_2', name: 'Stress', recordingFile: 'cognitive_stress_overload.json', durationSeconds: 25 },
      { id: 'step_3', name: 'Recovery', recordingFile: 'meditation_deep_flow.json', durationSeconds: 30 },
    ],
  },
  {
    id: 'demo_falling_asleep',
    name: 'Falling asleep',
    description: 'Awake, drowsy, then a sensor slips off and is put back.',
    loop: true,
    transitionType: 'smooth',
    transitionDuration: 3,
    steps: [
      { id: 'step_1', name: 'Awake', recordingFile: 'baseline_rest.json', durationSeconds: 20 },
      { id: 'step_2', name: 'Drowsy', recordingFile: 'drowsiness_hypnagogia.csv', durationSeconds: 30 },
      { id: 'step_3', name: 'Sensor off', recordingFile: 'sensor_artifact_dropout.json', durationSeconds: 10 },
      { id: 'step_4', name: 'Awake again', recordingFile: 'baseline_rest.json', durationSeconds: 20 },
    ],
  },
];

/**
 * What the fake plays for a step: the Preset its recording (or else its name)
 * sounds like, and a detached sensor for a dropout recording.
 */
export function presetOfStep(step: Pick<SimDataPlaylistStep, 'name' | 'recordingFile'>): { preset: PresetKey; artifact: ArtifactKind } {
  const guess = (text: string): { preset: PresetKey; artifact: ArtifactKind } | null => {
    const t = text.toLowerCase();
    if (/artifact|dropout|detach|disconnect|noise/.test(t)) return { preset: 'baseline', artifact: 'detach' };
    if (/drows|hypnag|fatigue|sleep/.test(t)) return { preset: 'drowsiness', artifact: 'none' };
    if (/stress|overload|arousal|strain|startle|surge/.test(t)) return { preset: 'stress', artifact: 'none' };
    if (/meditat|flow|coheren|calm|recover|breath/.test(t)) return { preset: 'meditation', artifact: 'none' };
    if (/baseline|rest|neutral|awake/.test(t)) return { preset: 'baseline', artifact: 'none' };
    return null;
  };
  return guess(step.recordingFile) ?? guess(step.name) ?? { preset: 'baseline', artifact: 'none' };
}
