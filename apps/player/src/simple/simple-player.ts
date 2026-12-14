// The Simple view's state: one Bio (SimData or the demo body), the page audio,
// one instrument, and the mappings the student made (items). It runs them
// with the package's own engine (runScene) and tells the UI about changes.
//
// An empty Scene is silent: a gate after the instrument stays closed until a
// mapping plays (one that is not muted). (Without mappings, an instrument
// plays its inputs' defaults, which a student's own page may want.)
// startAudio is not in ../toolkit.ts; T02 is on main, so take it from the package.
import { crossOf, startAudio, withSteps } from 'blueprint-sound';
import type {
  AudioKit,
  Bio,
  BioStatus,
  Instrument,
  InstrumentDefinition,
  InstrumentId,
  LoadedPackRef,
  Mapping,
  PresetKey,
  ReadableName,
  Scene,
  SceneRunner,
} from 'blueprint-sound';
import { connect, downloadScene, instruments, loadPack, loadSceneFile, parseScene, runScene } from '../toolkit.js';
import { defaultSceneFor } from '../logic/scene-edit.js';
import { demoFromQuery } from '../logic/prefs.js';
import { SoundPause } from '../logic/sound-pause.js';
import {
  createLayers,
  isLayersScene,
  layersSceneToJSON,
  layersSceneZip,
  missingSounds,
  needsZip,
  parseLayersScene,
  runLayers,
  SoundLibrary,
  type AddResult,
  type Layer,
  type LayerParam,
  type LayersInstrument,
  type LayersScene,
  type ScaleName,
  type Voice,
  layerNote,
  LAYERS_OUTPUT_GAIN,
  playNote,
} from './layers-kit.js';
import {
  addBackgroundLayer,
  addLayer,
  isLayers,
  LAYERS_LABEL,
  layersOf,
  modulationsOf,
  newLayersScene,
  newModulation,
  prune,
  pruneModulations,
  type LayersBase,
} from './layers.js';
import {
  baseOf,
  createBackground,
  createItem,
  hasSound,
  itemsFromScene,
  newScene,
  recommendedScene,
  sceneFromItems,
  type Item,
  type Kind,
  type SceneBase,
  type Tuning,
} from './items.js';

/** Layers mode: a mapping heard before it is created, or a background (a volume instead of a part of the body). */
export type Trial =
  | { kind: Kind; from: string; layer: Omit<Layer, 'id'>; tuning?: Tuning }
  | { layer: Omit<Layer, 'id'>; volume: number };

