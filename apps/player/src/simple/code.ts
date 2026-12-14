// "Copy code": the code a student pastes into their own page to hear the
// Scene they made in the player, the same way. Three kinds, picked from a
// drop-down in the Copy code window (ui/copy-code.ts):
//
//   page     a whole page: the toolkit, the Scene written out, SimData, a
//            Start sound button (and Pause), and what you hear in a tile.
//   visuals  the same page with a canvas: draw() reads each signal of the
//            Scene, and each event and crossing of the Scene has its hook.
//   script   only the code, for a page of one's own (p5.js, Vite...): the
//            Scene, SimData, tapToStart, and the same hooks.
//
// The style follows the examples in docs/students/examples/: the toolkit from
// the CDN in a classic <script>, `const { ... } = BlueprintSound`, the look of
// their style.css written into the page.
//
// Sound files a student added can't be written in code: they come from the
// Scene's .zip (Save Scene makes it), next to the page. The starter pack's
// sounds come from the CDN. Built-in tones and made tones are in the Scene.
import type { EventMapping, Scene } from 'blueprint-sound';
import { backgroundOf } from 'blueprint-sound';

export type CodeKind = 'page' | 'visuals' | 'script';

export const CODE_KINDS: readonly CodeKind[] = ['page', 'visuals', 'script'];

/** The drop-down's words. */
export const CODE_KIND_LABELS: Record<CodeKind, string> = {
  page: 'A whole page, sound only',
  visuals: 'A whole page, with a canvas for my visuals',
  script: 'Only the code, for my own page',
};

/** One line under the drop-down: where the code goes. */
export const CODE_KIND_HINTS: Record<CodeKind, string> = {
  page: 'Paste it into an empty index.html and open it with npx blueprint-sound serve.',
  visuals: 'The same page with a canvas. draw() reads the signals of your Scene; each event and crossing has its place for your visuals.',
  script: 'Paste it into your own script: a p5.js sketch, a Vite app… Your page loads the toolkit first (the first comment says how).',
};

/** Where pages load the toolkit from (the examples use the same address). */
export const CDN_URL = 'https://cdn.jsdelivr.net/npm/blueprint-sound@1';

export interface CodeInput {
  scene: Scene;
  /** One name per mapping, event mapping and background, in the Scene's order: "Calm → Warm pad". */
  names?: { mappings: readonly string[]; events: readonly string[]; background?: readonly string[] };
  /** Layers: the Scene plays sound files the student added; they travel in this .zip. */
  zip?: string | null;
  /** Layers: some layers play the starter pack's sounds (from the CDN). */
  starter?: boolean;
}

/** The code to copy. */
export function sceneCode(kind: CodeKind, input: CodeInput): string {
  const plan = planOf(input);
  return kind === 'script' ? scriptCode(plan) : pageCode(kind, plan);
}

// ------------------------------------------------------------------ the plan

interface Hook {
  /** bio.on('heartbeat', or bio.onCross('calm', { level: 0.7, direction: 'up' }, */
  call: string;
  /** The mappings it plays: "Heartbeat → Soft thump". */
  names: string[];
}

interface Plan {
  scene: Scene;
  /** What you hear, for the page's tile: one line per mapping. */
  lines: string[];
  /** The signals the Scene's mappings read (the ones that play), with their mappings' names. */
  signals: { name: string; names: string[] }[];
  hooks: Hook[];
  zip: string | null;
  starter: boolean;
  focus: boolean;
}

