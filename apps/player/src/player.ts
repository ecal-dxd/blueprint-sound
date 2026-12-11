// The player's state: one Bio (SimData or the demo), one AudioKit, one
// instrument at a time with the Scene being edited for it. The UI modules
// read from it and call its methods; it tells them about changes.
import type {
  AudioKit,
  Bio,
  BioStatus,
  Instrument,
  InstrumentDefinition,
  InstrumentId,
  LoadedPackRef,
  PackManifest,
  Scene,
  SceneRunner,
  SimDataCommand,
} from 'blueprint-sound';
import {
  connect,
  instruments,
  INSTRUMENT_IDS,
  loadPack,
  loadSceneFile,
  downloadScene,
  parseScene,
  runScene,
  tapToStart,
} from './toolkit.js';
import { cloneScene, defaultSceneFor } from './logic/scene-edit.js';
import { demoFromQuery, loadPrefs, savePrefs, sceneFromPrefs, type Prefs } from './logic/prefs.js';
import { SoundPause } from './logic/sound-pause.js';

export interface InstrumentState {
  id: InstrumentId;
  instrument: Instrument | null;
  loading: boolean;
  error: string | null;
}

interface PlayerEvents {
  /** A new Bio, after the Demo switch or an address change. */
  bio: Bio;
  status: BioStatus;
  /** structural: mappings were added, removed or replaced (redraw the list). */
  scene: { scene: Scene; structural: boolean };
  instrument: InstrumentState;
  audio: AudioKit;
}

type Listener<K extends keyof PlayerEvents> = (value: PlayerEvents[K]) => void;

/** Where the build puts the starter pack (see build/starter-pack.ts). */
export const STARTER_PACK_PATH = 'packs/drone-starter/';

export class Player {
  bio!: Bio;
  audio: AudioKit | null = null;
  selected: InstrumentId;
  state: InstrumentState;
  readonly prefs: Prefs;
  /** "Pause sound": silences the page; the Scene keeps following the body. Not "Pause SimData". */
  readonly pause = new SoundPause();

  private readonly scenes: Partial<Record<InstrumentId, Scene>> = {};
  /** Instruments whose scene came from the student (edited, loaded or remembered), not a default. */
  private readonly edited = new Set<InstrumentId>();
  private runner: SceneRunner | null = null;
  private level: GainNode | null = null;
  private pack: Promise<LoadedPackRef | null> | null = null;
  private packManifest: PackManifest | null = null;
  private loadToken = 0;
  private offStatus: (() => void) | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Map<keyof PlayerEvents, Set<(value: never) => void>>();

  constructor(private readonly storage: Storage | null = safeStorage()) {
    this.prefs = loadPrefs(storage);
    for (const id of INSTRUMENT_IDS) {
      const scene = sceneFromPrefs(this.prefs.scenes[id], id, parseScene);
      if (scene) {
        this.scenes[id] = scene;
        this.edited.add(id);
      }
    }
    this.selected = this.prefs.instrument;
    this.state = { id: this.selected, instrument: null, loading: false, error: null };
    const demo = this.prefs.demo || demoFromQuery(location.search);
    this.connectTo(demo ? { demo: true } : {});
  }

  // ------------------------------------------------------------------ events

