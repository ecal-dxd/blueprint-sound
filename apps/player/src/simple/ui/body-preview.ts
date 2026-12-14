// The live view in "New mapping": how a part of the body arrives, before a
// mapping is made from it. Every signal is recorded all the time (the last
// ten seconds, twenty times a second), so the view is already full when the
// window opens. A signal draws as a line over a yellow level; an event as a
// tick each time it happens.
import type { EventName, ReadableName } from 'blueprint-sound';
import { formatValue } from '../../logic/signal-info.js';
import { sourceOf } from '../../ui/signals.js';
import { BODY_EVENTS, BODY_SIGNALS } from '../items.js';
import { crossingsIn, percent, type CrossFields } from '../crossing.js';
import type { SimplePlayer } from '../simple-player.js';

export const SECONDS = 10;
const RATE = 20;
const SAMPLES = SECONDS * RATE;

export interface BodyHistory {
  /** The last ten seconds of a signal (0–1), oldest first. NaN where there was no data. */
  signal(name: ReadableName): Float32Array;
  /** When an event happened in the last ten seconds, in performance.now() ms. */
  events(name: EventName): number[];
}

export function recordBody(player: SimplePlayer): BodyHistory {
  const rings = new Map<ReadableName, Float32Array>(BODY_SIGNALS.map((c) => [c.name, new Float32Array(SAMPLES).fill(Number.NaN)]));
  let head = 0;
  const fired = new Map<EventName, number[]>();

  setInterval(() => {
    const bio = player.bio;
    for (const [name, ring] of rings) {
      const n = bio.frame ? bio.n(name) : Number.NaN;
      ring[head] = Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : Number.NaN;
    }
    head = (head + 1) % SAMPLES;
  }, 1000 / RATE);

  let off: (() => void)[] = [];
  const subscribe = () => {
    off.forEach((o) => o());
    const bio = player.bio;
    off = BODY_EVENTS.map(({ name }) =>
      bio.on(name, (ev) => {
        // Heartbeats can be scheduled a little ahead: count them when they sound.
        const at = performance.now() + Math.max(0, (ev.time - bio.clock()) * 1000);
        const list = (fired.get(name) ?? []).filter((t) => t > performance.now() - SECONDS * 1000);
        list.push(at);
        fired.set(name, list);
      }),
    );
  };
  subscribe();
  player.on('bio', subscribe);

  return {
    signal(name) {
      const ring = rings.get(name);
      const out = new Float32Array(SAMPLES).fill(Number.NaN);
      if (!ring) return out;
      for (let i = 0; i < SAMPLES; i++) out[i] = ring[(head + i) % SAMPLES]!;
      return out;
    },
    events(name) {
      const since = performance.now() - SECONDS * 1000;
      return (fired.get(name) ?? []).filter((t) => t > since);
    },
  };
}

/** "72 BPM", "0.42": the signal now, in its own unit. */
export function nowText(player: SimplePlayer, name: ReadableName): string {
  const bio = player.bio;
  if (!bio.frame) return '';
  const lost = bio.lost(sourceOf(name));
  if (lost) return 'Signal lost';
  return formatValue(name, bio.value(name));
}

/** "About 70 a minute" (short: "70 a minute"), from the last ten seconds. */
export function rateText(times: readonly number[], short = false): string {
  if (!times.length) return short ? 'None' : 'None in the last 10 seconds';
  const perMinute = Math.round((times.length * 60) / SECONDS);
  return short ? `${perMinute} a minute` : `About ${perMinute} a minute`;
}

interface Colors {
  line: string;
  level: string;
  track: string;
}

function colors(el: Element): Colors {
  const css = getComputedStyle(el);
  const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return { line: read('--text', '#181d25'), level: read('--level', '#ffe36e'), track: read('--track', '#d6dce3') };
}

/** Fit the canvas to its box, for sharp lines. Returns its size in CSS pixels. */
function fit(canvas: HTMLCanvasElement): { w: number; h: number; ctx: CanvasRenderingContext2D | null } {
  const w = Math.max(1, Math.round(canvas.clientWidth));
  const h = Math.max(1, Math.round(canvas.clientHeight));
  const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx?.clearRect(0, 0, w, h);
  return { w, h, ctx };
}

/** Space above and below a trace, in CSS pixels: 0 and 1 sit this far from the edges. */
export const TRACE_PAD = 6;

/** The 0–1 value at a height in a trace drawn by drawSignal or drawCross. */
export function valueAtY(canvas: HTMLCanvasElement, y: number): number {
  const h = Math.max(1, canvas.clientHeight);
  return Math.min(1, Math.max(0, 1 - (y - TRACE_PAD) / (h - TRACE_PAD * 2)));
}