function planOf(input: CodeInput): Plan {
  const { scene } = input;
  const nameOf = (list: readonly string[] | undefined, i: number, fallback: string) => clean(list?.[i] ?? '') || fallback;
  const lines: string[] = [];
  const signals = new Map<string, string[]>();
  const hooks = new Map<string, Hook>();
  let focus = false;

  scene.mappings.forEach((m, i) => {
    const name = nameOf(input.names?.mappings, i, `${m.from} → ${m.to}`);
    const on = m.enabled !== false;
    lines.push(on ? name : `${name} (muted)`);
    if (m.from === 'focus') focus = true;
    if (!on) return;
    const list = signals.get(m.from) ?? [];
    list.push(name);
    signals.set(m.from, list);
  });

  scene.events.forEach((e, i) => {
    const name = nameOf(input.names?.events, i, `${e.from} → ${e.to}`);
    const on = e.enabled !== false;
    lines.push(on ? name : `${name} (muted)`);
    if (e.from === 'focus') focus = true;
    if (!on) return;
    const call = hookCall(e);
    const hook = hooks.get(call) ?? { call, names: [] };
    hook.names.push(name);
    hooks.set(call, hook);
  });

  // Background sounds play with no data: a line each, and nothing to hook.
  backgroundOf(scene).forEach((b, i) => {
    const name = nameOf(input.names?.background, i, `Background: ${b.to}`);
    lines.push(b.enabled === false ? `${name} (muted)` : name);
  });

  return {
    scene,
    lines,
    signals: [...signals].map(([name, names]) => ({ name, names })),
    hooks: [...hooks.values()],
    zip: input.zip ?? null,
    starter: !!input.starter,
    focus,
  };
}

/** The start of an event's hook: bio.on(…) for an event, bio.onCross(…) for a crossing. */
function hookCall(e: EventMapping): string {
  if (typeof e.level !== 'number') return `bio.on(${literal(e.from)}, `;
  const options: Record<string, unknown> = { level: tidy(e.level), direction: e.direction ?? 'up' };
  if (typeof e.margin === 'number') options.margin = tidy(e.margin);
  return `bio.onCross(${literal(e.from)}, ${literal(options)}, `;
}

/** The names the code takes from the toolkit. */
function toolkitNames(plan: Plan, start: 'startAudio' | 'tapToStart'): string[] {
  const names = ['connect', start, 'play'];
  if (plan.zip || plan.starter) names.push('SoundLibrary');
  if (plan.starter) names.push('STARTER_PACK_CDN_URL');
  return names;
}

const needsLibrary = (plan: Plan) => !!(plan.zip || plan.starter);

// ------------------------------------------------------------- shared parts

/** `const SCENE = {…};` with the comments above it. */
function sceneLines(plan: Plan): string[] {
  const out = [
    `// Your Scene "${clean(plan.scene.name)}", made in the player. Change it here, or`,
    '// change it in the player and copy the code again.',
  ];
  if (plan.focus) out.push('// focus measures activation (it is highest under Stress), not good concentration.');
  out.push(`const SCENE = ${literal(orderScene(plan.scene), 0, 'const SCENE = '.length)};`);
  if (plan.zip) {
    out.push(
      '',
      '// Your own sounds travel in the Scene\'s .zip: press Save Scene in the player',
      '// and put the .zip in this page\'s folder, with this name.',
      `const SOUNDS_ZIP = ${literal(plan.zip)};`,
    );
  }
  return out;
}

const CONNECT = [
  '// SimData on this laptop, or through the laptop for a phone.',
  '// No SimData? Write connect({ demo: true }) to use a fake body.',
  'const bio = connect();',
];

/** play('layers', bio, audio, SCENE) or with { sounds: library }. */
function playCall(plan: Plan): string {
  const id = literal(plan.scene.instrument);
  return needsLibrary(plan) ? `play(${id}, bio, audio, SCENE, { sounds: library })` : `play(${id}, bio, audio, SCENE)`;
}