  on<K extends keyof PlayerEvents>(type: K, listener: Listener<K>): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    const l = listener as (value: never) => void;
    set.add(l);
    return () => set.delete(l);
  }

  private emit<K extends keyof PlayerEvents>(type: K, value: PlayerEvents[K]) {
    (this.listeners.get(type) as Set<Listener<K>> | undefined)?.forEach((l) => l(value));
  }

  // -------------------------------------------------------------- connection

  get demo(): boolean {
    return this.bio.status.source === 'demo';
  }

  /** Connect to SimData (default address), another address, or the demo. */
  connectTo(options: { demo?: boolean; url?: string }) {
    this.runner?.stop();
    this.runner = null;
    this.offStatus?.();
    this.bio?.close();
    this.bio = connect(options.demo ? { demo: true } : options.url ? { url: options.url } : {});
    if (this.audio) {
      const ctx = this.audio.ctx;
      this.bio.useClock(() => ctx.currentTime);
    }
    this.offStatus = this.bio.onStatus((s) => this.emit('status', s));
    if (this.prefs.demo !== !!options.demo) {
      this.prefs.demo = !!options.demo;
      this.save();
    }
    if (this.state.instrument) this.runner = runScene(this.bio, this.state.instrument, this.scene);
    this.emit('bio', this.bio);
    this.emit('status', this.bio.status);
  }

  send(command: SimDataCommand) {
    this.bio.send(command);
  }

  // ------------------------------------------------------------------- audio

  /** Show the "Tap to start sound" step, then start the selected instrument. */
  async start(): Promise<void> {
    const audio = await tapToStart({ bio: this.bio, volume: this.prefs.volume, label: 'Tap to start sound' });
    this.audio = audio;
    this.emit('audio', audio);
    await this.selectInstrument(this.selected);
  }

  setVolume(volume: number) {
    this.prefs.volume = volume;
    this.audio?.setVolume(volume);
    this.save();
  }

  // -------------------------------------------------------------- instrument

  get definition(): InstrumentDefinition {
    return instruments[this.selected];
  }

  /** The Scene being edited for the selected instrument. */
  get scene(): Scene {
    return (this.scenes[this.selected] ??= defaultSceneFor(this.definition));
  }

  /** Input and trigger names of the running instrument (empty until it runs). */
  get inputs(): string[] {
    return this.state.instrument?.inputs.map((i) => i.name) ?? [];
  }

  get triggers(): string[] {
    return this.state.instrument?.triggers.map((t) => t.name) ?? [];
  }

  async selectInstrument(id: InstrumentId): Promise<void> {
    const token = ++this.loadToken;
    this.selected = id;
    this.prefs.instrument = id;
    this.save();
    this.stopInstrument();
    this.setState({ id, instrument: null, loading: !!this.audio, error: null });
    this.emit('scene', { scene: this.scene, structural: true });
    if (!this.audio) return;

    const audio = this.audio;
    const def = instruments[id];
    try {
      const pack = id === 'drone-pack' ? await this.starterPack() : null;
      const instrument = await def.create(audio.ctx, pack ? { pack } : undefined);
      if (token !== this.loadToken) {
        instrument.dispose();
        return;
      }
      if (id === 'drone-pack' && pack && !this.edited.has(id)) {
        // The Drone Pack's default mappings come from its pack, known only now.
        this.scenes[id] = defaultSceneFor(def, pack.manifest);
      }
      const level = audio.ctx.createGain();
      level.gain.value = this.scene.volume ?? 0.8;
      instrument.output.connect(level).connect(this.pause.input(audio));
      this.level = level;
      this.runner = runScene(this.bio, instrument, this.scene);
      this.setState({ id, instrument, loading: false, error: null });
      this.emit('scene', { scene: this.scene, structural: true });
    } catch (err) {
      if (token !== this.loadToken) return;
      console.error(err);
      this.setState({ id, instrument: null, loading: false, error: `${def.label} could not start: ${messageOf(err)}` });
    }
  }

  private stopInstrument() {
    this.runner?.stop();
    this.runner = null;
    const { instrument } = this.state;
    const level = this.level;
    this.level = null;
    if (!instrument || !level || !this.audio) return;
    // A short fade so switching never clicks.
    const t = this.audio.ctx.currentTime;
    level.gain.setTargetAtTime(0, t, 0.05);
    setTimeout(() => {
      instrument.dispose();
      level.disconnect();
    }, 300);
  }

  private setState(state: InstrumentState) {
    this.state = state;
    this.emit('instrument', state);
  }

  private starterPack(): Promise<LoadedPackRef | null> {
    this.pack ??= loadPack(new URL(STARTER_PACK_PATH, document.baseURI).href).then(
      (pack) => {
        this.packManifest = pack.manifest;
        return pack;
      },
      (err: unknown) => {
        console.warn('[player] The starter pack is not next to this page; the Drone Pack uses its default.', err);
        return null;
      },
    );
    return this.pack;
  }

  // ------------------------------------------------------------------- scene

  /** Replace the scene being edited. The running instrument follows live. */
  setScene(scene: Scene, structural = false) {
    this.scenes[scene.instrument] = scene;
    this.edited.add(scene.instrument);
    if (scene.instrument !== this.selected) return;
    this.runner?.update(scene);
    if (this.level && this.audio) {
      this.level.gain.setTargetAtTime(scene.volume ?? 0.8, this.audio.ctx.currentTime, 0.05);
    }
    this.prefs.scenes[scene.instrument] = scene;
    this.save();
    this.emit('scene', { scene, structural });
  }

  resetScene() {
    delete this.prefs.scenes[this.selected];
    this.setScene(defaultSceneFor(this.definition, this.selected === 'drone-pack' ? this.packManifest : null), true);
  }

  downloadScene() {
    downloadScene(this.scene);
  }

  /** Load a .scene.json file; switch instrument when the scene is for another one. */
  async loadFile(file: File): Promise<Scene> {
    const scene = cloneScene(await loadSceneFile(file));
    this.scenes[scene.instrument] = scene;
    this.edited.add(scene.instrument);
    this.prefs.scenes[scene.instrument] = scene;
    if (scene.instrument !== this.selected) {
      await this.selectInstrument(scene.instrument);
    } else {
      this.setScene(scene, true);
    }
    return scene;
  }

  private save() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => savePrefs(this.storage, this.prefs), 250);
  }
}

function safeStorage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
