// "Pause sound" for both views: one gain between the instruments and the
// page output. Pausing fades it out; the instrument and its mappings keep
// running, so the sound comes back with the body as it is now.
//
// This pauses the sound only. "Pause SimData" (Advanced view) pauses the
// simulated body itself, for every page connected to it.
import type { AudioKit } from 'blueprint-sound';

/** Seconds, like play().pause() in the package. */
export const SOUND_PAUSE_FADE = 0.3;

export class SoundPause {
  private node: GainNode | null = null;
  private kit: AudioKit | null = null;
  private listeners = new Set<(paused: boolean) => void>();
  paused = false;

  /** Where instruments connect instead of audio.input. Made once per AudioKit. */
  input(audio: AudioKit): AudioNode {
    if (!this.node || this.kit !== audio) {
      this.node?.disconnect();
      const node = audio.ctx.createGain();
      node.gain.value = this.paused ? 0 : 1;
      node.connect(audio.input);
      this.node = node;
      this.kit = audio;
    }
    return this.node;
  }

  set(paused: boolean, fade = SOUND_PAUSE_FADE): void {
    if (paused === this.paused) return;
    this.paused = paused;
    if (this.node && this.kit) {
      const t = this.kit.ctx.currentTime;
      this.node.gain.cancelScheduledValues(t);
      this.node.gain.setTargetAtTime(paused ? 0 : 1, t, Math.max(fade, 0.01) / 3);
    }
    for (const l of this.listeners) l(paused);
  }

  toggle(): void {
    this.set(!this.paused);
  }

  onChange(listener: (paused: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