/** Where the starter pack sits next to the player page (build/starter-pack.ts copies it there). */
export const STARTER_PACK_PATH = 'packs/drone-starter/';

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
  /** Items were added, removed, muted or edited. Not structural: only a value changed (a slider), so lines stay as they are. */
  items: { items: readonly Item[]; structural: boolean };
  /** The instrument started, failed, or is loading. */
  instrument: { id: InstrumentId; loading: boolean; error: string | null };
  /** The Scene's name changed. */
  base: SceneBase;
  /** Layers mode: sounds were added, or some are missing. */
  sounds: { missing: string[]; problems: string[] };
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
  /** Layers mode: the sounds the student added, and the built-in ones. */
  readonly library = new SoundLibrary();

  /** What the instrument sends, for the visualizer (before the volume). Set once the sound starts. */
  analyser: AnalyserNode | null = null;

  private runner: SceneRunner | null = null;
  private gate: GainNode | null = null;
  private level: GainNode | null = null;
  private pack: Promise<LoadedPackRef | null> | null = null;
  private starter: Promise<unknown> | null = null;
  private previewVoice: Voice | null = null;
  /** Layers mode: a mapping being made in New mapping, heard live but not in the Scene yet. */
  private trial: { item: Item; layer: Layer } | null = null;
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
    return this.base && !isLayers(this.base) ? instruments[this.base.instrument] : null;
  }

  /** Layers mode: each mapping drives its own sound layer. */
  get isLayers(): boolean {
    return isLayers(this.base);
  }

  /** The instrument's name for the header: "Layers", "Mood Pad"… */
  get label(): string {
    if (!this.base) return '';
    return this.isLayers ? LAYERS_LABEL : (this.definition?.label ?? '');
  }

  /** The name to show for any Scene's instrument. */
  labelOf(scene: Scene): string {
    return isLayers(scene) ? LAYERS_LABEL : (instruments[scene.instrument]?.label ?? scene.instrument);
  }

  get layers(): Layer[] {
    return layersOf(this.base);
  }

  /** What plays: the Scene's mappings and layers, plus the one being tried in New mapping. */
  private get playingItems(): Item[] {
    return this.trial ? [...this.items, this.trial.item] : this.items;
  }

  private get playingLayers(): Layer[] {
    return this.trial ? [...this.layers, this.trial.layer] : this.layers;
  }

  private get playingScene(): Scene | null {
    if (!this.base || !this.trial) return this.scene;
    return sceneFromItems({ ...this.base, layers: this.playingLayers } as SceneBase, this.playingItems);
  }

  /** A saved Scene from an earlier visit, if any. */
  get draft(): Scene | null {
    if (!this.prefs.draft) return null;
    try {
      return parseAnyScene(this.prefs.draft);
    } catch {
      return null;
    }
  }

  /** Start an empty, silent Scene for an instrument. */
  async newScene(id: InstrumentId, name: string): Promise<void> {
    await this.open(isLayers({ instrument: id }) ? newLayersScene(name) : newScene(id, name));
  }

  /**
   * Open a saved Scene: a .scene.json, or a .zip with a Scene and its sounds.
   * A .zip that is a pack (no Scene inside) starts a Layers Scene with its sounds.
   */
  async openFile(file: File): Promise<Scene> {
    if (/\.zip$/i.test(file.name)) {
      const result = await this.library.add([[file.name, file]]);
      const found = result.scenes[0];
      let scene: Scene;
      if (found) scene = parseAnyScene(found.text);
      else if (result.packs.length || result.added.length) scene = newLayersScene(result.packs[0]?.name ?? file.name.replace(/\.zip$/i, ''));
      else throw new Error(`"${file.name}" holds no Scene and no sounds.`);
      await this.open(scene);
      return scene;
    }
    if (!isLayersScene(await file.text().catch(() => ''))) {
      const scene = await loadSceneFile(file);
      await this.open(scene);
      return scene;
    }
    let scene: Scene;
    try {
      scene = parseAnyScene(await file.text());
    } catch (err) {
      throw new Error(`"${file.name}" can't be loaded. ${messageOf(err)}`);
    }
    await this.open(scene);
    return scene;
  }

  /**
   * Open dropped files from the first window: a Scene among them opens (with
   * its sounds); otherwise the sounds start a new Layers Scene.
   */
  async openFiles(files: [string, Blob][], name?: string): Promise<Scene> {
    const result = await this.library.add(files);
    const found = result.scenes[0];
    const first = files[0]?.[0] ?? '';
    const folder = first.includes('/') ? first.slice(0, first.indexOf('/')) : first.replace(/\.[a-z0-9]+$/i, '');
    const scene = found
      ? parseAnyScene(found.text)
      : newLayersScene(name ?? result.packs[0]?.name ?? (folder || 'My Scene'));
    if (!found && !result.added.length) throw new Error(result.skipped[0] ? `${result.skipped[0].path}: ${result.skipped[0].reason}` : 'These files hold no sounds.');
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

  /** Save the Scene: a .scene.json, or a .zip with the sounds it uses (Layers mode). */
  async download(): Promise<void> {
    const scene = this.scene;
    if (!scene) return;
    if (!this.isLayers) return downloadScene(scene);
    const layers = scene as unknown as LayersScene;
    if (!needsZip(layers, this.library)) {
      saveBlob(new Blob([layersSceneToJSON(layers)], { type: 'application/json' }), sceneFileName(scene.name));
      return;
    }
    const { blob, name } = await layersSceneZip(layers, this.library);
    saveBlob(blob, name);
  }

  /** Leave the current Scene (back to the first window). The draft stays saved. */
  close() {
    this.loadToken++;
    this.stopInstrument();
    this.trial = null;
    this.base = null;
    this.items = [];
    this.recommended = null;
  }

  // ------------------------------------------------------------------- items

  // ------------------------------------------------------------- layers

  /** Layers mode: add a layer and the mapping that drives it (it plays straight away). */
  createLayer(kind: Kind, from: string, layer: Omit<Layer, 'id'>, tuning: Tuning = {}): Item {
    const { from: _f, to: _t, enabled: _e, ...rest } = tuning as Tuning & Partial<Pick<Mapping, 'from' | 'to' | 'enabled'>>;
    const { layers, item } = addLayer(this.layers, kind, from, layer, rest);
    this.setBaseLayers(layers);
    this.items = [...this.items, item];
    this.changed();
    return item;
  }

  /** Layers mode: change a layer (its sound, note, melody…). */
  updateLayer(id: string, patch: Partial<Omit<Layer, 'id' | 'play'>>) {
    this.setBaseLayers(this.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)));
    this.changed();
  }

  /** Layers mode: the key and scale melodies use. */
  setKeyScale(key: string, scale: ScaleName) {
    if (!this.base || !this.isLayers) return;
    this.base = { ...this.base, key, scale } as SceneBase;
    this.changed(false);
    this.emit('base', this.base);
  }

  /** Add sounds (files, folders, .zip): they become choices for layers. */
  async addSounds(files: Iterable<[string, Blob]>): Promise<AddResult> {
    const result = await this.library.add(files);
    if (this.instrument && this.isLayers) await this.syncLayers(true);
    this.emitSounds();
    return result;
  }

  /**
   * Layers mode: hear a mapping before it is created. It plays with the Scene,
   * driven by its signal or event, but is not listed or saved. Null stops it.
   * `sync` false leaves the sound as it is (Create takes over from there:
   * the new layer gets the same id, so it keeps playing without a break).
   */
  setTrial(next: Trial | null, sync = true) {
    if (!this.isLayers || !this.base) next = null;
    if (!next && !this.trial) return;
    if (next) {
      const { layers, item } =
        'volume' in next ? addBackgroundLayer(this.layers, next.layer, next.volume) : addLayer(this.layers, next.kind, next.from, next.layer, next.tuning);
      this.trial = { item, layer: layers[layers.length - 1]! };
    } else this.trial = null;
    if (sync) this.refresh();
  }

  /**
   * A background: a sound that plays at a volume, with no data, in every
   * step or in the playlist steps given. Layers: a new layer holds the sound
   * (pass `layer`); else `to` is the instrument input it holds.
   */
  createBackground(sound: { layer: Omit<Layer, 'id'> } | { to: string }, volume: number, steps?: readonly string[] | null): Item {
    let item: Item;
    if ('layer' in sound) {
      const added = addBackgroundLayer(this.layers, sound.layer, volume, steps);
      this.setBaseLayers(added.layers);
      item = added.item;
    } else item = createBackground(sound.to, volume, steps);
    this.items = [...this.items, item];
    this.changed();
    return item;
  }

  /** Play a sound once, to listen before choosing it. It plays even when the Scene is silent. */
  async preview(layer: Pick<Layer, 'sound' | 'note'>): Promise<void> {
    const audio = this.audio ?? (await this.startSound());
    const set = await this.library.resolve(audio.ctx, layer.sound);
    this.previewVoice?.stop();
    const out = audio.ctx.createGain();
    out.gain.value = LAYERS_OUTPUT_GAIN;
    out.connect(audio.input);
    const voice = playNote(audio.ctx, set, { note: layerNote(layer as Layer, set), time: audio.ctx.currentTime + 0.02, length: 1.5, gain: 0.8 }, out);
    if (!voice) return out.disconnect();
    voice.onended = () => out.disconnect();
    this.previewVoice = voice;
  }

  /** Sound files the Scene uses that are not here (after a reload, or a .scene.json without its .zip). */
  get missing(): string[] {
    return this.isLayers ? missingSounds({ layers: this.layers }, this.library) : [];
  }

  private setBaseLayers(layers: Layer[]) {
    if (!this.base) return;
    this.base = { ...this.base, layers } as SceneBase;
  }

  /** Give the instrument the Scene's layers, then run the Scene again (its inputs changed). */
  private async syncLayers(force = false): Promise<void> {
    const inst = this.instrument as LayersInstrument | null;
    if (!inst || !this.isLayers) return;
    const layers = this.playingLayers;
    if (!force && JSON.stringify(inst.layers) === JSON.stringify(layers)) return;
    const done = inst.setLayers(layers);
    this.restartRunner();
    await done;
    if (this.instrument === inst) this.emitSounds();
  }

  private emitSounds() {
    const inst = this.instrument as LayersInstrument | null;
    const problems = this.isLayers && inst?.problems ? [...inst.problems.values()] : [];
    this.emit('sounds', { missing: this.missing, problems });
  }

  /** A new mapping joins the Scene and plays straight away. A crossing gives its level and direction in `tuning`. */
  create(kind: Kind, from: string, to: string, tuning?: Tuning): Item {
    const item = createItem(kind, from, to, this.recommended ?? undefined, tuning);
    this.items = [...this.items, item];
    this.changed();
    return item;
  }

  /** Mute a mapping (it stays in the Scene, silent) or let it play again. */
  setOn(id: string, on: boolean) {
    this.items = this.items.map((i) => (i.id === id ? ({ ...i, on } as Item) : i));
    this.changed();
  }

  /** Change a mapping. `structural` false (a slider moving) tells the UI not to redraw the lines. */
  update(id: string, patch: Partial<Item['mapping']>, structural = true) {
    this.items = this.items.map((i) => (i.id === id ? ({ ...i, mapping: { ...i.mapping, ...patch } } as Item) : i));
    this.changed(structural);
  }

  /**
   * Own sound per playlist step: the steps a mapping plays in (null: every
   * step). Returns the changed item.
   */
  setSteps(id: string, steps: readonly string[] | null): Item | null {
    let changed: Item | null = null;
    this.items = this.items.map((i) => (i.id === id ? (changed = { ...i, mapping: withSteps(i.mapping, steps) } as Item) : i));
    if (changed) this.changed();
    return changed;
  }

  /** Remove a mapping. Returns what to give `restore` to undo it. */
  remove(id: string): Snapshot | null {
    if (!this.base) return null;
    const before: Snapshot = { base: this.base, items: this.items };
    this.items = this.items.filter((i) => i.id !== id);
    // Layers mode: a mapping is its layer, so the layer goes too, with its modulations.
    if (this.isLayers) {
      this.setBaseLayers(prune(this.layers, this.items));
      this.items = pruneModulations(this.items, this.layers);
    }
    this.changed();
    return before;
  }

  /**
   * Layers mode: a signal also changes a layer's pitch, brightness, pan or
   * space. A signal line's modulations follow its own signal; an event
   * line's start with `from` (Calm by default), a crossing's with the signal it crosses.
   */
  addModulation(layer: string, param: LayerParam, from?: ReadableName): Item | null {
    const parent = this.items.find((i) => i.mapping.to === layer);
    if (!parent || modulationsOf(this.items, layer).some((i) => i.mapping.to.endsWith(`.${param}`))) return null;
    const signal = parent.kind === 'signal' ? (parent.mapping as Mapping) : undefined;
    // A crossing's modulations start with the signal it crosses.
    const crossing = parent.kind === 'event' ? crossOf(parent.mapping) : null;
    const item = newModulation(layer, param, from ?? signal?.from ?? crossing?.signal ?? 'calm', signal);
    this.items = [...this.items, item];
    this.changed();
    return item;
  }

  /** Undo a removal: put the Scene back as it was (with its layer, in Layers mode). */
  restore(snapshot: Snapshot) {
    if (!this.base || snapshot.base.instrument !== this.base.instrument) return;
    // Keep a name typed since.
    this.base = { ...snapshot.base, name: this.base.name };
    this.items = snapshot.items;
    this.changed();
  }

  private changed(structural = true) {
    this.refresh();
    this.saveDraft();
    this.emit('items', { items: this.items, structural });
  }

  /** Give the instrument and the runner what plays now (the Scene, and the mapping being tried). */
  private refresh() {
    const scene = this.playingScene;
    const inst = this.instrument as LayersInstrument | null;
    if (this.isLayers && inst && JSON.stringify(inst.layers) !== JSON.stringify(this.playingLayers)) void this.syncLayers();
    else if (scene) this.runner?.update(scene);
    this.applyGate();
  }

  // -------------------------------------------------------------- instrument

  private async loadInstrument(id: InstrumentId): Promise<void> {
    const token = ++this.loadToken;
    this.stopInstrument();
    const layered = isLayers({ instrument: id });
    const def = layered ? null : instruments[id];
    const label = def?.label ?? LAYERS_LABEL;
    this.recommended = def?.defaultScene ?? null;
    this.emit('instrument', { id, loading: true, error: null });
    try {
      const audio = this.audio ?? (await startAudio({ bio: this.bio, volume: this.prefs.volume }));
      this.audio = audio;
      const pack = id === 'drone-pack' ? await this.starterPack() : null;
      let instrument: Instrument;
      if (def) instrument = await def.create(audio.ctx, pack ? { pack } : undefined);
      else {
        await this.starterSounds();
        const base = this.base as LayersBase | null;
        instrument = await createLayers(audio.ctx, {
          layers: this.playingLayers,
          key: base?.key,
          scale: base?.scale,
          resolve: (sound) => this.library.resolve(audio.ctx, sound),
        });
      }
      if (token !== this.loadToken) {
        instrument.dispose();
        return;
      }
      if (pack && def) {
        this.recommended = recommendedScene(def, defaultSceneFor(def, pack.manifest));
        if (this.base && !this.base.pack) this.base = { ...this.base, pack: pack.manifest.id };
      }
      const gate = audio.ctx.createGain();
      gate.gain.value = hasSound(this.playingItems) ? 1 : 0;
      const level = audio.ctx.createGain();
      level.gain.value = this.base?.volume ?? 0.8;
      instrument.output.connect(gate).connect(level).connect(this.pause.input(audio));
      this.instrument = instrument;
      this.gate = gate;
      this.level = level;
      this.listenTo(level, audio);
      this.restartRunner();
      this.emit('instrument', { id, loading: false, error: null });
      this.emit('items', { items: this.items, structural: true });
      this.emitSounds();
    } catch (err) {
      if (token !== this.loadToken) return;
      console.error(err);
      this.emit('instrument', { id, loading: false, error: `${label} could not start: ${messageOf(err)}` });
    }
  }

  /** Let the visualizer hear the instrument: a side branch, so the sound path stays as it is. */
  private listenTo(node: AudioNode, audio: AudioKit) {
    if (this.analyser?.context !== audio.ctx) {
      this.analyser = audio.ctx.createAnalyser();
      this.analyser.fftSize = 2048;
      this.analyser.smoothingTimeConstant = 0.75;
    }
    node.connect(this.analyser);
  }

  private restartRunner() {
    this.runner?.stop();
    this.runner = null;
    const scene = this.playingScene;
    if (!this.instrument || !scene) return;
    this.runner = this.isLayers
      ? runLayers(this.bio, this.instrument as LayersInstrument, scene as unknown as LayersScene)
      : runScene(this.bio, this.instrument, scene);
  }

  private applyGate() {
    if (!this.gate || !this.audio) return;
    const t = this.audio.ctx.currentTime;
    this.gate.gain.cancelScheduledValues(t);
    this.gate.gain.setTargetAtTime(hasSound(this.playingItems) ? 1 : 0, t, GATE_TIME);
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

  /** The starter pack's sounds, as built-in choices for layers (CC0, served next to the player). */
  private starterSounds(): Promise<unknown> {
    this.starter ??= this.library.addPackUrl(new URL(STARTER_PACK_PATH, document.baseURI).href).catch((err: unknown) => {
      console.warn('[simple] The starter pack is not next to this page: Layers offers the built-in tones only.', err);
    });
    return this.starter;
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

/** The Scene before a removal, to undo it. */
export interface Snapshot {
  base: SceneBase;
  items: Item[];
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

/** A Scene of any instrument, Layers included. */
export function parseAnyScene(json: unknown): Scene {
  return isLayersScene(json) ? (parseLayersScene(json) as unknown as Scene) : parseScene(json);
}

function sceneFileName(name: string): string {
  const base = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '-').replace(/\s+/g, ' ').replace(/^[\s.-]+|[\s.-]+$/g, '').slice(0, 80);
  return `${base || 'scene'}.scene.json`;
}

/** Download a file. Call it from a click or tap. */
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Safari on iOS reads the blob after click() returns: free it later.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
