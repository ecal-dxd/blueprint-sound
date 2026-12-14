/**
 * A small stand-in for SimData 1.3.0. It produces frames in SimData's exact
 * WebSocket format, follows the same formulas (docs/simdata-protocol.md §5–7)
 * and understands the same control commands. Use it to develop and test without
 * SimData, in the browser (FakeSimDataSocket) or in Node (tools/fake-simdata.ts).
 *
 * It is a sketch of SimData, not a copy: values move in the right ranges and
 * rhythms, which is all the toolkit needs to be built and tested.
 */
import type {
  ArtifactKind,
  PresetKey,
  SimDataCommand,
  SimDataControlState,
  SimDataFrame,
  SimDataInit,
  SimDataMode,
} from '../contracts.js';
import type { PlaylistCommand, SimDataPlaylist, SimDataPlaylistState } from '../core/playlist.js';
import { parsePlaylist } from '../core/playlist.js';
import schema from '../schema/bio-schema.json' with { type: 'json' };
import { presetOfStep } from './playlists.js';

interface PresetTargets {
  bpm: number;
  respRate: number; // Hz
  coherence: number;
  delta: number;
  theta: number;
  alpha: number;
  smr: number;
  beta: number;
  gamma: number;
  tonic: number; // µS
  phasicChance: number; // bursts per second
}

export const PRESET_TARGETS: Record<PresetKey, PresetTargets> = {
  baseline: { bpm: 70, respRate: 0.16, coherence: 0.5, delta: 0.25, theta: 0.3, alpha: 0.5, smr: 0.4, beta: 0.35, gamma: 0.15, tonic: 5.0, phasicChance: 0.05 },
  meditation: { bpm: 60, respRate: 0.1, coherence: 0.85, delta: 0.4, theta: 0.6, alpha: 0.85, smr: 0.7, beta: 0.15, gamma: 0.08, tonic: 3.2, phasicChance: 0.01 },
  stress: { bpm: 98, respRate: 0.3, coherence: 0.2, delta: 0.15, theta: 0.2, alpha: 0.15, smr: 0.25, beta: 0.85, gamma: 0.65, tonic: 11.5, phasicChance: 0.4 },
  drowsiness: { bpm: 54, respRate: 0.08, coherence: 0.45, delta: 0.65, theta: 0.8, alpha: 0.3, smr: 0.2, beta: 0.1, gamma: 0.05, tonic: 2.1, phasicChance: 0.005 },
};

const EEG_BANDS = ['delta', 'theta', 'alpha', 'smr', 'beta', 'gamma'] as const;
type Band = (typeof EEG_BANDS)[number];

/** Deterministic PRNG so tests can repeat a run. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Smooth noise in about -1..1: three detuned sines with random phases. */
class Drift {
  private readonly f: number[];
  private readonly p: number[];
  constructor(rand: () => number, period: number) {
    this.f = [1, 1.618, 2.718].map((k) => k / period);
    this.p = this.f.map(() => rand() * Math.PI * 2);
  }
  at(t: number): number {
    let s = 0;
    for (let i = 0; i < 3; i++) s += Math.sin(2 * Math.PI * this.f[i]! * t + this.p[i]!);
    return s / 2.2;
  }
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;

export interface SimulatorOptions {
  preset?: PresetKey;
  seed?: number;
}

/** Every command the fake understands: SimData's control commands and its playlist commands. */
export type FakeCommand = SimDataCommand | PlaylistCommand;

export class SimDataSimulator {
  preset: PresetKey;
  paused = false;
  speed = 1;

  private readonly rand: () => number;
  private t = 0; // simulated seconds (runs at `speed`)
  private current: PresetTargets;
  private respPhase = -Math.PI / 2; // start at empty lungs
  private readonly drift: Record<string, Drift>;
  private burstStart = -1; // simulated time when the current EDA burst started, -1 = none
  private burstAmp = 0;
  private lastBurstCheck = 0;
  private artifact: ArtifactKind = 'none';
  private artifactUntil = 0;
  private lastFrame: SimDataFrame | null = null;

