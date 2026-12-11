// Several Scenes playing together in a student's own page: a Mix.
//
//   const mix = await playScenes({ calm: 'calm.scene.json', storm: 'storm.scene.json' }, bio, audio);
//   mix.setVolume('storm', 0.5);              // each scene has its own volume…
//   mix.mute('calm');                         // …mute and solo
//   mix.crossfade('storm', 4);                // fade to one scene (or a list) in 4 s
//   mix.follow({ stress: 'storm', meditation: 'calm', default: 'calm' });  // by SimData's state
//   mix.pause(); mix.resume(); mix.stop();
//
// Each scene runs its own instrument (play()), into its own fader:
//   instrument → scene volume (play) → crossfade → volume, mute, solo → mix (pause) → audio.input
import type { AudioKit, Bio, Instrument, Scene, SceneRunner, SignalName, Unsubscribe } from '../contracts.js';
import { SIGNALS } from '../contracts.js';
import { schema, stateIdOf } from '../schema/index.js';
import { fadeParam, fadeSeconds } from './fade.js';
import { loadScene, type LoadedScene, type ScenePlayback, type SceneSource } from './load.js';
import { PAUSE_FADE, play } from './play.js';

const PREFIX = 'blueprint-sound:';

/** SimData's states, by the keys follow() reads (bio-schema.json). */
export type StateKey = 'baseline' | 'meditation' | 'stress' | 'drowsiness' | 'coherence' | 'focus' | 'other';
export const STATE_KEYS = schema.states.map((s) => s.key) as StateKey[];

/** A scene in a Mix: its name, or its position (0 is the first). */
export type SceneRef = string | number;
/** One scene, a list of scenes, or how much of each (0–1): `{ calm: 1, storm: 0.3 }`. */
export type SceneChoice = SceneRef | readonly SceneRef[] | Readonly<Record<string, number>>;

/** SimData state → the scenes to hear. Keys: baseline, meditation, stress, drowsiness, coherence, focus, other, default. */
export type FollowStates = { readonly [state in StateKey | 'default']?: SceneChoice } & { readonly [state: string]: SceneChoice | undefined };
/** What follow() listens to: states, or a function that picks scenes from the body on every frame. */
export type FollowRule = FollowStates | ((bio: Bio) => SceneChoice | null | undefined);

export interface FollowOptions {
  /** Seconds each crossfade takes. Default: the Mix's `fade` (3). */
  fade?: number;
  /**
   * Seconds a new choice must last before the Mix follows it, so a value
   * hovering at a threshold does not flip the scenes back and forth. Default 0.5.
   */
  hold?: number;
}

export interface MixOptions {
  /** Only these scenes are heard at first; the others wait in silence, ready for crossfade(). Default: all. */
  start?: SceneChoice;
  /** Follow SimData's state from the start: the same as calling mix.follow(rule). */
  follow?: FollowRule;
  /** Seconds a crossfade takes when none is given. Default 3. */
  fade?: number;
  /** Seconds the Mix takes to fade in when it starts. Default 1. */
  fadeIn?: number;
}

export interface AddOptions {
  /** The name to use in setVolume(), crossfade()… Default: the scene's own name. */
  name?: string;
  /** Seconds it takes to fade in. Default 1. */
  fade?: number;
  /** false: add it silent, ready for crossfade(). Default true. */
  heard?: boolean;
}

/** One scene in a Mix. */
export interface MixScene {
  readonly name: string;
  readonly scene: Scene;
  readonly instrument: Instrument;
  readonly runner: SceneRunner;
  /** 0–1, from setVolume(). On top of the scene's own `volume`. Default 1. */
  readonly volume: number;
  readonly muted: boolean;
  /** 0–1: where crossfade() or follow() is taking this scene. 1 heard, 0 silent. */
  readonly level: number;
  /** Not muted, not silenced by solo(), and let through by the crossfade. */
  readonly audible: boolean;
}