/** A signal: a yellow level under a thin dark line, newest on the right. */
export function drawSignal(canvas: HTMLCanvasElement, values: Float32Array): void {
  const { w, h, ctx } = fit(canvas);
  if (!ctx) return;
  const c = colors(canvas);
  const pad = TRACE_PAD;
  const y = (v: number) => pad + (1 - v) * (h - pad * 2);
  const x = (i: number) => (i / (values.length - 1)) * w;
  // The baseline.
  ctx.fillStyle = c.track;
  ctx.fillRect(0, h - pad - 1, w, 1);
  // Runs of data (a gap where there was none).
  let run: [number, number][] = [];
  const runs: [number, number][][] = [];
  values.forEach((v, i) => {
    if (Number.isFinite(v)) run.push([x(i), y(v)]);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  });
  if (run.length) runs.push(run);
  for (const r of runs) {
    if (r.length < 2) continue;
    ctx.beginPath();
    ctx.moveTo(r[0]![0], h - pad);
    for (const [px, py] of r) ctx.lineTo(px, py);
    ctx.lineTo(r[r.length - 1]![0], h - pad);
    ctx.closePath();
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = c.level;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    r.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    ctx.strokeStyle = c.line;
    ctx.lineWidth = 1.5;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  // Where it is now.
  const last = runs.at(-1)?.at(-1);
  if (last && Math.abs(last[0] - w) < 2) {
    ctx.beginPath();
    ctx.arc(w - 4, last[1], 4, 0, Math.PI * 2);
    ctx.fillStyle = c.line;
    ctx.fill();
  }
}

/** An event: a tick each time it happened, newest on the right. A tick glows yellow just after it happens. */
export function drawEvents(canvas: HTMLCanvasElement, times: readonly number[]): void {
  const { w, h, ctx } = fit(canvas);
  if (!ctx) return;
  const c = colors(canvas);
  const now = performance.now();
  const mid = h / 2;
  ctx.fillStyle = c.track;
  ctx.fillRect(0, mid, w, 1);
  for (const t of times) {
    if (t > now) continue;
    const age = (now - t) / 1000;
    const px = w - (age / SECONDS) * w;
    if (age < 0.6) {
      ctx.globalAlpha = 1 - age / 0.6;
      ctx.fillStyle = c.level;
      ctx.fillRect(px - 10, 4, 20, h - 8);
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = c.line;
    ctx.fillRect(px - 1, mid - h * 0.3, 2, h * 0.6);
  }
}

/**
 * A crossing: the signal as a thin dark line, its level as a faint line
 * across with its value, and a yellow mark at each moment the signal crossed
 * (yellow is sound: each mark is a time the sound played). Newest on the right.
 */
export function drawCross(canvas: HTMLCanvasElement, values: Float32Array, cross: CrossFields): void {
  const { w, h, ctx } = fit(canvas);
  if (!ctx) return;
  const c = colors(canvas);
  const pad = TRACE_PAD;
  const y = (v: number) => pad + (1 - v) * (h - pad * 2);
  const x = (i: number) => (i / (values.length - 1)) * w;
  const level = cross.level ?? 0.5;

  // The moments it crossed: yellow bars, brighter when recent.
  for (const { index } of crossingsIn(values, cross)) {
    const age = 1 - index / (values.length - 1);
    ctx.globalAlpha = 0.45 + 0.55 * (1 - age);
    ctx.fillStyle = c.level;
    ctx.beginPath();
    ctx.roundRect(x(index) - 7, 4, 14, h - 8, 7);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // The level: a faint line across, its value at the left.
  ctx.fillStyle = c.line;
  ctx.globalAlpha = 0.3;
  ctx.fillRect(0, Math.round(y(level)) - 0.5, w, 1);
  ctx.globalAlpha = 1;
  ctx.font = '400 12px Inter, system-ui, sans-serif';
  ctx.textBaseline = level > 0.85 ? 'top' : 'bottom';
  ctx.fillStyle = c.line;
  ctx.fillText(percent(level), 4, y(level) + (level > 0.85 ? 4 : -4));

  // The signal: a dark line, and a dot where it is now.
  ctx.beginPath();
  let drawing = false;
  let lastX = -1;
  let lastY = 0;
  values.forEach((v, i) => {
    if (!Number.isFinite(v)) {
      drawing = false;
      return;
    }
    if (drawing) ctx.lineTo(x(i), y(v));
    else ctx.moveTo(x(i), y(v));
    drawing = true;
    lastX = x(i);
    lastY = y(v);
  });
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
  if (lastX >= 0 && Math.abs(lastX - w) < 2) {
    ctx.beginPath();
    ctx.arc(w - 4, lastY, 4, 0, Math.PI * 2);
    ctx.fillStyle = c.line;
    ctx.fill();
  }
}
