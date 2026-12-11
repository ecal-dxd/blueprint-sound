// The Simple view's state: one Bio (SimData or the demo body), the page audio,
// one instrument, and the mappings the student made (items). It runs them
// with the same engine as the Advanced view (runScene) and tells the UI
// about changes.
//
// An empty Scene is silent: a gate after the instrument stays closed until a
// mapping sits in the Scene area. (Without mappings, an instrument plays its
// inputs' defaults: the Advanced view lets you hear that on purpose.)
// startAudio is not in ./toolkit.ts (the Advanced view uses tapToStart); T02 is on main, so take it from the package.
import { startAudio } from 'blueprint-sound';
import type {
  AudioKit,
  Bio,
  BioStatus,
  Instrument,
  InstrumentDefinition,
  InstrumentId,
  LoadedPackRef,
  PresetKey,
  Scene,
  SceneRunner,
} from 'blueprint-sound';
import { connect, downloadScene, instruments, loadPack, loadSceneFile, parseScene, runScene } from '../toolkit.js';
import { STARTER_PACK_PATH } from '../player.js';
import { defaultSceneFor } from '../logic/scene-edit.js';
import { demoFromQuery } from '../logic/prefs.js';
import { SoundPause } from '../logic/sound-pause.js';
import {
  baseOf,
  createItem,
  hasSound,
  itemsFromScene,
  newScene,
  recommendedScene,
  sceneFromItems,
  type Item,
  type Kind,
  type SceneBase,
} from './items.js';

export const SIMPLE_PREFS_KEY = 'blueprint-sound/simple/v1';

/** How long the gate takes to open or close, in seconds (time constant). */
const GATE_TIME = 0.35;

interface SimplePrefs {
  volume: number;
  demo: boolean;
  /** The Scene being made, unparsed: check it before use. */
  draft: unknown;
}

interface SimpleEvents {
  bio: Bio;
  status: BioStatus;
  /** Items were added, removed, moved or edited. Not structural: only a value changed (a slider), so lines stay as they are. */
  items: { items: readonly Item[]; structural: boolean };
  /** The instrument started, failed, or is loading. */
  instrument: { id: InstrumentId; loading: boolean; error: string | null };
  /** The Scene's name changed. */
  base: SceneBase;
}

type Listener<K extends keyof SimpleEvents> = (value: SimpleEvents[K]) => void;

export class SimplePlayer {
  bio!: Bio;
  audio: AudioKit | null = null;
  base: SceneBase | null = null;
  items: Item[] = [];
  instrument: Instrument | null = null;
  /** The recommendations' source for the current instrument. */
  recommended: Scene | null = null;
  /** "Pause sound": silences the page; the Scene keeps following the body. */
  readonly pause = new SoundPause();
  readonly prefs: SimplePrefs;

  private runner: SceneRunner | null = null;
  private gate: GainNode | null = null;
  private level: GainNode | null = null;
  private pack: Promise<LoadedPackRef | null> | null = null;
  private loadToken = 0;
  private offStatus: (() => void) | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Map<keyof SimpleEvents, Set<(value: never) => void>>();

  constructor(private readonly storage: Storage | null = safeStorage()) {
    this.prefs = loadSimplePrefs(storage);
    const demo = this.prefs.demo || demoFromQuery(location.search);
    this.connectTo(demo);
  }