/** The function that gathers the sounds: the starter pack's, and the .zip's. */
function loadSoundsLines(plan: Plan): string[] {
  if (!needsLibrary(plan)) return [];
  const out = [
    '',
    plan.zip
      ? (plan.starter ? '// Your sounds: the .zip next to this page, and the starter pack\'s sounds.' : '// Your sounds, from the .zip next to this page.')
      : '// The starter pack\'s sounds, from the internet.',
    'async function loadSounds() {',
    '  const library = new SoundLibrary();',
  ];
  if (plan.starter) out.push('  await library.addPackUrl(STARTER_PACK_CDN_URL);');
  if (plan.zip) {
    out.push(
      '  const response = await fetch(SOUNDS_ZIP);',
      '  if (!response.ok) throw new Error(`Could not load "${SOUNDS_ZIP}" (${response.status}). Is it in the folder?`);',
      '  await library.add([[SOUNDS_ZIP, await response.blob()]]);',
    );
  }
  out.push('  return library;', '}');
  return out;
}

/** A JavaScript name for a signal: 'eda.tonic' → edaTonic. */
export function variableOf(signal: string): string {
  const parts = signal.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const name = parts.map((p, i) => (i ? p[0]!.toUpperCase() + p.slice(1) : p)).join('');
  return /^[A-Za-z_$]/.test(name) && !RESERVED.has(name) ? name : `signal${name[0]?.toUpperCase() ?? ''}${name.slice(1)}`;
}

/** Words JavaScript keeps for itself, and the names the code already uses. */
const RESERVED = new Set([
  ...['in', 'do', 'if', 'for', 'new', 'var', 'let', 'try', 'case', 'else', 'this', 'void', 'with', 'class', 'const', 'delete', 'return', 'switch', 'typeof', 'default', 'function'],
  ...['bio', 'audio', 'sound', 'library', 'canvas', 'pen', 'flash', 'size', 'width', 'height', 'fit', 'draw', 'connect', 'play'],
]);

/** The hooks for the Scene's events and crossings. `body` is the line inside each one, if any. */
function hookLines(plan: Plan, body: string | null): string[] {
  const out: string[] = [];
  for (const hook of plan.hooks) {
    out.push(`${hook.call}() => {`);
    for (const name of hook.names) out.push(`  // ${name}`);
    if (body) out.push(`  ${body}`);
    out.push('});');
  }
  return out;
}

// ---------------------------------------------------------------- the pages

const STYLE = [
  '/* The look of the player: a white page, light grey tiles, light type. */',
  ':root { color-scheme: light; background: #fff; color: #181d25; font: 300 17px/1.45 Inter, system-ui, -apple-system, \'Segoe UI\', Roboto, sans-serif; }',
  'body { margin: 0; }',
  'main { display: grid; gap: 0.5rem; max-width: 40rem; margin: 0 auto; padding: 1rem; }',
  'h1 { margin: 1.5rem 0 1rem; font-size: 2.5rem; font-weight: 300; line-height: 1.1; letter-spacing: -0.02em; }',
  'p { margin: 0; }',
  '.tile { padding: 1.25rem; border-radius: 20px; background: #f2f3f6; }',
  '.label { color: #606e80; font-size: 0.875rem; font-weight: 400; }',
  'button { min-height: 44px; padding: 0 1.5rem; border: 0; border-radius: 999px; background: #181d25; color: #fff; font: inherit; font-weight: 500; cursor: pointer; }',
  'button.quiet { background: #f2f3f6; color: #181d25; }',
  'button:disabled { opacity: 0.4; cursor: default; }',
  '.error { color: #b3261e; }',
  '.error:empty { display: none; }',
];

const CANVAS_STYLE = [
  '/* The canvas fills the window, behind the rest; the buttons keep their size. */',
  'canvas { position: fixed; inset: 0; z-index: -1; width: 100%; height: 100%; }',
  'main button { justify-self: start; }',
];