  // Playlists, as SimData plays them: steps advance on simulated time; each
  // step glides toward the Preset its recording sounds like (presetOfStep).
  private mode: SimDataMode = 'preset';
  private playlist: SimDataPlaylist | null = null;
  private stepIndex = 0;
  private stepElapsed = 0;
  private playlistElapsed = 0;
  /** Seconds into the crossfade into the current step, or -1 when there is none. */
  private transitionElapsed = -1;
  /** The current step detached the sensor (a dropout recording): put it back when it ends. */
  private stepDetached = false;

  constructor(options: SimulatorOptions = {}) {
    this.preset = options.preset ?? 'baseline';
    this.rand = mulberry32(options.seed ?? 1);
    this.current = { ...PRESET_TARGETS[this.preset] };
    this.drift = {
      bpm: new Drift(this.rand, 5),
      resp: new Drift(this.rand, 20),
      coherence: new Drift(this.rand, 20),
      tonic: new Drift(this.rand, 33),
      ...Object.fromEntries(EEG_BANDS.map((b) => [b, new Drift(this.rand, 4)])),
    };
  }

  init(): SimDataInit {
    return {
      type: 'SIMDATA_INIT',
      status: 'connected',
      ports: { ws: 8081, osc: 9000 },
      isPaused: this.paused,
      speed: this.speed,
      mode: this.mode,
      datasetName: 'fake',
    };
  }

  controlState(): SimDataControlState {
    return { type: 'CONTROL_STATE', isPaused: this.paused, speed: this.speed };
  }

  /**
   * Apply a control command. Returns a CONTROL_STATE message when SimData would
   * broadcast one (pause and speed changes), otherwise null.
   */
  command(cmd: FakeCommand): SimDataControlState | null {
    switch (cmd.type) {
      case 'SET_PRESET':
        if (cmd.preset in PRESET_TARGETS) {
          this.preset = cmd.preset;
          this.mode = 'preset';
          this.leaveStep();
        }
        return null;
      case 'SET_MODE':
        if (cmd.mode === 'playlist') {
          // SimData goes on with its last playlist, where it was.
          if (this.playlist) {
            this.mode = 'playlist';
            this.applyStep();
          }
        } else {
          this.mode = cmd.mode;
          this.leaveStep();
        }
        return null;
      case 'SET_PLAYLIST': {
        const playlist = parsePlaylist(cmd.playlist);
        if (!playlist) return null;
        this.playlist = playlist;
        this.mode = 'playlist';
        this.playlistElapsed = 0;
        this.goToStep(0, false);
        return null;
      }
      case 'PLAYLIST_NEXT':
        if (this.playlist) this.goToStep((this.stepIndex + 1) % this.playlist.steps.length, true);
        return null;
      case 'PLAYLIST_PREV':
        if (this.playlist) this.goToStep((this.stepIndex - 1 + this.playlist.steps.length) % this.playlist.steps.length, true);
        return null;
      case 'PLAYLIST_SEEK':
        if (this.playlist && Number.isFinite(cmd.stepIndex)) {
          this.goToStep(Math.max(0, Math.min(this.playlist.steps.length - 1, Math.round(cmd.stepIndex))), true);
        }
        return null;
      case 'SET_PAUSED':
        this.paused = cmd.paused;
        return this.controlState();
      case 'TOGGLE_PLAY':
        this.paused = !this.paused;
        return this.controlState();
      case 'SET_SPEED':
        this.speed = clamp(cmd.speed, 0.1, 10);
        return this.controlState();
      case 'TRIGGER_ARTIFACT':
        this.artifact = cmd.artifact;
        this.stepDetached = false;
        if (cmd.artifact === 'blink') this.artifactUntil = this.t + 0.2;
        if (cmd.artifact === 'clench') {
          this.artifactUntil = this.t + 1.5;
          this.startBurst(1.8);
        }
        return null;
      default:
        return null; // SimData ignores what it does not know
    }
  }

  /** Start a step of the playlist, as SimData does: from 0 s, with a crossfade when `fade` and the playlist is smooth. */
  private goToStep(index: number, fade: boolean) {
    const playlist = this.playlist;
    const step = playlist?.steps[index];
    if (!playlist || !step) return;
    this.mode = 'playlist';
    this.stepIndex = index;
    this.stepElapsed = 0;
    this.transitionElapsed = fade && playlist.transitionType === 'smooth' && playlist.transitionDuration > 0 ? 0 : -1;
    this.applyStep();
  }

