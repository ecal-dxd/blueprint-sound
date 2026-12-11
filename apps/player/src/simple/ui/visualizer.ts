// The visualizer, right of the Scene: one lane per mapping over the last ten
// seconds (newest on the right), and the sound at the bottom.
//
// A signal lane draws the body (thin line), the part of the signal used (a
// band) and what the sound gets (thick line). An event lane draws a tick at
// each event. The sound lane is the instrument's spectrum, before the volume.
// Muted mappings are drawn grey; a lost signal too, and says so.
import type { Bio, EventName, ReadableName } from 'blueprint-sound';
import { mapValue } from '../../logic/mapping-preview.js';
import { sourceOf } from '../../ui/signals.js';
import { BODY_EVENTS, familyOf, itemName, type Family, type Item } from '../items.js';
import type { SimplePlayer } from '../simple-player.js';
import { soundLabels } from './labels.js';

const SECONDS = 10;
const RATE = 30;
const SAMPLES = SECONDS * RATE;
const TICK = 1000 / RATE;

const PAD = 14;
const GAP = 8;
const LABEL = 22;
const SIGNAL_H = 74;
const EVENT_H = 50;
const SOUND_H = 92;
const BARS = 56;

interface Trace {
  raw: Float32Array;
  sent: Float32Array;
  head: number;
}

interface Colors {
  text: string;
  muted: string;
  lane: string;
  band: string;
  grey: string;
  sound: string;
  stroke: Record<Family, string>;
  fill: Record<Family, string>;
}

export interface Visualizer {
  /** Mapping names changed (an instrument loaded): draw them again. */
  refresh(): void;
}

