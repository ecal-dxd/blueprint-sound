// The visualizer, right of the Scene: one lane per mapping over the last ten
// seconds (newest on the right), and the sound at the bottom.
//
// Two marks only, in the light identity: a dark line is the body, yellow is
// sound (the same yellow as the level behind each mapping's name on the left).
// A signal lane draws the body as a line, what the sound gets as a yellow area,
// and the part of the signal used as a light grey band. An event lane draws a
// dark tick at each event, yellow while it sounds. A crossing lane draws its
// signal as a line, its level as a faint line across, and a yellow mark each
// time the signal crossed it (each time the sound played). The sound lane is the
// instrument's spectrum, before the volume, as one yellow shape. Muted
// mappings and lost signals turn grey and say so.
import type { Bio, EventMapping, EventName, ReadableName } from 'blueprint-sound';
import { crossOf, playlistOf, playsInStep } from 'blueprint-sound';
import { CrossWatch } from '../crossing.js';
import { SentPreview } from '../outside.js';
import { sourceOf } from '../../ui/signals.js';
import { BODY_EVENTS, itemName, type Item } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { soundLabels } from './labels.js';

const SECONDS = 10;
const RATE = 30;
const SAMPLES = SECONDS * RATE;
const TICK = 1000 / RATE;

const PAD = 16;
const GAP = 8;
const LABEL = 30;
const RADIUS = 12; // --radius-md
const SIGNAL_H = 96;
const EVENT_H = 64;
const SOUND_H = 104;
const BARS = 64;
/** How long an event tick stays yellow, in seconds. */
const FRESH = 0.7;

interface Trace {
  raw: Float32Array;
  sent: Float32Array;
  head: number;
}

interface Colors {
  text: string;
  soft: string;
  faint: string;
  lane: string;
  band: string;
  level: string;
  off: string;
}

export interface Visualizer {
  /** Mapping names changed (an instrument loaded): draw them again. */
  refresh(): void;
}