  /** Move toward what the current step plays. */
  private applyStep() {
    const step = this.playlist?.steps[this.stepIndex];
    if (!step) return;
    const { preset, artifact } = presetOfStep(step);
    this.preset = preset;
    if (artifact === 'detach') {
      this.artifact = 'detach';
      this.stepDetached = true;
    } else {
      this.leaveStep();
    }
  }

  /** A step that detached the sensor ends: put it back. */
  private leaveStep() {
    if (!this.stepDetached) return;
    this.stepDetached = false;
    if (this.artifact === 'detach') this.artifact = 'none';
  }

  /** Advance the playlist by `sdt` simulated seconds: the next step starts when this one is over. */
  private advancePlaylist(sdt: number) {
    const playlist = this.playlist;
    if (this.mode !== 'playlist' || !playlist) return;
    this.stepElapsed += sdt;
    this.playlistElapsed += sdt;
    if (this.transitionElapsed >= 0) {
      this.transitionElapsed += sdt;
      if (this.transitionElapsed >= playlist.transitionDuration) this.transitionElapsed = -1;
    }
    const duration = playlist.steps[this.stepIndex]?.durationSeconds ?? 30;
    if (this.stepElapsed >= duration) {
      const hasNext = this.stepIndex + 1 < playlist.steps.length || playlist.loop;
      if (hasNext) this.goToStep((this.stepIndex + 1) % playlist.steps.length, true);
    }
  }

  /** `playlist_state`, as SimData adds it to each frame in playlist mode. */
  private playlistState(): SimDataPlaylistState | null {
    const playlist = this.playlist;
    if (this.mode !== 'playlist' || !playlist) return null;
    const step = playlist.steps[this.stepIndex]!;
    return {
      isActive: true,
      playlistId: playlist.id,
      playlistName: playlist.name,
      currentStepIndex: this.stepIndex,
      totalSteps: playlist.steps.length,
      currentStepName: step.name,
      recordingFile: step.recordingFile,
      stepElapsedSeconds: round(this.stepElapsed, 1),
      stepDurationSeconds: step.durationSeconds,
      playlistElapsedSeconds: round(this.playlistElapsed, 1),
      totalPlaylistSeconds: playlist.steps.reduce((sum, s) => sum + s.durationSeconds, 0),
      isTransitioning: this.transitionElapsed >= 0,
      transitionProgress: this.transitionElapsed >= 0 ? round(this.transitionElapsed / playlist.transitionDuration, 2) : 0,
    };
  }