function pageCode(kind: 'page' | 'visuals', plan: Plan): string {
  const visuals = kind === 'visuals';
  const title = escapeHtml(clean(plan.scene.name) || 'My Scene');
  const style = visuals ? [...STYLE, '', ...CANVAS_STYLE] : STYLE;

  const body: string[] = [];
  if (visuals) body.push('<canvas id="view"></canvas>');
  body.push('<main>', `  <h1>${title}</h1>`, '');
  if (!visuals && plan.lines.length) {
    body.push('  <div class="tile">', '    <p class="label">What you hear</p>');
    for (const line of plan.lines) body.push(`    <p>${escapeHtml(line)}</p>`);
    body.push('  </div>', '');
  }
  body.push(
    '  <button id="start">Start sound</button>',
    '  <button class="quiet" id="pause" hidden>Pause</button>',
    '  <p class="error" id="error" role="alert"></p>',
    '</main>',
  );

  const script = [
    `const { ${toolkitNames(plan, 'startAudio').join(', ')} } = BlueprintSound;`,
    '',
    ...sceneLines(plan),
    '',
    ...CONNECT,
    'const $ = (id) => document.getElementById(id);',
    'let sound; // what plays, once started',
    '',
    '// Start the sound on a click: browsers only play sound after a click or a tap.',
    '$(\'start\').onclick = async () => {',
    '  $(\'start\').disabled = true;',
    '  try {',
    '    const audio = await startAudio({ bio }); // first, right inside the click',
    ...(needsLibrary(plan) ? ['    const library = await loadSounds();'] : []),
    `    sound = await ${playCall(plan)};`,
    '  } catch (error) {',
    '    $(\'error\').textContent = error.message;',
    '    $(\'start\').disabled = false;',
    '    return;',
    '  }',
    '  $(\'start\').hidden = true;',
    '  $(\'pause\').hidden = false;',
    '};',
    '',
    '$(\'pause\').onclick = () => {',
    '  if (sound.paused) sound.resume();',
    '  else sound.pause();',
    '  $(\'pause\').textContent = sound.paused ? \'Play\' : \'Pause\';',
    '};',
    ...loadSoundsLines(plan),
    ...(visuals ? ['', ...drawLines(plan)] : []),
  ];

  return [
    '<!doctype html>',
    '<html lang="en">',
    '<head>',
    '  <meta charset="utf-8">',
    '  <meta name="viewport" content="width=device-width, initial-scale=1">',
    `  <title>${title}</title>`,
    '',
    '  <!-- The toolkit, from the internet. It gives you BlueprintSound.',
    '       No internet? Change the address to /blueprint-sound/blueprint-sound.iife.js:',
    '       npx blueprint-sound serve has its own copy there. -->',
    `  <script src="${CDN_URL}"></script>`,
    '',
    '  <style>',
    ...indent(style, 4),
    '  </style>',
    '</head>',
    '<body>',
    ...indent(body, 2),
    '',
    '  <script>',
    ...indent(script, 4),
    '  </script>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

/** The canvas, draw() reading each signal, and the hooks that flash it. */
function drawLines(plan: Plan): string[] {
  const moments = plan.hooks.length > 0;
  const signals = plan.signals.length ? plan.signals : [{ name: 'calm', names: ['any signal, from 0 to 1'] }];
  const first = variableOf(signals[0]!.name);
  const reads = signals.map((s) => {
    const read = `const ${variableOf(s.name)} = bio.n(${literal(s.name)});`;
    return `  ${read} // ${s.names.join(', ')}`;
  });
  const out = [
    '// Your visuals. draw() runs about 60 times per second, with or without sound.',
    'const canvas = $(\'view\');',
    'const pen = canvas.getContext(\'2d\');',
    ...(moments ? ['let flash = 0; // 1 on each moment below, then back to 0'] : []),
    '',
    'function fit() {',
    '  canvas.width = innerWidth * devicePixelRatio;',
    '  canvas.height = innerHeight * devicePixelRatio;',
    '}',
    'addEventListener(\'resize\', fit);',
    'fit();',
    '',
    'function draw() {',
    '  // Each signal of your Scene, from 0 to 1. A lost signal keeps its last value.',
    ...reads,
    '',
    moments
      ? `  // An example to change: a grey circle that grows with ${signals[0]!.name}, yellow on each moment.`
      : `  // An example to change: a grey circle that grows with ${signals[0]!.name}.`,
    '  const { width, height } = canvas;',
    `  const size = Math.min(width, height) * (0.15 + 0.3 * ${first});`,
    '  pen.clearRect(0, 0, width, height);',
    '  pen.fillStyle = \'#f2f3f6\';',
    '  pen.beginPath();',
    '  pen.arc(width / 2, height / 2, size, 0, 2 * Math.PI);',
    '  pen.fill();',
  ];
  if (moments) {
    out.push(
      '  pen.fillStyle = `rgba(255, 227, 110, ${flash})`;',
      '  pen.beginPath();',
      '  pen.arc(width / 2, height / 2, size * 0.5, 0, 2 * Math.PI);',
      '  pen.fill();',
      '  flash = Math.max(0, flash - 0.03);',
    );
  }
  out.push('', '  requestAnimationFrame(draw);', '}', 'draw();');
  if (moments) {
    out.push('', '// The moments your Scene plays a sound on. Make something happen here too.', ...hookLines(plan, 'flash = 1;'));
  }
  return out;
}

// -------------------------------------------------------------- only the code

function scriptCode(plan: Plan): string {
  const names = toolkitNames(plan, 'tapToStart').join(', ');
  const start = [
    'let sound; // what plays, once started: sound.pause(), sound.resume(), sound.stop()',
    'tapToStart({ bio }).then(async (audio) => {',
    ...(needsLibrary(plan) ? ['  const library = await loadSounds();'] : []),
    `  sound = await ${playCall(plan)};`,
    '});',
  ];

  const out = [
    '// Load the toolkit first, in your page\'s <head>:',
    `//   <script src="${CDN_URL}"></script>`,
    `// With npm (Vite…), write instead: import { ${names} } from 'blueprint-sound';`,
    `const { ${names} } = BlueprintSound;`,
    '',
    ...sceneLines(plan),
    '',
    ...CONNECT,
    '',
    '// Sound: a "Tap to start sound" button covers the page until the first',
    '// click or tap, because browsers only start sound after one.',
    ...start,
    ...loadSoundsLines(plan),
  ];

  if (plan.signals.length) {
    const width = Math.max(...plan.signals.map((s) => `bio.n(${literal(s.name)})`.length));
    out.push('', '// For your visuals: each signal of your Scene, from 0 to 1, at any time.');
    for (const s of plan.signals) out.push(`//   ${`bio.n(${literal(s.name)})`.padEnd(width)}  ${s.names.join(', ')}`);
  }
  if (plan.hooks.length) {
    out.push('', '// The moments your Scene plays a sound on. Make something happen here too.', ...hookLines(plan, null));
  }
  out.push('');
  return out.join('\n');
}

// ------------------------------------------------------------------ helpers

/** The Scene's fields in reading order: what it is, its sound, then its mappings. */
function orderScene(scene: Scene): Record<string, unknown> {
  const order = ['format', 'version', 'name', 'instrument', 'volume', 'pack', 'key', 'scale', 'layers', 'mappings', 'events'];
  const out: Record<string, unknown> = {};
  const raw = scene as unknown as Record<string, unknown>;
  for (const key of order) if (raw[key] !== undefined) out[key] = raw[key];
  for (const [key, value] of Object.entries(raw)) if (!(key in out) && value !== undefined) out[key] = value;
  return out;
}

/** Longest line of the written-out Scene before an object or list breaks over lines. */
const WIDTH = 88;
/** The column given to a value inside one written on one line: it stays on one line too. */
const FLAT = -Infinity;

/**
 * A value written as JavaScript: single quotes, bare keys, an object or a list
 * on one line when it fits, else one entry per line with a trailing comma.
 * `column` is where it starts on its line.
 */
export function literal(value: unknown, depth = 0, column = 0): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'number') return Number.isFinite(value) ? String(tidy(value)) : 'null';
  if (typeof value === 'boolean') return String(value);
  if (typeof value === 'string') return quote(value);
  const pad = '  '.repeat(depth + 1);
  const end = '  '.repeat(depth);
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    const flat = `[${value.map((v) => literal(v, depth + 1, FLAT)).join(', ')}]`;
    if (!flat.includes('\n') && column + flat.length <= WIDTH) return flat;
    return `[\n${value.map((v) => `${pad}${literal(v, depth + 1, pad.length)},`).join('\n')}\n${end}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
    if (!entries.length) return '{}';
    const flat = `{ ${entries.map(([k, v]) => `${key(k)}: ${literal(v, depth + 1, FLAT)}`).join(', ')} }`;
    if (!flat.includes('\n') && column + flat.length <= WIDTH) return flat;
    return `{\n${entries.map(([k, v]) => `${pad}${key(k)}: ${literal(v, depth + 1, pad.length + key(k).length + 2)},`).join('\n')}\n${end}}`;
  }
  return 'null';
}

/** Long decimals from sliders, made short: 0.30000000000000004 → 0.3. */
function tidy(n: number): number {
  return Number.isInteger(n) ? n : Number(n.toPrecision(6));
}

function key(k: string): string {
  return /^[A-Za-z_$][\w$]*$/.test(k) ? k : quote(k);
}

/** A string in single quotes. `<` is escaped, so a name can't close the page's <script>. */
function quote(s: string): string {
  const body = s.replace(/[\\'\n\r\t\u2028\u2029<]/g, (c) => {
    switch (c) {
      case '\\':
        return '\\\\';
      case "'":
        return "\\'";
      case '\n':
        return '\\n';
      case '\r':
        return '\\r';
      case '\t':
        return '\\t';
      case '<':
        return '\\x3C';
      default:
        return `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`;
    }
  });
  return `'${body}'`;
}

/** One line of text for a comment or the page: no line breaks, nothing that closes a <script>. */
function clean(text: string): string {
  return text.replace(/\s+/g, ' ').replace(/<\//g, '< /').replace(/<!--/g, '< !--').trim();
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function indent(lines: readonly string[], spaces: number): string[] {
  const pad = ' '.repeat(spaces);
  return lines.flatMap((line) => line.split('\n')).map((line) => (line ? pad + line : line));
}

// --------------------------------------------------------------- the preview

export interface CodeToken {
  text: string;
  kind: 'code' | 'comment' | 'string';
}

/**
 * Split code into comments, strings and the rest, so the preview can show
 * comments in grey. Enough for the code above: // and /* *\/ comments, HTML
 * comments, and strings that end on their line.
 */
export function codeTokens(code: string): CodeToken[] {
  const out: CodeToken[] = [];
  let i = 0;
  let plain = '';
  const flush = () => {
    if (plain) out.push({ text: plain, kind: 'code' });
    plain = '';
  };
  const take = (endAt: number, kind: CodeToken['kind']) => {
    flush();
    out.push({ text: code.slice(i, endAt), kind });
    i = endAt;
  };
  const until = (marker: string, from: number) => {
    const at = code.indexOf(marker, from);
    return at < 0 ? code.length : at + marker.length;
  };
  while (i < code.length) {
    const c = code[i]!;
    const two = code.slice(i, i + 2);
    if (code.startsWith('<!--', i)) take(until('-->', i + 4), 'comment');
    else if (two === '/*') take(until('*/', i + 2), 'comment');
    else if (two === '//') {
      const eol = code.indexOf('\n', i);
      take(eol < 0 ? code.length : eol, 'comment');
    } else if (c === "'" || c === '"' || c === '`') {
      let j = i + 1;
      while (j < code.length && code[j] !== c && code[j] !== '\n') j += code[j] === '\\' ? 2 : 1;
      take(Math.min(code.length, code[j] === c ? j + 1 : j), 'string');
    } else {
      plain += c;
      i++;
    }
  }
  flush();
  return out;
}