export function mountVisualizer(player: SimplePlayer, canvas: HTMLCanvasElement, empty: HTMLElement): Visualizer {
  const ctx = canvas.getContext('2d');
  const traces = new Map<string, Trace>();
  const fired = new Map<EventName, number[]>();
  /** Crossings: when each crossing mapping fired (performance.now() ms), found on the sampled signal. */
  const crossed = new Map<string, number[]>();
  const watch = new CrossWatch();
  let names = new Map<string, string>();
  const colors = readColors();
  let width = 0;
  let height = 0;
  let dpr = 1;
  let lastSample = 0;
  let lastDraw = 0;
  let spectrum: Uint8Array<ArrayBuffer> | null = null;

  function refresh() {
    const labels = soundLabels(player);
    names = new Map(player.items.map((i) => [i.id, itemName(i, labels)]));
    for (const id of [...traces.keys()]) if (!player.items.some((i) => i.id === id)) traces.delete(id);
    for (const id of [...crossed.keys()]) if (!player.items.some((i) => i.id === id)) crossed.delete(id);
    watch.keep(player.items.map((i) => i.id));
    empty.hidden = player.items.length > 0;
    canvas.hidden = !player.items.length;
    resize();
  }

  function lanesHeight(items: readonly Item[]): number {
    if (!items.length) return 0;
    return items.reduce((sum, i) => sum + (tall(i) ? SIGNAL_H : EVENT_H) + GAP, 0) + SOUND_H;
  }

  function resize() {
    const w = Math.round(canvas.parentElement?.clientWidth ?? canvas.clientWidth);
    const hgt = lanesHeight(player.items);
    const r = Math.min(2, globalThis.devicePixelRatio || 1);
    if (w === width && hgt === height && r === dpr) return;
    width = w;
    height = hgt;
    dpr = r;
    canvas.style.height = `${hgt}px`;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(hgt * dpr));
  }
  new ResizeObserver(resize).observe(canvas.parentElement ?? canvas);

  // ------------------------------------------------------------- events

  let offEvents: (() => void)[] = [];
  const subscribe = () => {
    offEvents.forEach((off) => off());
    const bio = player.bio;
    offEvents = BODY_EVENTS.map(({ name }) =>
      bio.on(name, (ev) => {
        // Events can be scheduled a little ahead (heartbeats): draw them when they sound.
        const at = performance.now() + Math.max(0, (ev.time - bio.clock()) * 1000);
        const list = fired.get(name) ?? [];
        list.push(at);
        fired.set(name, list);
      }),
    );
  };
  subscribe();
  player.on('bio', subscribe);

  // ------------------------------------------------------------- sampling

  const sent = new SentPreview();

  function traceOf(id: string): Trace {
    let t = traces.get(id);
    if (!t) {
      t = { raw: new Float32Array(SAMPLES).fill(Number.NaN), sent: new Float32Array(SAMPLES).fill(Number.NaN), head: 0 };
      traces.set(id, t);
    }
    return t;
  }

  function sample(bio: Bio, at: number) {
    for (const item of player.items) {
      if (item.kind === 'event') {
        // A crossing: record its signal, and the moments it crossed.
        const cross = crossOf(item.mapping);
        if (!cross) continue;
        const t = traceOf(item.id);
        const raw = bio.frame ? bio.n(cross.signal) : Number.NaN;
        t.raw[t.head] = raw;
        t.head = (t.head + 1) % SAMPLES;
        const live = bio.lost(sourceOf(cross.signal)) ? Number.NaN : raw;
        if (watch.step(item.id, item.mapping, live)) {
          const list = crossed.get(item.id) ?? [];
          list.push(at);
          crossed.set(item.id, list);
        }
        continue;
      }
      if (item.kind === 'background') continue; // no data to record
      const t = traceOf(item.id);
      const raw = bio.frame ? bio.n(item.mapping.from) : Number.NaN;
      t.raw[t.head] = raw;
      // Not in the playlist step playing: its sound is faded out, nothing is sent.
      t.sent[t.head] = playsInStep(item.mapping, playlistOf(bio)) ? sent.value(item.id, raw, item.mapping) : 0;
      t.head = (t.head + 1) % SAMPLES;
    }
  }

  // ------------------------------------------------------------- drawing

  function roundRect(x: number, y: number, w: number, hgt: number, r: number) {
    if (!ctx) return;
    ctx.beginPath();
    ctx.roundRect(x, y, w, hgt, r);
  }

  function label(text: string, x: number, y: number, color: string, align: CanvasTextAlign = 'left') {
    if (!ctx) return;
    ctx.font = '400 13px Inter, system-ui, sans-serif';
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  /** A white lane with its name on the left and, maybe, a word on the right. */
  function lane(y: number, hgt: number, name: string, grey: boolean, right = '') {
    if (!ctx) return;
    roundRect(0, y, width, hgt, RADIUS);
    ctx.fillStyle = colors.lane;
    ctx.fill();
    label(name, PAD, y + LABEL / 2 + 2, grey ? colors.faint : colors.text);
    if (right) label(right, width - PAD, y + LABEL / 2 + 2, colors.soft, 'right');
  }

  /** The word on a lane's right when it is silent: muted, signal lost, or not in this playlist step. */
  function silentTag(item: Item, lost: boolean, offStep: boolean): string {
    return !item.on ? 'muted' : lost ? 'signal lost' : offStep ? 'other step' : '';
  }

  function signalLane(item: Extract<Item, { kind: 'signal' }>, y: number, lost: boolean, offStep: boolean) {
    if (!ctx) return;
    const t = traces.get(item.id);
    const grey = !item.on || lost || offStep;
    const x0 = PAD;
    const w = width - PAD * 2;
    const top = y + LABEL;
    const plotH = SIGNAL_H - LABEL - PAD;
    const yOf = (v: number) => top + (1 - Math.min(1, Math.max(0, v))) * plotH;

    const sentNow = t ? t.sent[(t.head + SAMPLES - 1) % SAMPLES]! : Number.NaN;
    const tag = silentTag(item, lost, offStep) || (Number.isFinite(sentNow) ? `${Math.round(Math.min(1, Math.max(0, sentNow)) * 100)}%` : '');
    lane(y, SIGNAL_H, names.get(item.id) ?? '', grey, tag);

    // The part of the signal used: a light band across the lane.
    const [lo, hi] = item.mapping.inRange ?? [0, 1];
    if (lo > 0 || hi < 1) {
      ctx.fillStyle = colors.band;
      ctx.fillRect(x0, yOf(hi), w, Math.max(1, yOf(lo) - yOf(hi)));
    }
    if (!t) return;

    const xOf = (k: number) => x0 + (k / (SAMPLES - 1)) * w;
    const trace = (values: Float32Array, close: boolean) => {
      ctx.beginPath();
      let drawing = false;
      let first = -1;
      let last = -1;
      for (let k = 0; k < SAMPLES; k++) {
        const v = values[(t.head + k) % SAMPLES]!;
        if (!Number.isFinite(v)) {
          drawing = false;
          continue;
        }
        if (first < 0) first = k;
        last = k;
        if (drawing) ctx.lineTo(xOf(k), yOf(v));
        else ctx.moveTo(xOf(k), yOf(v));
        drawing = true;
      }
      if (close && first >= 0) {
        ctx.lineTo(xOf(last), top + plotH);
        ctx.lineTo(xOf(first), top + plotH);
        ctx.closePath();
      }
      return first >= 0;
    };

    // What the sound gets: a yellow area.
    if (trace(t.sent, true)) {
      ctx.fillStyle = grey ? colors.off : colors.level;
      ctx.fill();
    }

    // The body itself: a dark line, and a dot where it is now.
    if (trace(t.raw, false)) {
      ctx.lineWidth = 1.75;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = grey ? colors.faint : colors.text;
      ctx.stroke();
    }
    const rawNow = t.raw[(t.head + SAMPLES - 1) % SAMPLES]!;
    if (Number.isFinite(rawNow)) {
      ctx.beginPath();
      ctx.arc(xOf(SAMPLES - 1), yOf(rawNow), 3.5, 0, Math.PI * 2);
      ctx.fillStyle = grey ? colors.faint : colors.text;
      ctx.fill();
    }
  }

  /** A crossing: its signal, the level across, a yellow mark each time it crossed. */
  function crossLane(item: Extract<Item, { kind: 'event' }>, y: number, now: number, lost: boolean, offStep: boolean) {
    if (!ctx) return;
    const cross = crossOf(item.mapping);
    if (!cross) return;
    const t = traces.get(item.id);
    const grey = !item.on || lost || offStep;
    const x0 = PAD;
    const w = width - PAD * 2;
    const top = y + LABEL;
    const plotH = SIGNAL_H - LABEL - PAD;
    const yOf = (v: number) => top + (1 - Math.min(1, Math.max(0, v))) * plotH;
    lane(y, SIGNAL_H, names.get(item.id) ?? '', grey, silentTag(item, lost, offStep));

    // Each time it crossed: a yellow mark, bright while it sounds.
    for (const at of crossed.get(item.id) ?? []) {
      const age = (now - at) / 1000;
      if (age < 0 || age > SECONDS) continue;
      const x = x0 + (1 - age / SECONDS) * w;
      ctx.globalAlpha = item.on && !offStep && age < FRESH ? 1 : 0.55;
      roundRect(x - 6, top, 12, plotH, 6);
      ctx.fillStyle = grey ? colors.off : colors.level;
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // The level: a faint line across (the lane's name says its value).
    const ly = yOf(cross.level);
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = colors.text;
    ctx.fillRect(x0, Math.round(ly) - 0.5, w, 1);
    ctx.globalAlpha = 1;

    if (!t) return;
    const xOf = (k: number) => x0 + (k / (SAMPLES - 1)) * w;
    ctx.beginPath();
    let drawing = false;
    for (let k = 0; k < SAMPLES; k++) {
      const v = t.raw[(t.head + k) % SAMPLES]!;
      if (!Number.isFinite(v)) {
        drawing = false;
        continue;
      }
      if (drawing) ctx.lineTo(xOf(k), yOf(v));
      else ctx.moveTo(xOf(k), yOf(v));
      drawing = true;
    }
    ctx.lineWidth = 1.75;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = grey ? colors.faint : colors.text;
    ctx.stroke();
    const rawNow = t.raw[(t.head + SAMPLES - 1) % SAMPLES]!;
    if (Number.isFinite(rawNow)) {
      ctx.beginPath();
      ctx.arc(xOf(SAMPLES - 1), yOf(rawNow), 3.5, 0, Math.PI * 2);
      ctx.fillStyle = grey ? colors.faint : colors.text;
      ctx.fill();
    }
  }

  function eventLane(item: Extract<Item, { kind: 'event' }>, y: number, now: number, offStep: boolean) {
    if (!ctx) return;
    const x0 = PAD;
    const w = width - PAD * 2;
    const top = y + LABEL;
    const plotH = EVENT_H - LABEL - PAD;
    // Muted, or not in this playlist step: the moments show, grey, and nothing sounds.
    const plays = item.on && !offStep;
    lane(y, EVENT_H, names.get(item.id) ?? '', !plays, silentTag(item, false, offStep));

    const times = fired.get(item.mapping.from as EventName) ?? [];
    for (const at of times) {
      const age = (now - at) / 1000;
      if (age < 0 || age > SECONDS) continue;
      const x = x0 + (1 - age / SECONDS) * w;
      // While it sounds, a yellow mark behind the tick, like the flash on the left.
      if (plays && age < FRESH) {
        ctx.globalAlpha = 1 - age / FRESH;
        roundRect(x - 6, top, 12, plotH, 6);
        ctx.fillStyle = colors.level;
        ctx.fill();
      }
      ctx.globalAlpha = 0.25 + 0.75 * (1 - age / SECONDS);
      roundRect(x - 1.25, top, 2.5, plotH, 1.25);
      ctx.fillStyle = plays ? colors.text : colors.faint;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  /** A background: no data, a yellow bar as long as its volume while it plays. */
  function backgroundLane(item: Extract<Item, { kind: 'background' }>, y: number, offStep: boolean) {
    if (!ctx) return;
    const plays = item.on && !offStep;
    const volume = Math.min(1, Math.max(0, item.mapping.volume));
    lane(y, EVENT_H, names.get(item.id) ?? '', !plays, silentTag(item, false, offStep) || `${Math.round(volume * 100)}%`);
    const x0 = PAD;
    const w = width - PAD * 2;
    const top = y + LABEL;
    const plotH = EVENT_H - LABEL - PAD;
    const barH = Math.min(8, plotH);
    roundRect(x0, top + (plotH - barH) / 2, Math.max(barH, w * volume), barH, barH / 2);
    ctx.fillStyle = plays ? colors.level : colors.off;
    ctx.fill();
  }

  function soundLane(y: number) {
    if (!ctx) return;
    const x0 = PAD;
    const w = width - PAD * 2;
    const top = y + LABEL;
    const plotH = SOUND_H - LABEL - PAD;
    const bottom = top + plotH;

    const analyser = player.analyser;
    const running = player.audio?.ctx.state === 'running';
    let loudest = 0;
    const points: [number, number][] = [];
    if (analyser && running) {
      if (!spectrum || spectrum.length !== analyser.frequencyBinCount) spectrum = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(spectrum);
      const binHz = analyser.context.sampleRate / analyser.fftSize;
      for (let b = 0; b < BARS; b++) {
        // 40 Hz to 12 kHz, spaced like we hear (logarithmic).
        const f0 = 40 * Math.pow(300, b / BARS);
        const f1 = 40 * Math.pow(300, (b + 1) / BARS);
        let v = 0;
        for (let k = Math.floor(f0 / binHz); k <= Math.ceil(f1 / binHz) && k < spectrum.length; k++) v = Math.max(v, spectrum[k]!);
        loudest = Math.max(loudest, v);
        points.push([x0 + ((b + 0.5) / BARS) * w, bottom - (v / 255) * plotH]);
      }
    }
    const quiet = !running ? 'Tap anywhere to start the sound' : loudest < 8 ? 'Silent' : '';
    lane(y, SOUND_H, 'Sound', false, quiet);
    if (quiet || !points.length) return;

    // One smooth yellow shape, its top edge a dark line.
    const edge = () => {
      ctx.moveTo(x0, bottom);
      ctx.lineTo(points[0]![0], points[0]![1]);
      for (let i = 1; i < points.length; i++) {
        const [px, py] = points[i - 1]!;
        const [qx, qy] = points[i]!;
        ctx.quadraticCurveTo(px, py, (px + qx) / 2, (py + qy) / 2);
      }
      const [lx, ly] = points[points.length - 1]!;
      ctx.lineTo(lx, ly);
      ctx.lineTo(x0 + w, bottom);
    };
    ctx.beginPath();
    edge();
    ctx.closePath();
    ctx.fillStyle = colors.level;
    ctx.fill();
    ctx.beginPath();
    edge();
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = colors.text;
    ctx.stroke();
  }

  function draw(now: number) {
    requestAnimationFrame(draw);
    if (!canvas.isConnected || canvas.hidden || !canvas.clientWidth || !ctx) return;
    const bio = player.bio;

    // Sample at a steady rate, whatever the screen's frame rate.
    if (now - lastSample > 1000) lastSample = now - TICK;
    while (now - lastSample >= TICK) {
      lastSample += TICK;
      sample(bio, lastSample);
    }
    if (now - lastDraw < TICK) return;
    lastDraw = now;

    for (const [name, list] of fired) {
      const keep = list.filter((at) => now - at < SECONDS * 1000);
      fired.set(name, keep);
    }
    for (const [id, list] of crossed) crossed.set(id, list.filter((at) => now - at < SECONDS * 1000));

    resize();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    let y = 0;
    const playing = playlistOf(bio);
    for (const item of player.items) {
      const offStep = !playsInStep(item.mapping, playing);
      if (item.kind === 'signal') {
        signalLane(item, y, !!bio.lost(sourceOf(item.mapping.from as ReadableName)), offStep);
        y += SIGNAL_H + GAP;
      } else if (item.kind === 'background') {
        backgroundLane(item, y, offStep);
        y += EVENT_H + GAP;
      } else if (tall(item)) {
        const signal = crossOf(item.mapping)!.signal;
        crossLane(item, y, now, !!bio.lost(sourceOf(signal)), offStep);
        y += SIGNAL_H + GAP;
      } else {
        eventLane(item, y, now, offStep);
        y += EVENT_H + GAP;
      }
    }
    soundLane(y);
  }

  player.on('items', ({ structural }) => {
    if (structural) refresh();
  });
  player.on('instrument', refresh);
  refresh();
  requestAnimationFrame(draw);
  return { refresh };
}

/** Signals and crossings get a tall lane (a trace); events a short one (ticks). */
function tall(item: Item): boolean {
  return item.kind === 'signal' || (item.kind === 'event' && crossOf(item.mapping) !== null);
}

/** The light identity's colours, read from tokens.css. */
function readColors(): Colors {
  // The visualizer sits on a grey tile, so its lanes are white.
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    text: v('--text', '#181d25'),
    soft: v('--text-soft', '#606e80'),
    faint: v('--text-faint', '#9aa4b0'),
    lane: v('--surface-raised', '#ffffff'),
    band: v('--surface', '#f2f3f6'),
    level: v('--level', '#ffe36e'),
    off: v('--surface-2', '#e8ebef'),
  };
}
