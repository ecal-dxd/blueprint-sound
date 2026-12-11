// The Simple view's background: a soft shading that shows the body's mood
// (the four Presets) and adds one small touch for each part of the body the
// Scene tracks:
//
//   breath  a glow that rises and falls with the lungs
//   heart   a ripple on every heartbeat
//   brain   fine contour lines, wider for slow bands, finer for fast ones
//   skin    a light grain, and a flash on each skin burst
//   state   calm lifts a mint light from the top, focus (activation) darkens the edges with cobalt
//
// Plain WebGL 1 at a low resolution, so it stays light on phones. Without
// WebGL the page keeps a still CSS gradient. While a signal is lost the
// shading slows down and fades to grey, like the sound.
import type { Bio, EventName, Unsubscribe } from 'blueprint-sound';
import { FAMILIES, type Family } from './items.js';
import { glide, glideMood, moodOfState, type Mood } from './mood.js';

const VERTEX = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAGMENT = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform float uFlow;
uniform vec4 uMood;
uniform vec4 uW;
uniform float uWState;
uniform float uBreath;
uniform float uBeat;
uniform vec2 uBrain;
uniform float uSkin;
uniform float uBurst;
uniform float uCalm;
uniform float uFocus;
uniform float uLost;
uniform float uDark;

const vec3 GHOST = vec3(0.949, 0.953, 0.965);
const vec3 MIST = vec3(0.765, 0.808, 0.843);
const vec3 MINT = vec3(0.439, 0.988, 0.557);
const vec3 COBALT = vec3(0.216, 0.396, 0.965);
const vec3 OBSIDIAN = vec3(0.094, 0.114, 0.145);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