export function mountVisualizer(player: SimplePlayer, canvas: HTMLCanvasElement, empty: HTMLElement): Visualizer {
  const ctx = canvas.getContext('2d');
  const traces = new Map<string, Trace>();
  const fired = new Map<EventName, number[]>();
  let names = new Map<string, string>();
  let colors = readColors();
  let width = 0;
  let height = 0;
  let dpr = 1;
  let lastSample = 0;
  let lastDraw = 0;
  let spectrum: Uint8Array<ArrayBuffer> | null = null;

  const dark = matchMedia('(prefers-color-scheme: dark)');
  dark.addEventListener('change', () => {
    colors = readColors();
  });

  function refresh() {
    const labels = soundLabels(player);
    names = new Map(player.items.map((i) => [i.id, itemName(i, labels)]));
    for (const id of [...traces.keys()]) if (!player.items.some((i) => i.id === id)) traces.delete(id);
    empty.hidden = player.items.length > 0;
    canvas.hidden = !player.items.length;
    resize();
  }

  function lanesHeight(items: readonly Item[]): number {
    if (!items.length) return 0;
    return items.reduce((sum, i) => sum + (i.kind === 'signal' ? SIGNAL_H : EVENT_H) + GAP, 0) + SOUND_H;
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

  function sample(bio: Bio) {
    for (const item of player.items) {
      if (item.kind !== 'signal') continue;
      let t = traces.get(item.id);
      if (!t) {
        t = { raw: new Float32Array(SAMPLES).fill(Number.NaN), sent: new Float32Array(SAMPLES).fill(Number.NaN), head: 0 };
        traces.set(item.id, t);
      }
      const raw = bio.frame ? bio.n(item.mapping.from) : Number.NaN;
      t.raw[t.head] = raw;
      t.sent[t.head] = mapValue(raw, item.mapping);
      t.head = (t.head + 1) % SAMPLES;
    }
  }

  // ------------------------------------------------------------- drawing

  function roundRect(x: number, y: number, w: number, hgt: number, r: number) {
    if (!ctx) return;
    ctx.beginPath();
    ctx.roundRect(x, y, w, hgt, r);
  }

  function label(text: string, x: number, y: number, color: string, align: CanvasTextAlign = 'left', weight = 600) {
    if (!ctx) return;
    ctx.font = `${weight} 12.5px Inter, system-ui, sans-serif`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  }

  function signalLane(item: Extract<Item, { kind: 'signal' }>, y: number, lost: boolean) {
    if (!ctx) return;
    const t = traces.get(item.id);
    const family = familyOf(item.mapping.from);
    const grey = !item.on || lost;
    const stroke = grey ? colors.grey : colors.stroke[family];
    const x0 = PAD;
    const w = width - PAD * 2;
    const top = y + LABEL + 4;
    const plotH = SIGNAL_H - LABEL - 12;
    const yOf = (v: number) => top + (1 - Math.min(1, Math.max(0, v))) * plotH;

    roundRect(4, y, width - 8, SIGNAL_H, 14);
    ctx.fillStyle = colors.lane;
    ctx.fill();

    const tag = !item.on ? ' · muted' : lost ? ' · signal lost' : '';
    label(`${names.get(item.id) ?? ''}${tag}`, x0, y + 14, grey ? colors.muted : colors.text);

    // The part of the signal used: a band across the lane.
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

    // What the sound gets: a soft area and a thick line.
    if (trace(t.sent, true) && !grey) {
      ctx.fillStyle = colors.fill[family];
      ctx.fill();
    }
    trace(t.sent, false);
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = stroke;
    ctx.setLineDash(item.on ? [] : [5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);

    // The body itself: a thin line.
    trace(t.raw, false);
    ctx.lineWidth = 1.25;
    ctx.strokeStyle = colors.muted;
    ctx.globalAlpha = 0.7;
    ctx.stroke();
    ctx.globalAlpha = 1;

    const now = t.sent[(t.head + SAMPLES - 1) % SAMPLES]!;
    if (Number.isFinite(now)) label(`${Math.round(Math.min(1, Math.max(0, now)) * 100)}%`, width - PAD, y + 14, grey ? colors.muted : colors.text, 'right', 500);
  }

  function eventLane(item: Extract<Item, { kind: 'event' }>, y: number, now: number) {
    if (!ctx) return;
    const family = familyOf(item.mapping.from);
    const stroke = item.on ? colors.stroke[family] : colors.grey;
    const x0 = PAD;
    const w = width - PAD * 2;
    const top = y + LABEL + 2;
    const plotH = EVENT_H - LABEL - 10;

    roundRect(4, y, width - 8, EVENT_H, 14);
    ctx.fillStyle = colors.lane;
    ctx.fill();
    label(`${names.get(item.id) ?? ''}${item.on ? '' : ' · muted'}`, x0, y + 14, item.on ? colors.text : colors.muted);

    ctx.strokeStyle = colors.band;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0, top + plotH / 2);
    ctx.lineTo(x0 + w, top + plotH / 2);
    ctx.stroke();

    const times = fired.get(item.mapping.from) ?? [];
    ctx.strokeStyle = stroke;
    ctx.lineCap = 'round';
    ctx.lineWidth = 3;
    for (const at of times) {
      const age = (now - at) / 1000;
      if (age < 0 || age > SECONDS) continue;
      const x = x0 + (1 - age / SECONDS) * w;
      ctx.globalAlpha = 0.3 + 0.7 * (1 - age / SECONDS);
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, top + plotH);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.lineCap = 'butt';
  }

  function soundLane(y: number) {
    if (!ctx) return;
    const x0 = PAD;
    const w = width - PAD * 2;
    const top = y + LABEL + 4;
    const plotH = SOUND_H - LABEL - 12;
    roundRect(4, y, width - 8, SOUND_H, 14);
    ctx.fillStyle = colors.lane;
    ctx.fill();
    label('Sound', x0, y + 14, colors.text);

    const analyser = player.analyser;
    const running = player.audio?.ctx.state === 'running';
    let loudest = 0;
    if (analyser && running) {
      if (!spectrum || spectrum.length !== analyser.frequencyBinCount) spectrum = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(spectrum);
      const binHz = analyser.context.sampleRate / analyser.fftSize;
      const gap = 3;
      const barW = Math.max(1, (w - gap * (BARS - 1)) / BARS);
      ctx.fillStyle = colors.sound;
      for (let b = 0; b < BARS; b++) {
        // 40 Hz to 12 kHz, spaced like we hear (logarithmic).
        const f0 = 40 * Math.pow(300, b / BARS);
        const f1 = 40 * Math.pow(300, (b + 1) / BARS);
        let v = 0;
        for (let k = Math.floor(f0 / binHz); k <= Math.ceil(f1 / binHz) && k < spectrum.length; k++) v = Math.max(v, spectrum[k]!);
        loudest = Math.max(loudest, v);
        const bh = Math.max(2, (v / 255) * plotH);
        roundRect(x0 + b * (barW + gap), top + plotH - bh, barW, bh, Math.min(3, barW / 2));
        ctx.fill();
      }
    }
    const quiet = !running ? 'Tap anywhere to start the sound' : loudest < 8 ? 'Silent' : '';
    if (quiet) label(quiet, width - PAD, y + 14, colors.muted, 'right', 500);
  }

  function draw(now: number) {
    requestAnimationFrame(draw);
    if (!canvas.isConnected || canvas.hidden || !canvas.clientWidth || !ctx) return;
    const bio = player.bio;

    // Sample at a steady rate, whatever the screen's frame rate.
    if (now - lastSample > 1000) lastSample = now - TICK;
    while (now - lastSample >= TICK) {
      sample(bio);
      lastSample += TICK;
    }
    if (now - lastDraw < TICK) return;
    lastDraw = now;

    for (const [name, list] of fired) {
      const keep = list.filter((at) => now - at < SECONDS * 1000);
      fired.set(name, keep);
    }

    resize();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    let y = 0;
    for (const item of player.items) {
      if (item.kind === 'signal') {
        signalLane(item, y, !!bio.lost(sourceOf(item.mapping.from as ReadableName)));
        y += SIGNAL_H + GAP;
      } else {
        eventLane(item, y, now);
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

/** The style chart's colours, for this light or dark page. */
function readColors(): Colors {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const text = v('--text', '#181d25');
  const muted = v('--muted', '#606e80');
  const primary = v('--primary', '#3765f6');
  const mint = v('--mint', '#70fc8e');
  const cobalt = v('--cobalt', '#3765f6');
  const slate = v('--slate', '#606e80');
  const mist = v('--mist', '#c3ced7');
  return {
    text,
    muted,
    lane: dark ? 'rgba(255, 255, 255, 0.05)' : 'rgba(242, 243, 246, 0.9)',
    band: dark ? 'rgba(195, 206, 215, 0.1)' : 'rgba(195, 206, 215, 0.35)',
    grey: dark ? 'rgba(195, 206, 215, 0.45)' : 'rgba(96, 110, 128, 0.55)',
    sound: primary,
    stroke: {
      // Mint is too light for a thin line on a light page: a deeper mint there.
      breath: dark ? mint : '#56b96e',
      heart: primary,
      brain: text,
      skin: dark ? mist : slate,
      state: dark ? mint : cobalt,
    },
    fill: {
      breath: 'rgba(112, 252, 142, 0.35)',
      heart: dark ? 'rgba(79, 120, 255, 0.22)' : 'rgba(55, 101, 246, 0.14)',
      brain: dark ? 'rgba(242, 243, 246, 0.12)' : 'rgba(24, 29, 37, 0.08)',
      skin: 'rgba(195, 206, 215, 0.4)',
      state: dark ? 'rgba(55, 101, 246, 0.25)' : 'rgba(112, 252, 142, 0.35)',
    },
  };
}
