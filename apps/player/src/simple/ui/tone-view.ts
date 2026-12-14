// "Create a tone": the pictures of the tone being made, and the slider scales.
// The wave is drawn from the very sound that plays (three cycles of it, moving
// as a thick tone beats and a moving tone pulses); the shape shows how an
// event's tone fades in, holds or dies away, and fades out. Both use the light
// identity's two marks: a yellow area (sound) under a thin dark line.
import type { ToneRecipe } from '../layers-kit.js';

// ------------------------------------------------------------- slider scales

/** Fade in: the slider's 0–1 to seconds. 0 is instant, then 10 ms to 4 s. */
export function fadeInSeconds(position: number): number {
  const p = Math.min(1, Math.max(0, position));
  return p <= 0 ? 0 : round(0.01 * Math.pow(400, p));
}

export function fadeInPosition(seconds: number): number {
  return seconds <= 0.01 ? 0 : Math.min(1, Math.log(seconds / 0.01) / Math.log(400));
}

/** Fade out: the slider's 0–1 to seconds, 50 ms to 8 s. */
export function fadeOutSeconds(position: number): number {
  const p = Math.min(1, Math.max(0, position));
  return round(0.05 * Math.pow(160, p));
}

export function fadeOutPosition(seconds: number): number {
  return Math.min(1, Math.max(0, Math.log(Math.max(0.05, seconds) / 0.05) / Math.log(160)));
}

/** Two significant figures, so saved recipes stay short: 0.0132 → 0.013, 1.234 → 1.2. */
function round(seconds: number): number {
  const digits = seconds < 0.1 ? 3 : seconds < 1 ? 2 : 1;
  return Number(seconds.toFixed(digits));
}

/** "Instant", "40 ms", "1.5 s". */
export function secondsText(seconds: number): string {
  if (seconds < 0.005) return 'Instant';
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`;
  return `${Number(seconds.toFixed(1))} s`;
}

/** "As played", "1 higher", "2 lower". */
export function octaveText(octave: number): string {
  if (!octave) return 'As played';
  return `${Math.abs(octave)} ${octave > 0 ? 'higher' : 'lower'}`;
}

/** "40%", or a word at 0 ("Still", "One voice"). */
export function amountText(value: number, zero: string): string {
  return value <= 0 ? zero : `${Math.round(value * 100)}%`;
}

// ------------------------------------------------------------- the shape

/**
 * How loud an event's tone is, 0–1, `t` seconds after it starts, when it is
 * let go after `held` seconds (a tone that holds), without its movement.
 */
export function envelopeAt(recipe: Pick<ToneRecipe, 'fadeIn' | 'fadeOut' | 'holds'>, t: number, held = 1): number {
  if (t < 0) return 0;
  const attack = Math.max(0.002, recipe.fadeIn);
  const rise = t < attack ? t / attack : 1;
  if (!recipe.holds) {
    // Dies away over fadeOut (98 % gone), from the top of the fade in.
    const after = Math.max(0, t - attack);
    return rise * Math.exp((-4 * after) / Math.max(0.03, recipe.fadeOut));
  }
  const off = attack + held;
  if (t <= off) return rise;
  return Math.exp((-4 * (t - off)) / Math.max(0.03, recipe.fadeOut));
}

/** Seconds the shape shows: the fade in, a second held (if it holds) and the fade out. */
export function shapeSeconds(recipe: Pick<ToneRecipe, 'fadeIn' | 'fadeOut' | 'holds'>): number {
  return Math.max(0.6, Math.max(0.002, recipe.fadeIn) + (recipe.holds ? 1 : 0) + recipe.fadeOut * 1.1);
}

// ------------------------------------------------------------- drawing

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

/** A curve as a yellow area down to `base`, under a thin dark line. */
function area(ctx: CanvasRenderingContext2D, points: [number, number][], base: number, c: Colors) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0]![0], base);
  for (const [x, y] of points) ctx.lineTo(x, y);
  ctx.lineTo(points[points.length - 1]![0], base);
  ctx.closePath();
  ctx.globalAlpha = 0.55;
  ctx.fillStyle = c.level;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = c.line;
  ctx.lineWidth = 1.5;
  ctx.lineJoin = 'round';
  ctx.stroke();
}

export interface WaveSource {
  /** The middle loop of the tone (it plays the notes around D4). */
  buffer: AudioBuffer;
  /** Samples in one cycle of the note it was made at. */
  cycle: number;
}

/**
 * Three cycles of the wave, `seconds` into its loop: drawn again each frame,
 * the picture moves as the tone moves. Stereo is drawn as left and right mixed.
 */
export function drawWave(canvas: HTMLCanvasElement, source: WaveSource | null, seconds: number): void {
  const { w, h, ctx } = fit(canvas);
  if (!ctx) return;
  const c = colors(canvas);
  const mid = h / 2;
  ctx.fillStyle = c.track;
  ctx.fillRect(0, Math.round(mid), w, 1);
  if (!source) return;
  const { buffer, cycle } = source;
  const left = buffer.getChannelData(0);
  const right = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : left;
  const length = left.length;
  // Start on a whole cycle, so the wave stands still and only its shape moves.
  const cycles = Math.floor((seconds * buffer.sampleRate) / cycle);
  const start = Math.round(cycles * cycle) % length;
  const span = cycle * 3;
  let peak = 0;
  for (let i = 0; i < length; i += 7) peak = Math.max(peak, Math.abs((left[i]! + right[i]!) / 2));
  const scale = ((h / 2) * 0.86) / Math.max(0.05, peak);
  const points: [number, number][] = [];
  const steps = Math.min(Math.round(w), 600);
  for (let s = 0; s <= steps; s++) {
    const at = start + (s / steps) * span;
    const i = Math.floor(at) % length;
    const j = (i + 1) % length;
    const frac = at - Math.floor(at);
    const v = ((left[i]! + right[i]!) / 2) * (1 - frac) + ((left[j]! + right[j]!) / 2) * frac;
    points.push([(s / steps) * w, mid - v * scale]);
  }
  area(ctx, points, mid, c);
}

/** How loud an event's tone is over time: fade in, hold or die away, fade out, with its pulse. */
export function drawShape(canvas: HTMLCanvasElement, recipe: ToneRecipe): void {
  const { w, h, ctx } = fit(canvas);
  if (!ctx) return;
  const c = colors(canvas);
  const pad = 6;
  const base = h - pad;
  ctx.fillStyle = c.track;
  ctx.fillRect(0, base - 1, w, 1);
  const total = shapeSeconds(recipe);
  const depth = 0.7 * recipe.movement;
  const rate = recipe.movement > 0 ? Math.max(0.5, Math.round((0.5 + 3.5 * recipe.movement * recipe.movement) * 2) / 2) : 0;
  const points: [number, number][] = [];
  const steps = Math.min(Math.round(w), 400);
  for (let s = 0; s <= steps; s++) {
    const t = (s / steps) * total;
    const pulse = rate ? (1 + depth * Math.sin(2 * Math.PI * rate * t)) / (1 + depth) : 1;
    points.push([(s / steps) * w, base - envelopeAt(recipe, t) * pulse * (h - pad * 2)]);
  }
  area(ctx, points, base, c);
}