// Light colours become their dark-theme versions.
vec3 theme(vec3 c, float strength) {
  return mix(c, mix(OBSIDIAN, c, strength), uDark);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / min(uRes.x, uRes.y);

  float scale = dot(uMood, vec4(1.3, 0.8, 1.9, 0.65));
  float n1 = fbm(p * scale + vec2(uFlow, -0.7 * uFlow));
  float n2 = fbm(p * scale * 1.35 - vec2(0.6 * uFlow, uFlow) + 4.0);

  // The mood: each Preset has its own pair of colour fields and contrast.
  vec3 base = mix(GHOST, mix(GHOST, MIST, 0.45), uMood.w);
  vec3 a = MIST * uMood.x + mix(MINT, GHOST, 0.45) * uMood.y + mix(COBALT, GHOST, 0.2) * uMood.z + MIST * uMood.w;
  vec3 b = mix(COBALT, GHOST, 0.62) * uMood.x + mix(MIST, MINT, 0.35) * uMood.y + mix(COBALT, MIST, 0.35) * uMood.z
    + mix(MIST, OBSIDIAN, 0.22) * uMood.w;
  float amount = dot(uMood, vec4(0.55, 0.6, 0.5, 0.5));
  float edge = dot(uMood, vec4(0.35, 0.45, 0.16, 0.5));

  vec3 col = theme(base, 0.0);
  col = mix(col, theme(a, 0.38), smoothstep(0.62 - edge, 0.62 + 0.25 * edge, n1) * amount);
  col = mix(col, theme(b, 0.34), smoothstep(0.66 - edge, 0.7 + 0.2 * edge, n2) * amount * 0.8);

  // Breath: a glow that rises from the bottom as the lungs fill.
  float r = 0.25 + 0.75 * uBreath;
  float glow = smoothstep(r, r - 0.6, length(p - vec2(0.0, -0.95)));
  col = mix(col, theme(mix(MINT, GHOST, 0.4), 0.3), glow * 0.42 * uW.x);

  // Heart: a ripple from the middle on every beat.
  float ring = exp(-pow((length(p) - uBeat * 0.75) * 7.0, 2.0)) * exp(-uBeat * 2.2);
  col = mix(col, theme(mix(COBALT, GHOST, 0.4), 0.45), ring * 0.35 * uW.y);

  // Brain: contour lines, wide for slow bands, fine for fast ones.
  float lines = 1.0 - smoothstep(0.0, 0.07, abs(fract(n1 * mix(4.0, 16.0, uBrain.y)) - 0.5));
  col = mix(col, theme(mix(COBALT, GHOST, 0.25), 0.5), lines * (0.06 + 0.14 * uBrain.x) * uW.z);

  // Skin: a light grain that grows with skin bursts, and a flash at each burst.
  float grain = hash(floor(gl_FragCoord.xy) + floor(uTime * 10.0)) - 0.5;
  float flash = exp(-uBurst * 1.4);
  col += grain * (0.025 + 0.07 * uSkin + 0.08 * flash) * uW.w;
  col = mix(col, theme(mix(MINT, GHOST, 0.3), 0.35), flash * 0.22 * uW.w * smoothstep(1.2, 0.0, length(p)));

  // State: calm lifts a mint light from the top, focus (activation) tints the edges cobalt.
  col = mix(col, theme(mix(MINT, GHOST, 0.5), 0.3), smoothstep(-0.3, 1.0, p.y) * uCalm * 0.32 * uWState);
  col = mix(col, theme(mix(COBALT, GHOST, 0.5), 0.45), smoothstep(0.55, 1.45, length(p)) * uFocus * 0.28 * uWState);

  // Signal lost: towards a still grey.
  float grey = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(col, vec3(grey), uLost * 0.75);

  gl_FragColor = vec4(col, 1.0);
}
`;

/** How fast the shading drifts in each mood (baseline, meditation, stress, drowsiness). */
const MOOD_SPEED: Mood = [0.05, 0.025, 0.11, 0.015];

/** Pixels on the longer side. The shading is soft, so it is drawn small and scaled up. */
const MAX_SIDE = 420;

const EEG = ['delta', 'theta', 'alpha', 'smr', 'beta', 'gamma'] as const;

export interface ShaderInputs {
  bio: () => Bio;
  /** The families the Scene area tracks now. */
  tracked: () => ReadonlySet<Family>;
  /** True while sound fades for a lost signal. */
  lost: () => boolean;
}

export interface Background {
  /** Whether WebGL runs (false: a still CSS gradient). */
  readonly live: boolean;
  /** Re-subscribe to events after the Bio changed. */
  rebind(): void;
  destroy(): void;
}

export function mountBackground(canvas: HTMLCanvasElement, inputs: ShaderInputs): Background {
  // The light identity keeps the page plain white and hides the canvas in CSS:
  // then draw nothing, so phones don't spend battery on it.
  if (getComputedStyle(canvas).display === 'none') return { live: false, rebind() {}, destroy() {} };
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, depth: false, powerPreference: 'low-power' });
  const program = gl ? buildProgram(gl) : null;
  if (!gl || !program) {
    document.documentElement.classList.add('no-shader');
    return { live: false, rebind() {}, destroy() {} };
  }

  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const aPos = gl.getAttribLocation(program, 'aPos');
  gl.enableVertexAttribArray(aPos);
  gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
  gl.useProgram(program);

  const u = (name: string) => gl.getUniformLocation(program, name);
  const loc = {
    res: u('uRes'),
    time: u('uTime'),
    flow: u('uFlow'),
    mood: u('uMood'),
    w: u('uW'),
    wState: u('uWState'),
    breath: u('uBreath'),
    beat: u('uBeat'),
    brain: u('uBrain'),
    skin: u('uSkin'),
    burst: u('uBurst'),
    calm: u('uCalm'),
    focus: u('uFocus'),
    lost: u('uLost'),
    dark: u('uDark'),
  };

  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

  // Smoothed state.
  let mood: Mood = [1, 0, 0, 0];
  const weight: Record<Family, number> = { breath: 0, heart: 0, brain: 0, skin: 0, state: 0 };
  let breath = 0.5;
  let brainAmount = 0;
  let brainFine = 0.5;
  let skin = 0;
  let calm = 0.5;
  let focus = 0.5;
  let lost = 0;
  let flow = 0;
  let lastBeat = -100;
  let lastBurst = -100;

  let off: Unsubscribe[] = [];
  const at = (bio: Bio, time: number) => performance.now() / 1000 + Math.max(0, time - bio.clock());
  const listen = (event: EventName, set: (t: number) => void) => {
    const bio = inputs.bio();
    off.push(bio.on(event, (ev) => set(at(bio, ev.time))));
  };
  const rebind = () => {
    off.forEach((f) => f());
    off = [];
    listen('heartbeat', (t) => (lastBeat = t));
    listen('eda.burst', (t) => (lastBurst = t));
  };
  rebind();

  const resize = () => {
    const w = innerWidth;
    const h = innerHeight;
    const s = Math.min(1, MAX_SIDE / Math.max(w, h));
    canvas.width = Math.max(2, Math.round(w * s));
    canvas.height = Math.max(2, Math.round(h * s));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  resize();
  addEventListener('resize', resize);

  let raf = 0;
  let last = performance.now() / 1000;
  let lastDraw = 0;
  const frame = (ms: number) => {
    raf = requestAnimationFrame(frame);
    const now = ms / 1000;
    // About 30 frames a second is plenty for a slow background.
    if (now - lastDraw < 1 / 32) return;
    lastDraw = now;
    const dt = Math.min(0.25, now - last);
    last = now;

    const bio = inputs.bio();
    const f = bio.frame;
    const tracked = inputs.tracked();
    const isLost = inputs.lost();

    mood = glideMood(mood, moodOfState(f ? f.stateId : null), dt, 1.6);
    for (const fam of FAMILIES) weight[fam] = glide(weight[fam], tracked.has(fam) ? 1 : 0, dt, 0.6);
    lost = glide(lost, isLost ? 1 : 0, dt, 0.7);

    if (f) {
      breath = glide(breath, bio.n('breath'), dt, 0.15);
      const bands = EEG.map((b) => bio.n(b));
      const total = bands.reduce((s, v) => s + v, 0);
      brainAmount = glide(brainAmount, total / EEG.length, dt, 0.5);
      const centre = total > 0 ? bands.reduce((s, v, i) => s + v * i, 0) / total / (EEG.length - 1) : 0.5;
      brainFine = glide(brainFine, centre, dt, 0.8);
      skin = glide(skin, bio.n('eda.phasic'), dt, 0.3);
      calm = glide(calm, bio.n('calm'), dt, 0.5);
      focus = glide(focus, bio.n('focus'), dt, 0.5);
    }

    const speed = MOOD_SPEED.reduce((s, v, i) => s + v * mood[i]!, 0) * (reduced.matches ? 0.2 : 1) * (1 - 0.85 * lost);
    flow += dt * speed;

    gl.uniform2f(loc.res, canvas.width, canvas.height);
    gl.uniform1f(loc.time, reduced.matches ? 0 : now);
    gl.uniform1f(loc.flow, flow);
    gl.uniform4f(loc.mood, mood[0], mood[1], mood[2], mood[3]);
    gl.uniform4f(loc.w, weight.breath, weight.heart, weight.brain, weight.skin);
    gl.uniform1f(loc.wState, weight.state);
    gl.uniform1f(loc.breath, breath);
    gl.uniform1f(loc.beat, reduced.matches ? 10 : Math.max(0, now - lastBeat));
    gl.uniform2f(loc.brain, brainAmount, brainFine);
    gl.uniform1f(loc.skin, skin);
    gl.uniform1f(loc.burst, reduced.matches ? 10 : Math.max(0, now - lastBurst));
    gl.uniform1f(loc.calm, calm);
    gl.uniform1f(loc.focus, focus);
    gl.uniform1f(loc.lost, lost);
    gl.uniform1f(loc.dark, 0); // light only
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  raf = requestAnimationFrame(frame);

  return {
    live: true,
    rebind,
    destroy() {
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize);
      off.forEach((f) => f());
    },
  };
}

function buildProgram(gl: WebGLRenderingContext): WebGLProgram | null {
  const shader = (type: number, source: string) => {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      console.warn('[simple] Background shader:', gl.getShaderInfoLog(s));
      return null;
    }
    return s;
  };
  const vs = shader(gl.VERTEX_SHADER, VERTEX);
  const fs = shader(gl.FRAGMENT_SHADER, FRAGMENT);
  if (!vs || !fs) return null;
  const program = gl.createProgram();
  if (!program) return null;
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[simple] Background shader:', gl.getProgramInfoLog(program));
    return null;
  }
  return program;
}
