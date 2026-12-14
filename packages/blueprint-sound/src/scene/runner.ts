// Ticket T05: run a scene's mappings live against a Bio and an Instrument.
import type { Bio, EventMapping, EventName, HeartbeatEvent, Instrument, Mapping, Scene, SceneRunner, Unsubscribe } from '../contracts.js';
import { CONTRAST_AVERAGE, contrastValue, crossOf, glide, mapValue, sourceOf } from './mapping.js';
import { parseScene } from './parse.js';
import { playsInStep, stepsOf, type HasSteps } from './steps.js';
import { backgroundOf, type Background } from './background.js';
import { playlistOfFrame, type PlaylistInfo } from '../core/playlist.js';

const PREFIX = 'blueprint-sound:';

/** One mapping that will run (enabled, and its input exists on the instrument), or a background sound. */
type Drive =
  | {
      mapping: Mapping;
      background?: undefined;
      /** Keeps a mapping's smoothing state across live edits of its range or curve. */
      key: string;
    }
  | { mapping?: undefined; background: Background; key: string };

const toOf = (d: Drive): string => (d.mapping ?? d.background).to;
const stepped = (d: Drive): HasSteps => d.mapping ?? d.background;

interface Plan {
  /**
   * Background sounds first, then mappings, in Scene order: for each input,
   * the last one that plays in the playlist step playing sets it. Several can
   * drive one input when they play in different steps.
   */
  drives: Drive[];
  driven: Set<string>;
  events: EventMapping[];
}

/** True when two mappings can play at the same time: both in every step, or a step in common. */
function shareAStep(a: HasSteps, b: HasSteps): boolean {
  const sa = stepsOf(a);
  const sb = stepsOf(b);
  if (!sa || !sb) return true;
  return sa.some((x) => sb.some((y) => x.toLowerCase() === y.toLowerCase()));
}

const listOrNone = (names: string[], what: string): string =>
  names.length ? `${what} are: ${names.join(', ')}.` : `It has no ${what.toLowerCase()}.`;

/**
 * Drive an instrument from the stream with a scene's mappings.
 *
 * On every frame each enabled mapping reads `bio.n(from)`, shapes it (inRange,
 * curve, invert, outRange, smoothing) and sets the instrument input. Event
 * mappings fire triggers at the event's own time; an event mapping from a
 * signal fires each time that signal crosses its level (bio.onCross). When a mapping's signal is
 * lost, its input fades out (instrument.setLost) and holds its last value until
 * the signal returns. Inputs no mapping drives stay at their default.
 *
 * A mapping that names playlist steps (`steps`, see steps.ts) plays only while
 * SimData plays one of them: in the other steps its input fades out the same
 * way, and its events don't fire. Two mappings can drive one input in
 * different steps; the one for the step playing sets it.
 *
 * Background sounds (the Scene's `background`, see background.ts) hold their
 * input at their volume, with no data and even while signals are lost; in
 * their steps only, when they name some.
 *
 * Throws if the scene is not valid or is for another instrument. A mapping to
 * an input or trigger the instrument does not have is skipped, with a warning
 * in the console. An instrument the Scene describes (Layers) gets each Scene
 * first (instrument.applyScene), and its new inputs and triggers are used.
 */
export function runScene(bio: Bio, instrument: Instrument, scene: Scene): SceneRunner {
  return createRunner(bio, instrument, scene);
}