  on<K extends keyof SimpleEvents>(type: K, listener: Listener<K>): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    const l = listener as (value: never) => void;
    set.add(l);
    return () => set.delete(l);
  }

  private emit<K extends keyof SimpleEvents>(type: K, value: SimpleEvents[K]) {
    (this.listeners.get(type) as Set<Listener<K>> | undefined)?.forEach((l) => l(value));
  }

  // -------------------------------------------------------------- connection

  get demo(): boolean {
    return this.bio.status.source === 'demo';
  }

  connectTo(demo: boolean) {
    this.runner?.stop();
    this.runner = null;
    this.offStatus?.();
    this.bio?.close();
    this.bio = connect(demo ? { demo: true } : {});
    if (this.audio) {
      const ctx = this.audio.ctx;
      this.bio.useClock(() => ctx.currentTime);
    }
    this.offStatus = this.bio.onStatus((s) => this.emit('status', s));
    if (this.prefs.demo !== demo) {
      this.prefs.demo = demo;
      this.save();
    }
    this.restartRunner();
    this.emit('bio', this.bio);
    this.emit('status', this.bio.status);
  }

  setPreset(preset: PresetKey) {
    this.bio.send({ type: 'SET_PRESET', preset });
  }

  play() {
    this.bio.send({ type: 'SET_PAUSED', paused: false });
  }

  reattach() {
    this.bio.send({ type: 'TRIGGER_ARTIFACT', artifact: 'none' });
  }

  // ------------------------------------------------------------------- audio

  /**
   * Start the page's sound. Call it straight from a click or a tap, before any
   * await: phones only start audio inside the gesture.
   */
  startSound(): Promise<AudioKit> {
    return startAudio({ bio: this.bio, volume: this.prefs.volume }).then((audio) => {
      this.audio = audio;
      return audio;
    });
  }

  setVolume(volume: number) {
    this.prefs.volume = volume;
    this.audio?.setVolume(volume);
    this.save();
  }

  // ------------------------------------------------------------------ scenes

  /** The Scene as it plays and saves now. */
  get scene(): Scene | null {
    return this.base ? sceneFromItems(this.base, this.items) : null;
  }

  get definition(): InstrumentDefinition | null {
    return this.base ? instruments[this.base.instrument] : null;
  }

  /** A saved Scene from an earlier visit, if any. */
  get draft(): Scene | null {
    if (!this.prefs.draft) return null;
    try {
      return parseScene(this.prefs.draft);
    } catch {
      return null;
    }
  }

  /** Start an empty, silent Scene for an instrument. */
  async newScene(id: InstrumentId, name: string): Promise<void> {
    await this.open(newScene(id, name));
  }

  async openFile(file: File): Promise<Scene> {
    const scene = await loadSceneFile(file);
    await this.open(scene);
    return scene;
  }

  async open(scene: Scene): Promise<void> {
    // A Scene opened or started is heard: no leftover pause from the last one.
    this.pause.set(false, 0);
    this.base = baseOf(scene);
    this.items = itemsFromScene(scene);
    this.saveDraft();
    this.emit('base', this.base);
    this.emit('items', { items: this.items, structural: true });
    await this.loadInstrument(scene.instrument);
  }

  rename(name: string) {
    if (!this.base) return;
    this.base = { ...this.base, name };
    this.saveDraft();
    this.emit('base', this.base);
  }

  download() {
    const scene = this.scene;
    if (scene) downloadScene(scene);
  }

  /** Leave the current Scene (back to the first window). The draft stays saved. */
  close() {
    this.loadToken++;
    this.stopInstrument();
    this.base = null;
    this.items = [];
    this.recommended = null;
  }

  // ------------------------------------------------------------------- items

  /** A new mapping goes to the library first. */
  create(kind: Kind, from: string, to: string): Item {
    const item = createItem(kind, from, to, this.recommended ?? undefined);
    this.items = [...this.items, item];
    this.changed();
    return item;
  }

  /** Put a mapping in the Scene area (it plays), or take it out (back to the library). */
  place(id: string, inScene: boolean, before?: string) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    const moved = { ...item, inScene } as Item;
    const rest = this.items.filter((i) => i.id !== id);
    const at = before ? rest.findIndex((i) => i.id === before) : -1;
    this.items = at >= 0 ? [...rest.slice(0, at), moved, ...rest.slice(at)] : [...rest, moved];
    this.changed();
  }

  /** Change a mapping. `structural` false (a slider moving) tells the UI not to redraw the lines. */
  update(id: string, patch: Partial<Item['mapping']>, structural = true) {
    this.items = this.items.map((i) => (i.id === id ? ({ ...i, mapping: { ...i.mapping, ...patch } } as Item) : i));
    this.changed(structural);
  }

  remove(id: string) {
    this.items = this.items.filter((i) => i.id !== id);
    this.changed();
  }

  private changed(structural = true) {
    const scene = this.scene;
    if (scene) this.runner?.update(scene);
    this.applyGate();
    this.saveDraft();
    this.emit('items', { items: this.items, structural });
  }

  // -------------------------------------------------------------- instrument

  private async loadInstrument(id: InstrumentId): Promise<void> {
    const token = ++this.loadToken;
    this.stopInstrument();
    const def = instruments[id];
    this.recommended = def.defaultScene;
    this.emit('instrument', { id, loading: true, error: null });
    try {
      const audio = this.audio ?? (await startAudio({ bio: this.bio, volume: this.prefs.volume }));
      this.audio = audio;
      const pack = id === 'drone-pack' ? await this.starterPack() : null;
      const instrument = await def.create(audio.ctx, pack ? { pack } : undefined);
      if (token !== this.loadToken) {
        instrument.dispose();
        return;
      }
      if (pack) {
        this.recommended = recommendedScene(def, defaultSceneFor(def, pack.manifest));
        if (this.base && !this.base.pack) this.base = { ...this.base, pack: pack.manifest.id };
      }
      const gate = audio.ctx.createGain();
      gate.gain.value = hasSound(this.items) ? 1 : 0;
      const level = audio.ctx.createGain();
      level.gain.value = this.base?.volume ?? 0.8;
      instrument.output.connect(gate).connect(level).connect(this.pause.input(audio));
      this.instrument = instrument;
      this.gate = gate;
      this.level = level;
      this.restartRunner();
      this.emit('instrument', { id, loading: false, error: null });
      this.emit('items', { items: this.items, structural: true });
    } catch (err) {
      if (token !== this.loadToken) return;
      console.error(err);
      this.emit('instrument', { id, loading: false, error: `${def.label} could not start: ${messageOf(err)}` });
    }
  }

  private restartRunner() {
    this.runner?.stop();
    this.runner = null;
    const scene = this.scene;
    if (this.instrument && scene) this.runner = runScene(this.bio, this.instrument, scene);
  }

  private applyGate() {
    if (!this.gate || !this.audio) return;
    const t = this.audio.ctx.currentTime;
    this.gate.gain.cancelScheduledValues(t);
    this.gate.gain.setTargetAtTime(hasSound(this.items) ? 1 : 0, t, GATE_TIME);
  }

  private stopInstrument() {
    this.runner?.stop();
    this.runner = null;
    const instrument = this.instrument;
    const gate = this.gate;
    const level = this.level;
    this.instrument = null;
    this.gate = null;
    this.level = null;
    if (!instrument || !gate || !level || !this.audio) return;
    gate.gain.setTargetAtTime(0, this.audio.ctx.currentTime, 0.05);
    setTimeout(() => {
      instrument.dispose();
      gate.disconnect();
      level.disconnect();
    }, 300);
  }

  private starterPack(): Promise<LoadedPackRef | null> {
    this.pack ??= loadPack(new URL(STARTER_PACK_PATH, document.baseURI).href).catch((err: unknown) => {
      console.warn('[simple] The starter pack is not next to this page; the Drone Pack uses its default.', err);
      return null;
    });
    return this.pack;
  }

  // ----------------------------------------------------------------- storage

  private saveDraft() {
    this.prefs.draft = this.scene;
    this.save();
  }

  private save() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => saveSimplePrefs(this.storage, this.prefs), 250);
  }
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function loadSimplePrefs(storage: StorageLike | null): SimplePrefs {
  let raw: unknown = null;
  try {
    raw = JSON.parse(storage?.getItem(SIMPLE_PREFS_KEY) ?? 'null');
  } catch {
    raw = null;
  }
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const volume = typeof r.volume === 'number' && r.volume >= 0 && r.volume <= 1 ? r.volume : 0.8;
  return { volume, demo: r.demo === true, draft: r.draft ?? null };
}

export function saveSimplePrefs(storage: StorageLike | null, prefs: SimplePrefs): void {
  try {
    storage?.setItem(SIMPLE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Private mode or full storage: the page still works, it just forgets.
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