/** Several Scenes playing together (playScenes). */
export interface Mix {
  readonly scenes: readonly MixScene[];
  readonly names: readonly string[];
  readonly paused: boolean;
  /** The scene with this name (or at this position). */
  get(scene: SceneRef): MixScene;
  /** 0–1, glides. */
  setVolume(scene: SceneRef, volume: number | string): void;
  mute(scene: SceneRef, muted?: boolean): void;
  unmute(scene: SceneRef): void;
  /** Hear only this scene (null: hear them all again). Mutes still apply. */
  solo(scene: SceneRef | null): void;
  /**
   * Fade to these scenes over `seconds` (default 3): the ones named fade in,
   * all the others fade out. `crossfade(mix.names)` brings every scene back.
   */
  crossfade(to: SceneChoice, seconds?: number): void;
  /**
   * Crossfade by itself when SimData's state changes:
   *   mix.follow({ stress: 'storm', meditation: 'calm', default: 'calm' });
   * or by anything you read from the body, on every frame:
   *   mix.follow((bio) => (bio.n('calm') > 0.6 ? 'calm' : 'storm'));
   * `null` stops following.
   */
  follow(rule: FollowRule | null, options?: FollowOptions): void;
  /** Fade everything out over `fade` seconds (default 0.3). The scenes keep following the body. */
  pause(fade?: number): void;
  resume(fade?: number): void;
  /** Load and play one more scene. */
  add(source: SceneSource, options?: AddOptions): Promise<MixScene>;
  /** Fade a scene out over `fade` seconds (default 0.5) and stop it. */
  remove(scene: SceneRef, fade?: number): void;
  /** Fade out over `fade` seconds (default 0.2), then stop every scene. */
  stop(fade?: number): void;
}

/** Seconds: setVolume() glides, so a slider never clicks. */
const VOLUME_GLIDE = 0.05;
const MUTE_FADE = 0.15;
const DEFAULT_CROSSFADE = 3;
const DEFAULT_FADE_IN = 1;
const DEFAULT_ADD_FADE = 1;
const DEFAULT_REMOVE_FADE = 0.5;
const DEFAULT_STOP_FADE = 0.2;
const DEFAULT_HOLD = 0.5;
/** Fading in is a little steeper than fading out, so a crossfade dips less in the middle. */
const FADE_IN_SPEED = 4 / 3;

const STATE_BY_ID = new Map<number, StateKey>(schema.states.map((s) => [s.id, s.key as StateKey]));

/** The follow() key for one of SimData's state names: 'Cognitive Stress / Overload' → 'stress'. */
export function stateKeyOf(stateName: string): StateKey {
  return STATE_BY_ID.get(stateIdOf(stateName)) ?? 'other';
}

const has = (o: object, key: string): boolean => Object.prototype.hasOwnProperty.call(o, key);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One scene's audio and state inside a Mix. */
class Channel implements MixScene {
  volume = 1;
  muted = false;
  level: number;
  soloedOut = false;
  playback: ScenePlayback | null = null;

  constructor(
    readonly name: string,
    readonly loaded: LoadedScene,
    readonly fader: GainNode,
    readonly gain: GainNode,
    level: number,
  ) {
    this.level = level;
  }

  get scene(): Scene {
    return this.playback?.runner.scene ?? this.loaded.scene;
  }
  get instrument(): Instrument {
    return this.playback!.instrument;
  }
  get runner(): SceneRunner {
    return this.playback!.runner;
  }
  get audible(): boolean {
    return !this.muted && !this.soloedOut && this.level > 0 && this.volume > 0;
  }
  /** What the volume gain should be now. */
  get gainTarget(): number {
    return this.muted || this.soloedOut ? 0 : this.volume;
  }

  disconnect(): void {
    for (const node of [this.fader, this.gain]) {
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
    }
  }
}

type SourceList = readonly SceneSource[] | Readonly<Record<string, SceneSource>>;

/**
 * Play several Scenes together: a Mix. Give an array, or an object whose keys
 * are the names you will use (`{ calm: 'calm.scene.json', storm: storm }`).
 * Each value is a file name next to your page, a File, or a Scene object.
 *
 *   const bio = connect();
 *   start.onclick = async () => {
 *     const audio = await startAudio({ bio });           // first, inside the tap
 *     const mix = await playScenes({ calm: 'calm.scene.json', storm: 'storm.scene.json' }, bio, audio);
 *     mix.follow({ stress: 'storm', default: 'calm' });
 *   };
 *
 * Every scene runs its own instrument and keeps following the body, even
 * while silent, so a crossfade always brings in the body as it is now.
 */