/** runScene, plus a callback after each scene change (play() uses it for the volume). */
export function createRunner(
  bio: Bio,
  instrument: Instrument,
  initial: Scene,
  onScene?: (scene: Scene) => void,
): SceneRunner {
  // Read again for each Scene: an instrument the Scene describes (Layers) changes them.
  let inputNames = new Set<string>();
  let triggerNames = new Set<string>();
  let defaults = new Map<string, number>();

  // Times go to the instrument on its own audio clock. When the Bio already
  // uses that clock (startAudio({ bio })) this changes nothing; when it does
  // not, event times are shifted so sounds still land on the beat.
  const ctx = (instrument.output as AudioNode | undefined)?.context;
  const hasAudioClock = typeof ctx?.currentTime === 'number';
  const audioNow = (): number => (hasAudioClock ? ctx!.currentTime : bio.clock());
  const toAudio = (t: number): number => (hasAudioClock ? t - bio.clock() + ctx!.currentTime : t);

  let scene = check(initial);
  let plan: Plan = { drives: [], driven: new Set(), events: [] };
  const smoothed = new Map<string, number>();
  /** Each driven input's running average of each signal driving it, for Contrast (kept even while it is off). */
  const averages = new Map<string, Map<string, number>>();
  const lostInputs = new Set<string>();
  const reported = new Set<string>();
  let eventSubs: Unsubscribe[] = [];
  let lastTime: number | null = null;
  let stopped = false;

  function check(s: Scene): Scene {
    const parsed = parseScene(s);
    if (parsed.instrument !== instrument.id) {
      throw new Error(
        `The scene "${parsed.name}" is for '${parsed.instrument}', but this instrument is '${instrument.id}' (${instrument.label}).`,
      );
    }
    return parsed;
  }

  function warnOnce(message: string): void {
    if (reported.has(message)) return;
    reported.add(message);
    console.warn(`${PREFIX} ${message}`);
  }

  function report(err: unknown): void {
    const message = err instanceof Error ? err.message : String(err);
    if (reported.has(message)) return;
    reported.add(message);
    console.error(`${PREFIX} ${instrument.label}:`, err);
  }

  function makePlan(s: Scene): Plan {
    const byInput = new Map<string, { index: number; mapping: Mapping }[]>();
    s.mappings.forEach((mapping, index) => {
      if (mapping.enabled === false) return;
      if (!inputNames.has(mapping.to)) {
        warnOnce(
          `Mapping ${index + 1} drives '${mapping.to}', but ${instrument.label} has no input with that name, so it is skipped. ` +
            listOrNone([...inputNames], 'Inputs'),
        );
        return;
      }
      const earlier = byInput.get(mapping.to) ?? [];
      // In the same playlist step (or in every step), the later mapping wins. A later
      // mapping for some steps over an earlier one for every step is no clash: it takes over in its steps.
      const clash = [...earlier].reverse().find((e) => shareAStep(e.mapping, mapping) && !(stepsOf(e.mapping) === null && stepsOf(mapping) !== null));
      if (clash) {
        warnOnce(`Mappings ${clash.index + 1} and ${index + 1} both drive '${mapping.to}': mapping ${index + 1} wins.`);
      }
      byInput.set(mapping.to, [...earlier, { index, mapping }]);
    });
    const mapped: Drive[] = [...byInput.values()]
      .flat()
      .sort((a, b) => a.index - b.index)
      .map(({ mapping }) => ({ mapping, key: mapping.to }));
    // Background sounds: under the mappings, so a mapping for the same input and step takes over.
    const background: Drive[] = [];
    const held = new Map<string, number>();
    backgroundOf(s).forEach((b, index) => {
      if (b.enabled === false) return;
      if (!inputNames.has(b.to)) {
        warnOnce(
          `Background ${index + 1} plays '${b.to}', but ${instrument.label} has no input with that name, so it is skipped. ` +
            listOrNone([...inputNames], 'Inputs'),
        );
        return;
      }
      const earlier = held.get(b.to);
      if (earlier !== undefined && shareAStep(backgroundOf(s)[earlier]!, b)) {
        warnOnce(`Backgrounds ${earlier + 1} and ${index + 1} both play '${b.to}': background ${index + 1} wins.`);
      }
      held.set(b.to, index);
      background.push({ background: b, key: b.to });
    });
    const drives = [...background, ...mapped];
    const events = s.events.filter((e, index) => {
      if (e.enabled === false) return false;
      if (triggerNames.has(e.to)) return true;
      warnOnce(
        `Event mapping ${index + 1} fires '${e.to}', but ${instrument.label} has no trigger with that name, so it is skipped. ` +
          listOrNone([...triggerNames], 'Triggers'),
      );
      return false;
    });
    return { drives, driven: new Set([...byInput.keys(), ...held.keys()]), events };
  }

  /** The mapping that sets each input now: the last one that plays in the playlist step playing (any, without a playlist). */
  function activeDrives(playlist: PlaylistInfo | null): Map<string, Drive> {
    const active = new Map<string, Drive>();
    for (const d of plan.drives) if (playsInStep(stepped(d), playlist)) active.set(toOf(d), d);
    return active;
  }

  /** Inputs to fade out: their signal is lost, or nothing of theirs plays in the playlist step playing. A background needs no signal. */
  function quietNow(active: Map<string, Drive>): Set<string> {
    const quiet = new Set<string>();
    for (const to of plan.driven) {
      const d = active.get(to);
      if (!d || (d.mapping && bio.lost(sourceOf(d.mapping.from)) !== null)) quiet.add(to);
    }
    return quiet;
  }

  /** Background sounds playing now go to their volume (they need no frame). */
  function holdBackground(active: Map<string, Drive>, quiet: Set<string>, at: number): void {
    for (const [to, d] of active) {
      if (!d.background || quiet.has(to)) continue;
      smoothed.set(d.key, d.background.volume);
      instrument.set(to, d.background.volume, at);
    }
  }

  /** Tell the instrument which inputs lost or got back their signal. Call after set(). */
  function applyLost(lost: Set<string>, at: number): void {
    for (const to of lost) {
      if (lostInputs.has(to)) continue;
      lostInputs.add(to);
      instrument.setLost(to, true, at);
    }
    for (const to of [...lostInputs]) {
      if (lost.has(to)) continue;
      lostInputs.delete(to);
      instrument.setLost(to, false, at);
    }
  }

  function tick(): void {
    try {
      const t = bio.clock();
      const dt = lastTime === null ? 0 : Math.min(Math.max(t - lastTime, 0), 1);
      lastTime = t;
      const at = audioNow();
      const active = activeDrives(playlistOfFrame(bio.frame?.raw));
      const quiet = quietNow(active);
      holdBackground(active, quiet, at);
      for (const d of plan.drives) {
        const { mapping, key } = d;
        if (!mapping) continue;
        if (bio.lost(sourceOf(mapping.from)) !== null) continue; // hold the last value (and the average) while the signal is lost
        const n = bio.n(mapping.from);
        const ofInput = averages.get(key) ?? new Map<string, number>();
        averages.set(key, ofInput);
        const before = ofInput.get(mapping.from);
        const avg = before === undefined || !Number.isFinite(before) ? n : glide(before, n, CONTRAST_AVERAGE, dt);
        ofInput.set(mapping.from, avg);
        // Out of its playlist step (or another mapping's step): the average follows, the sound holds and fades.
        if (active.get(mapping.to) !== d || quiet.has(mapping.to)) continue;
        const target = mapValue(mapping, contrastValue(n, avg, mapping.contrast));
        const previous = smoothed.get(key);
        const value = previous === undefined ? target : glide(previous, target, mapping.smoothing ?? 0, dt);
        smoothed.set(key, value);
        instrument.set(mapping.to, value, at);
      }
      applyLost(quiet, at);
    } catch (err) {
      report(err);
    }
  }

  function onStatus(): void {
    try {
      const active = activeDrives(playlistOfFrame(bio.frame?.raw));
      const quiet = quietNow(active);
      const at = audioNow();
      holdBackground(active, quiet, at);
      applyLost(quiet, at);
    } catch (err) {
      report(err);
    }
  }

  function subscribeEvents(): void {
    for (const off of eventSubs) off();
    eventSubs = plan.events.map((e) => {
      const fire = (time: number, raw: number) => {
        // Not in the playlist step playing: this event's sound waits for its steps.
        if (!playsInStep(e, playlistOfFrame(bio.frame?.raw))) return;
        try {
          const strength = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1) : 1;
          instrument.trigger(e.to, toAudio(time), strength);
        } catch (err) {
          report(err);
        }
      };
      // A signal in `from`: the trigger fires each time it crosses the level.
      const cross = crossOf(e);
      if (cross) {
        const { signal, ...options } = cross;
        return bio.onCross(signal, options, (event) => fire(event.time, 1));
      }
      return bio.on(e.from as EventName, (event) => fire(event.time, e.from === 'heartbeat' ? (event as HeartbeatEvent).strength : 1));
    });
  }

  /** Give the Scene to an instrument that reads it (Layers), then read its inputs and triggers. */
  function readInstrument(next: Scene): void {
    try {
      const pending = instrument.applyScene?.(next);
      if (pending) pending.catch(report);
    } catch (err) {
      report(err);
    }
    inputNames = new Set(instrument.inputs.map((i) => i.name));
    triggerNames = new Set(instrument.triggers.map((t) => t.name));
    defaults = new Map(instrument.inputs.map((i) => [i.name, i.default]));
    // Inputs that are gone (a removed layer) are the instrument's to clean up.
    for (const to of [...lostInputs]) if (!inputNames.has(to)) lostInputs.delete(to);
    for (const key of [...smoothed.keys()]) if (!inputNames.has(key)) smoothed.delete(key);
    for (const key of [...averages.keys()]) if (!inputNames.has(key)) averages.delete(key);
  }

  /** Swap to a new plan; inputs that lose their mapping go back to default and un-fade. */
  function apply(next: Scene, first = false): void {
    const previous = plan;
    readInstrument(next);
    plan = makePlan(next);
    const at = audioNow();
    for (const input of instrument.inputs) {
      if (plan.driven.has(input.name)) continue;
      if (first || previous.driven.has(input.name)) instrument.set(input.name, defaults.get(input.name)!, at);
      if (lostInputs.delete(input.name)) instrument.setLost(input.name, false, at);
      smoothed.delete(input.name);
      averages.delete(input.name);
    }
    subscribeEvents();
    onScene?.(next);
    if (bio.frame) tick();
    else onStatus();
  }

  apply(scene, true);
  const offFrame = bio.onFrame(tick);
  const offStatus = bio.onStatus(onStatus);

  return {
    get scene() {
      return scene;
    },
    update(next: Scene) {
      const parsed = check(next);
      scene = parsed;
      if (!stopped) apply(parsed);
    },
    stop() {
      if (stopped) return;
      stopped = true;
      offFrame();
      offStatus();
      for (const off of eventSubs) off();
      eventSubs = [];
      // Leave the instrument as we found it: nothing stays faded out by us.
      const at = audioNow();
      for (const to of lostInputs) instrument.setLost(to, false, at);
      lostInputs.clear();
    },
  };
}