  /** Advance by `dt` real seconds and return the next frame. */
  tick(dt: number, now: number = Date.now()): SimDataFrame {
    if (this.paused && this.lastFrame) {
      // SimData keeps sending the same frame, with a fresh timestamp.
      return { ...this.lastFrame, timestamp: now };
    }
    const sdt = dt * this.speed;
    this.t += sdt;
    const t = this.t;
    this.advancePlaylist(sdt);

    // Glide toward the preset over about 3 s.
    const target = PRESET_TARGETS[this.preset];
    const k = 1 - Math.exp(-sdt / 1);
    for (const key of Object.keys(target) as (keyof PresetTargets)[]) {
      this.current[key] += (target[key] - this.current[key]) * k;
    }
    const c = this.current;

    // Timed artifacts end by themselves; detach lasts until 'none'.
    if ((this.artifact === 'blink' || this.artifact === 'clench') && t >= this.artifactUntil) {
      this.artifact = 'none';
    }
    const detached = this.artifact === 'detach';

    // Breath: phase accumulator, value = (sin + 1) / 2, inhale while rising.
    const respRate = Math.max(0.03, c.respRate + 0.075 * this.drift.resp!.at(t));
    this.respPhase += respRate * sdt * 2 * Math.PI;
    const breath = (Math.sin(this.respPhase) + 1) / 2;
    const phase = Math.cos(this.respPhase) >= 0 ? 'inhale' : 'exhale';

    // Heart: RSA coupling, faster on inhale, stronger with coherence.
    const coherence = clamp(c.coherence + 0.047 * this.drift.coherence!.at(t), 0, 1);
    const bpm = clamp(
      c.bpm + Math.sin(this.respPhase) * ((4 + 10 * coherence) / 2) + 1.4 * this.drift.bpm!.at(t),
      40,
      160,
    );
    const rmssd = clamp(25 + 55 * coherence, 15, 120);

    // EEG bands.
    const eeg = {} as Record<Band, number>;
    const amp: Record<Band, number> = { delta: 0.056, theta: 0.075, alpha: 0.085, smr: 0.066, beta: 0.075, gamma: 0.047 };
    for (const b of EEG_BANDS) eeg[b] = clamp(c[b] + amp[b] * this.drift[b]!.at(t), 0.01, 1);
    if (this.artifact === 'blink') {
      eeg.delta = clamp(eeg.delta + 0.85, 0.01, 1);
      eeg.theta = clamp(eeg.theta + 0.68, 0.01, 1);
      eeg.alpha = clamp(eeg.alpha + 0.43, 0.01, 1);
    }
    if (this.artifact === 'clench') {
      eeg.beta = 0.9 + 0.1 * this.rand();
      eeg.gamma = 0.95 + 0.05 * this.rand();
    }

    // EDA: slow tonic, phasic bursts at most one at a time.
    let tonic = clamp(c.tonic + 0.38 * this.drift.tonic!.at(t), 1, 20);
    if (t - this.lastBurstCheck >= 1) {
      this.lastBurstCheck = t;
      if (this.burstStart < 0 && this.rand() < c.phasicChance) this.startBurst(0.8 + 1.5 * this.rand());
    }
    let phasic = 0;
    if (this.burstStart >= 0) {
      const bt = t - this.burstStart;
      phasic = bt < 1.2 ? this.burstAmp * (bt / 1.2) : this.burstAmp * Math.exp(-(bt - 1.2) / 2);
      if (bt > 1.2 && phasic < 0.001) {
        this.burstStart = -1;
        phasic = 0;
      }
    }

    // Calm and focus, as SimData computes them.
    let calm = clamp(0.45 * eeg.alpha + 0.3 * coherence + 0.25 * (1 - eeg.beta) - 0.1 * phasic, 0, 1);
    if (this.artifact === 'clench') calm = clamp(calm - 0.4, 0, 1);
    const focus = clamp(0.35 * eeg.smr + 0.35 * eeg.beta + 0.15 * coherence + 0.15 * (1 - eeg.theta), 0, 1);

    if (detached) {
      for (const b of EEG_BANDS) eeg[b] = 0;
      tonic = 0;
      phasic = 0;
    }

    const name = schema.presets[this.preset];
    const playlist = this.playlistState();
    const stateName = playlist ? playlist.currentStepName : name;
    const stageName = playlist
      ? `Stage ${playlist.currentStepIndex + 1}/${playlist.totalSteps}: ${playlist.currentStepName}`
      : `Preset: ${name}`;
    const frame: SimDataFrame = {
      timestamp: now,
      mode: playlist ? 'playlist' : this.mode === 'playlist' ? 'preset' : this.mode,
      biometrics: {
        eeg: {
          alpha: round(eeg.alpha, 3),
          beta: round(eeg.beta, 3),
          theta: round(eeg.theta, 3),
          smr: round(eeg.smr, 3),
          gamma: round(eeg.gamma, 3),
          delta: round(eeg.delta, 3),
        },
        hrv: { bpm: round(bpm, 1), rmssd: round(rmssd, 1), coherence: round(coherence, 3) },
        respiration: { phase, value: round(breath, 3) },
        eda: { tonic: round(tonic, 2), phasic: round(phasic, 3) },
      },
      states: {
        state_name: stateName,
        stage_name: stageName,
        calm_index: round(detached ? 0.3 * coherence + 0.25 : calm, 2),
        focus_index: round(detached ? 0.15 * coherence + 0.15 : focus, 2),
        artifact_flag: this.artifact !== 'none',
      },
      ...(playlist ? { playlist_state: playlist } : {}),
    };
    this.lastFrame = frame;
    return frame;
  }

  private startBurst(amplitude: number) {
    this.burstStart = this.t;
    this.burstAmp = amplitude;
  }
}