export async function playScenes(sources: SourceList, bio: Bio, audio: AudioKit, options: MixOptions = {}): Promise<Mix> {
  const { ctx } = audio;
  const defaultFade = fadeSeconds(options.fade, DEFAULT_CROSSFADE);
  const reported = new Set<string>();
  const warnOnce = (message: string) => {
    if (reported.has(message)) return;
    reported.add(message);
    console.warn(`${PREFIX} ${message}`);
  };

  // 1. Load every scene (files load in parallel) and give each a name.
  const entries: Array<[string | null, SceneSource]> = Array.isArray(sources)
    ? (sources as readonly SceneSource[]).map((s) => [null, s])
    : isRecord(sources)
      ? Object.entries(sources as Record<string, SceneSource>)
      : [];
  if (entries.length === 0) {
    throw new Error("playScenes() needs at least one scene: an array, or an object such as { calm: 'calm.scene.json' }.");
  }
  const loaded = await Promise.all(entries.map(([, s]) => loadScene(s)));

  const bus = ctx.createGain();
  bus.gain.value = 0;
  bus.connect(audio.input);

  let channels: Channel[] = [];
  let soloed: Channel | null = null;
  let paused = false;
  let stopped = false;
  let following: Unsubscribe | null = null;

  /** The name wanted, or "Name 2", "Name 3"… when it is taken. */
  const uniqueName = (wanted: string, taken: readonly string[] = channels.map((c) => c.name)): string => {
    const base = String(wanted).trim() || 'Scene';
    let name = base;
    for (let i = 2; taken.includes(name); i++) name = `${base} ${i}`;
    return name;
  };

  const find = (ref: SceneRef): Channel => {
    if (typeof ref === 'number') {
      const c = Number.isInteger(ref) ? channels[ref] : undefined;
      if (c) return c;
      throw new Error(`There is no scene number ${ref} in this mix: it has ${channels.length} (0 to ${channels.length - 1}).`);
    }
    const name = String(ref);
    const c = channels.find((ch) => ch.name === name) ?? channels.find((ch) => ch.name.toLowerCase() === name.toLowerCase());
    if (c) return c;
    throw new Error(`There is no scene called '${name}' in this mix. Scenes are: ${channels.map((ch) => `'${ch.name}'`).join(', ')}.`);
  };

  /** A choice → the level each scene should reach (scenes not named go to 0). */
  const levelsFor = (choice: SceneChoice): Map<Channel, number> => {
    const levels = new Map<Channel, number>(channels.map((c) => [c, 0]));
    if (typeof choice === 'string' || typeof choice === 'number') {
      levels.set(find(choice), 1);
    } else if (Array.isArray(choice)) {
      for (const ref of choice as readonly SceneRef[]) levels.set(find(ref), 1);
    } else if (isRecord(choice)) {
      for (const [ref, amount] of Object.entries(choice)) {
        const n = Number(amount);
        levels.set(find(ref), Number.isFinite(n) ? Math.min(Math.max(n, 0), 1) : 0);
      }
    } else {
      throw new Error("crossfade() needs a scene name, a list of names, or amounts such as { calm: 1, storm: 0.5 }.");
    }
    return levels;
  };

  const applyLevels = (levels: Map<Channel, number>, seconds: number) => {
    const now = ctx.currentTime;
    for (const [c, target] of levels) {
      const rising = target > c.level;
      c.level = target;
      fadeParam(c.fader.gain, target, now, seconds, rising ? FADE_IN_SPEED : 1);
    }
  };

  const applyGain = (c: Channel, seconds: number) => {
    fadeParam(c.gain.gain, c.gainTarget, ctx.currentTime, seconds);
  };

  /** The level a new scene starts at, before any follow(). */
  const startLevels = (): Map<Channel, number> | null => (options.start === undefined ? null : levelsFor(options.start));

  async function open(name: string, scene: LoadedScene, level: number): Promise<Channel> {
    const fader = ctx.createGain();
    const gain = ctx.createGain();
    fader.gain.value = level;
    fader.connect(gain);
    gain.connect(bus);
    const c = new Channel(name, scene, fader, gain, level);
    // The scene plays into its own fader instead of the page output.
    const kit = Object.create(audio, { input: { value: fader, enumerable: true } }) as AudioKit;
    try {
      c.playback = scene.play
        ? await scene.play(bio, kit)
        : await play(scene.scene.instrument, bio, kit, scene.scene, scene.options);
    } catch (err) {
      c.disconnect();
      throw new Error(`The scene "${name}" could not start: ${(err as Error).message ?? String(err)}`);
    }
    return c;
  }

  const retire = (c: Channel, seconds: number) => {
    fadeParam(c.fader.gain, 0, ctx.currentTime, seconds);
    setTimeout(
      () => {
        try {
          c.playback?.stop();
        } catch (err) {
          console.error(`${PREFIX} the scene "${c.name}" could not stop:`, err);
        }
        setTimeout(() => c.disconnect(), 200);
      },
      seconds * 1000 + 50,
    );
  };

  // 2. Start every scene's instrument, all at once.
  {
    const names: string[] = [];
    for (const [i, [key]] of entries.entries()) names.push(uniqueName(key ?? loaded[i]!.scene.name, names));
    const planned = names.map((name, i) => ({ name, scene: loaded[i]! }));
    const results = await Promise.allSettled(planned.map((p) => open(p.name, p.scene, 1)));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) {
      for (const r of results) if (r.status === 'fulfilled') r.value.playback?.stop();
      setTimeout(() => {
        for (const r of results) if (r.status === 'fulfilled') r.value.disconnect();
        bus.disconnect();
      }, 200);
      throw failed.reason;
    }
    channels = results.map((r) => (r as PromiseFulfilledResult<Channel>).value);
  }

  // 3. Who is heard first, then fade the whole Mix in.
  const fadeIn = fadeSeconds(options.fadeIn, DEFAULT_FADE_IN);
  const first = startLevels();
  if (first) applyLevels(first, 0);

  const mix: Mix = {
    get scenes() {
      return channels.slice();
    },
    get names() {
      return channels.map((c) => c.name);
    },
    get paused() {
      return paused;
    },
    get(ref) {
      return find(ref);
    },
    setVolume(ref, volume) {
      const c = find(ref);
      const v = Number(volume);
      if (!Number.isFinite(v)) throw new Error(`setVolume() needs a number from 0 to 1, not ${JSON.stringify(volume)}.`);
      c.volume = Math.min(Math.max(v, 0), 1);
      applyGain(c, VOLUME_GLIDE);
    },
    mute(ref, muted = true) {
      const c = find(ref);
      c.muted = Boolean(muted);
      applyGain(c, MUTE_FADE);
    },
    unmute(ref) {
      mix.mute(ref, false);
    },
    solo(ref) {
      soloed = ref === null || ref === undefined ? null : find(ref);
      for (const c of channels) {
        c.soloedOut = soloed !== null && c !== soloed;
        applyGain(c, MUTE_FADE);
      }
    },
    crossfade(to, seconds) {
      if (stopped) return;
      applyLevels(levelsFor(to), fadeSeconds(seconds, defaultFade));
    },
    follow(rule, followOptions) {
      startFollowing(rule, followOptions, null);
    },
    pause(fade) {
      if (stopped || paused) return;
      paused = true;
      fadeParam(bus.gain, 0, ctx.currentTime, fadeSeconds(fade, PAUSE_FADE));
    },
    resume(fade) {
      if (stopped || !paused) return;
      paused = false;
      fadeParam(bus.gain, 1, ctx.currentTime, fadeSeconds(fade, PAUSE_FADE));
    },
    async add(source, addOptions = {}) {
      if (stopped) throw new Error('This mix is stopped: call playScenes() again.');
      const scene = await loadScene(source);
      const name = uniqueName(addOptions.name ?? scene.scene.name);
      const c = await open(name, scene, 0);
      if (stopped) {
        retire(c, 0);
        throw new Error('This mix stopped while the scene was loading.');
      }
      channels.push(c);
      if (soloed) {
        c.soloedOut = true;
        applyGain(c, 0);
      }
      if (addOptions.heard !== false) applyLevels(new Map([[c, 1]]), fadeSeconds(addOptions.fade, DEFAULT_ADD_FADE));
      return c;
    },
    remove(ref, fade) {
      const c = find(ref);
      channels = channels.filter((ch) => ch !== c);
      if (soloed === c) mix.solo(null);
      retire(c, fadeSeconds(fade, DEFAULT_REMOVE_FADE));
    },
    stop(fade) {
      if (stopped) return;
      stopped = true;
      following?.();
      following = null;
      const seconds = fadeSeconds(fade, DEFAULT_STOP_FADE);
      fadeParam(bus.gain, 0, ctx.currentTime, seconds);
      const all = channels;
      setTimeout(
        () => {
          for (const c of all) {
            try {
              c.playback?.stop();
            } catch (err) {
              console.error(`${PREFIX} the scene "${c.name}" could not stop:`, err);
            }
          }
          setTimeout(() => {
            for (const c of all) c.disconnect();
            bus.disconnect();
          }, 200);
        },
        seconds * 1000 + 50,
      );
    },
  };

  // ---------------------------------------------------------------- follow

  function checkStates(rule: FollowStates): void {
    for (const key of Object.keys(rule)) {
      if (key === 'default' || (STATE_KEYS as string[]).includes(key)) continue;
      if ((SIGNALS as readonly string[]).includes(key)) {
        warnOnce(
          `follow(): '${key}' is a signal, not one of SimData's states (${STATE_KEYS.join(', ')}). ` +
            `To follow a signal, give a function: mix.follow((bio) => (bio.n('${key as SignalName}') > 0.5 ? 'one scene' : 'another'))`,
        );
      } else {
        warnOnce(`follow(): '${key}' is not one of SimData's states (${STATE_KEYS.join(', ')}), so it only matches a state named exactly '${key}'.`);
      }
    }
    // Every scene it names must exist: say so now, not at the next state change.
    for (const choice of Object.values(rule)) if (choice !== undefined) levelsFor(choice);
  }

  function deciderOf(rule: FollowRule): (bio: Bio) => SceneChoice | null | undefined {
    if (typeof rule === 'function') return rule;
    if (!isRecord(rule)) throw new Error("follow() needs states such as { stress: 'storm', default: 'calm' }, or a function.");
    checkStates(rule);
    return (b) => {
      const frame = b.frame;
      if (!frame) return null;
      const key = stateKeyOf(frame.state);
      if (has(rule, key) && rule[key] !== undefined) return rule[key];
      if (has(rule, frame.state) && rule[frame.state] !== undefined) return rule[frame.state];
      return has(rule, 'default') ? rule.default : null;
    };
  }

  /** `firstFade`: seconds for the first choice (null: the follow fade). */
  function startFollowing(rule: FollowRule | null, followOptions: FollowOptions | undefined, firstFade: number | null): void {
    following?.();
    following = null;
    if (stopped || rule === null || rule === undefined) return;
    const decide = deciderOf(rule);
    const fade = fadeSeconds(followOptions?.fade, defaultFade);
    const hold = fadeSeconds(followOptions?.hold, DEFAULT_HOLD);
    let applied: string | null = null;
    let pending: { key: string; since: number } | null = null;

    const check = () => {
      // Before the first frame there is no body to follow yet.
      if (stopped || !bio.frame) return;
      let levels: Map<Channel, number>;
      try {
        const choice = decide(bio);
        if (choice === null || choice === undefined) {
          pending = null;
          return;
        }
        levels = levelsFor(choice);
      } catch (err) {
        warnOnce(`follow(): ${(err as Error).message ?? String(err)}`);
        return;
      }
      const key = channels.map((c) => `${c.name}=${levels.get(c) ?? 0}`).join('\n');
      if (key === applied) {
        pending = null;
        return;
      }
      if (applied !== null && hold > 0) {
        const now = bio.clock();
        if (!pending || pending.key !== key) {
          pending = { key, since: now };
          return;
        }
        if (now - pending.since < hold) return;
      }
      const seconds = applied === null && firstFade !== null ? firstFade : fade;
      applied = key;
      pending = null;
      applyLevels(levels, seconds);
    };

    following = bio.onFrame(check);
    check();
  }

  if (options.follow) {
    // With a frame already here, start on the right scenes. Without one, start
    // silent and fade in on the first frame.
    if (!bio.frame && !first) applyLevels(new Map(channels.map((c) => [c, 0])), 0);
    try {
      startFollowing(options.follow, undefined, bio.frame ? 0 : fadeIn);
    } catch (err) {
      mix.stop(0);
      throw err;
    }
  }

  fadeParam(bus.gain, 1, ctx.currentTime, fadeIn);
  return mix;
}
