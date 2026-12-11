/**
 * The T04 manual page: hear the Mood Pad and the Drone Pack driven by the fake
 * SimData (a minimal scene runner lives here until tickets T01 and T05 land) or
 * by sliders, test Signal lost, and run an offline level check.
 */
import type { Instrument, InstrumentId, LoadedPackRef, Scene, SignalName, SimDataFrame, SimDataMessage } from '../../src/contracts.js';
import { SIGNALS } from '../../src/contracts.js';
import { FakeSimDataSocket } from '../../src/fake/index.js';
import { LOST_ON_DETACH, normalise } from '../../src/schema/index.js';
import { instruments } from '../../src/instruments/index.js';
import { loadPack, packScene } from '../../src/packs/index.js';
import { makeStandInPack } from './instruments-t04-pack.js';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const noteName = (n: number) => `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 1}`;

let ctx: AudioContext;
let master: GainNode;
let analyser: AnalyserNode;
let current: { id: InstrumentId; instrument: Instrument; scene: Scene } | null = null;
let pack: LoadedPackRef | null = null;
let standIn: LoadedPackRef | null = null;
let drive: 'simdata' | 'sliders' = 'simdata';
let busy = false;

const lostByHand = new Set<string>();
const lostBySimData = new Set<string>();
const lostNow = new Set<string>();

// ---------------------------------------------------------------------------
// Fake SimData and a minimal scene runner
// ---------------------------------------------------------------------------

const socket = new FakeSimDataSocket('demo:baseline');
const sim = { paused: false, detached: false, preset: 'baseline', phase: 'inhale' as 'inhale' | 'exhale', burstArmed: true };
const smooth: Partial<Record<SignalName, number>> = {};

function read(frame: SimDataFrame, name: SignalName): number {
  const b = frame.biometrics;
  const s = frame.states;
  const raw: Record<SignalName, number> = {
    breath: b.respiration.value,
    bpm: b.hrv.bpm,
    rmssd: b.hrv.rmssd,
    coherence: b.hrv.coherence,
    delta: b.eeg.delta,
    theta: b.eeg.theta,
    alpha: b.eeg.alpha,
    smr: b.eeg.smr,
    beta: b.eeg.beta,
    gamma: b.eeg.gamma,
    'eda.tonic': b.eda.tonic,
    'eda.phasic': b.eda.phasic,
    calm: s.calm_index,
    focus: s.focus_index,
  };
  return normalise(name, raw[name]);
}

const SOURCE: Record<string, SignalName> = { 'heart.phase': 'bpm', 'breath.phase': 'breath', 'breath.rate': 'breath' };

function shape(x: number, m: Scene['mappings'][number]): number {
  const [a, b] = m.inRange ?? [0, 1];
  let v = b === a ? 0 : Math.min(1, Math.max(0, (x - a) / (b - a)));
  if (m.curve === 'exp') v = v * v;
  else if (m.curve === 'log') v = Math.sqrt(v);
  else if (m.curve === 'smooth') v = v * v * (3 - 2 * v);
  if (m.invert) v = 1 - v;
  const [c, d] = m.outRange ?? [0, 1];
  return c + (d - c) * v;
}

function fire(event: string) {
  if (!current || drive !== 'simdata') return;
  for (const e of current.scene.events) {
    if (e.from === event && e.enabled !== false) current.instrument.trigger(e.to, ctx.currentTime + 0.02, 1);
  }
  flash(event);
}

function onFrame(frame: SimDataFrame) {
  sim.detached = frame.biometrics.eeg.alpha === 0 && frame.biometrics.eda.tonic === 0;
  for (const name of SIGNALS) {
    const v = read(frame, name);
    smooth[name] = smooth[name] === undefined ? v : smooth[name]! + (v - smooth[name]!) * (1 - Math.exp(-1 / 30 / 0.15));
  }
  // Events: breath turns and EDA bursts.
  const phase = frame.biometrics.respiration.phase;
  if (!sim.paused && phase !== sim.phase) fire(phase === 'exhale' ? 'breath.out' : 'breath.in');
  sim.phase = phase;
  const phasic = frame.biometrics.eda.phasic;
  if (sim.burstArmed && phasic > 0.3) {
    sim.burstArmed = false;
    fire('eda.burst');
  } else if (phasic < 0.1) sim.burstArmed = true;

  // Signal lost: paused → everything; detached → EEG, EDA, calm and focus.
  lostBySimData.clear();
  if (current && drive === 'simdata') {
    for (const m of current.scene.mappings) {
      const source = (SOURCE[m.from] ?? m.from) as SignalName;
      if (sim.paused || (sim.detached && LOST_ON_DETACH.includes(source))) lostBySimData.add(m.to);
    }
  }
  updateLost();

  if (!current || drive !== 'simdata') return;
  for (const m of current.scene.mappings) {
    if (m.enabled === false || lostNow.has(m.to)) continue; // hold the last value while lost
    const source = (SOURCE[m.from] ?? m.from) as SignalName;
    const v = shape(smooth[source] ?? 0, m);
    current.instrument.set(m.to, v, ctx.currentTime);
    showValue(m.to, v);
  }
}

socket.onmessage = (event) => {
  const msg = JSON.parse(event.data ?? 'null') as SimDataMessage;
  if (!msg) return;
  if ('type' in msg) {
    sim.paused = msg.isPaused;
    $('pause').textContent = sim.paused ? 'Play' : 'Pause';
    return;
  }
  if (ctx) onFrame(msg);
};

function updateLost() {
  if (!current) return;
  for (const input of current.instrument.inputs.map((i) => i.name)) {
    const lost = lostByHand.has(input) || lostBySimData.has(input);
    if (lost !== lostNow.has(input)) {
      if (lost) lostNow.add(input);
      else lostNow.delete(input);
      current.instrument.setLost(input, lost, ctx.currentTime);
    }
  }
}

// ---------------------------------------------------------------------------
// Instruments
// ---------------------------------------------------------------------------

async function packForDrone(): Promise<LoadedPackRef> {
  if (pack) return pack;
  const url = $<HTMLInputElement>('pack-url').value;
  try {
    pack = await loadPack(url);
  } catch (error) {
    console.info(`No pack at ${url} yet, using the stand-in pack.`, error);
    pack = standIn ??= makeStandInPack();
  }
  return pack;
}

async function select(id: InstrumentId) {
  if (busy) return;
  busy = true;
  try {
    current?.instrument.dispose();
    current = null;
    lostNow.clear();
    lostByHand.clear();
    const def = instruments[id];
    $('description').textContent = def.description;
    $('pack-row').hidden = id !== 'drone-pack';
    const options = id === 'drone-pack' ? { pack: await packForDrone() } : {};
    const instrument = await def.create(ctx, options);
    instrument.output.connect(master);
    const scene = id === 'drone-pack' && options.pack ? packScene(options.pack) : def.defaultScene;
    current = { id, instrument, scene };
    buildControls();
  } catch (error) {
    $('status').textContent = String((error as Error).message);
  } finally {
    busy = false;
  }
}

function buildControls() {
  if (!current) return;
  const { instrument, scene } = current;
  const inputs = $('inputs');
  inputs.replaceChildren();
  for (const input of instrument.inputs) {
    const mapping = scene.mappings.find((m) => m.to === input.name);
    const row = document.createElement('div');
    row.className = 'input';
    row.innerHTML = `
      <label for="in-${input.name}">${input.label}${mapping ? `<br><small>${mapping.from}</small>` : ''}</label>
      <input id="in-${input.name}" type="range" min="0" max="1" step="0.01" value="${input.default}">
      <output id="out-${input.name}">${input.default.toFixed(2)}</output>
      <label class="lost"><input type="checkbox" id="lost-${input.name}"> lost</label>`;
    inputs.append(row);
    const slider = row.querySelector('input[type=range]') as HTMLInputElement;
    slider.addEventListener('input', () => {
      if (drive !== 'sliders') return;
      instrument.set(input.name, Number(slider.value), ctx.currentTime);
      showValue(input.name, Number(slider.value));
    });
    (row.querySelector('input[type=checkbox]') as HTMLInputElement).addEventListener('change', (e) => {
      if ((e.target as HTMLInputElement).checked) lostByHand.add(input.name);
      else lostByHand.delete(input.name);
      updateLost();
    });
  }
  const triggers = $('triggers');
  triggers.replaceChildren();
  for (const t of instrument.triggers) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = t.label;
    b.title = t.description ?? '';
    b.addEventListener('click', () => instrument.trigger(t.name, ctx.currentTime + 0.01, 1));
    triggers.append(b);
  }
  setDrive(drive);
}

function showValue(input: string, v: number) {
  const out = document.getElementById(`out-${input}`);
  const slider = document.getElementById(`in-${input}`) as HTMLInputElement | null;
  if (out) out.textContent = v.toFixed(2);
  if (slider && drive === 'simdata') slider.value = String(v);
}

function setDrive(mode: 'simdata' | 'sliders') {
  drive = mode;
  $('simdata-controls').hidden = mode !== 'simdata';
  for (const el of document.querySelectorAll<HTMLInputElement>('#inputs input[type=range]')) el.disabled = mode === 'simdata';
  if (mode === 'sliders' && current) {
    lostBySimData.clear();
    updateLost();
    for (const el of document.querySelectorAll<HTMLInputElement>('#inputs input[type=range]')) {
      current.instrument.set(el.id.slice(3), Number(el.value), ctx.currentTime);
    }
  }
}

let flashText = '';
let flashUntil = 0;
function flash(event: string) {
  flashText = event;
  flashUntil = performance.now() + 1500;
}

function status() {
  if (!current) return;
  const lines: string[] = [];
  const data = new Float32Array(analyser.fftSize);
  analyser.getFloatTimeDomainData(data);
  let peak = 0;
  let sum = 0;
  for (const x of data) {
    peak = Math.max(peak, Math.abs(x));
    sum += x * x;
  }
  const db = (x: number) => (20 * Math.log10(Math.max(x, 1e-6))).toFixed(1);
  lines.push(`Level: ${db(Math.sqrt(sum / data.length))} dBFS RMS, peak ${db(peak)} dBFS (after volume)`);
  if (drive === 'simdata') {
    lines.push(`SimData (fake): ${sim.preset}${sim.paused ? ', paused' : ''}${sim.detached ? ', sensor detached' : ''}`);
  }
  if (lostNow.size) lines.push(`Signal lost on: ${[...lostNow].join(', ')}`);
  const debug = (current.instrument as Instrument & { debug?: () => { mode: string; step: number; notes: number[]; pendingMode: string | null } }).debug;
  if (debug) {
    const d = debug();
    lines.push(`Mode: ${d.mode}${d.pendingMode ? ` → ${d.pendingMode} on the next chord` : ''}, chord ${d.step + 1}: ${d.notes.map(noteName).join(' ')}`);
  }
  if (current.id === 'drone-pack' && pack) lines.push(`Pack: ${pack.manifest.name} (${pack.manifest.license}), key ${pack.manifest.key}`);
  if (performance.now() < flashUntil) lines.push(`Event: ${flashText}`);
  $('status').textContent = lines.join('\n');
}

// ---------------------------------------------------------------------------
// Offline check
// ---------------------------------------------------------------------------

function stats(buf: AudioBuffer, from: number, to = buf.duration) {
  let peak = 0;
  let sum = 0;
  let n = 0;
  let nan = false;
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = Math.floor(from * buf.sampleRate); i < Math.floor(to * buf.sampleRate); i++) {
      const x = d[i]!;
      if (!Number.isFinite(x)) nan = true;
      peak = Math.max(peak, Math.abs(x));
      sum += x * x;
      n++;
    }
  }
  const db = (x: number) => Math.round(20 * Math.log10(Math.max(x, 1e-9)) * 10) / 10;
  return { rmsDb: db(Math.sqrt(sum / n)), peakDb: db(peak), nan };
}

async function render(id: InstrumentId, setup: (i: Instrument) => void) {
  const seconds = 12;
  const off = new OfflineAudioContext(2, 48000 * seconds, 48000);
  const options = id === 'drone-pack' ? { pack: await packForDrone() } : {};
  const instrument = await instruments[id].create(off, options);
  instrument.output.connect(off.destination);
  setup(instrument);
  return stats(await off.startRendering(), 3);
}

async function runCheck(id: InstrumentId = current?.id ?? 'mood-pad') {
  const defaults = await render(id, () => {});
  const full = await render(id, (i) => {
    for (const input of i.inputs) i.set(input.name, 1, 0);
    for (const t of i.triggers) for (let s = 4; s < 12; s += 2) i.trigger(t.name, s, 1);
  });
  const lost = await render(id, (i) => {
    for (const input of i.inputs) i.setLost(input.name, true, 3);
  });
  const result = { id, defaults, full, lost };
  $('check').textContent =
    `${id}\n` +
    `Default inputs: ${defaults.rmsDb} dBFS RMS, peak ${defaults.peakDb} dBFS\n` +
    `Every input at 1, triggers: ${full.rmsDb} dBFS RMS, peak ${full.peakDb} dBFS\n` +
    `Every input lost at 3 s (3–12 s): ${lost.rmsDb} dBFS RMS` +
    (defaults.nan || full.nan ? '\nNaN in the output!' : '');
  return result;
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

$('start').addEventListener('click', async () => {
  ctx = new AudioContext();
  await ctx.resume();
  master = ctx.createGain();
  master.gain.value = 0.8;
  analyser = ctx.createAnalyser();
  analyser.fftSize = 2048;
  master.connect(analyser);
  master.connect(ctx.destination);
  $('start').hidden = true;
  $('app').hidden = false;
  await select('mood-pad');
  setInterval(status, 250);
});

$<HTMLSelectElement>('instrument').addEventListener('change', (e) => select((e.target as HTMLSelectElement).value as InstrumentId));
$<HTMLInputElement>('volume').addEventListener('input', (e) =>
  master.gain.setTargetAtTime(Number((e.target as HTMLInputElement).value), ctx.currentTime, 0.05),
);
for (const radio of document.querySelectorAll<HTMLInputElement>('input[name=drive]')) {
  radio.addEventListener('change', () => setDrive(radio.value as 'simdata' | 'sliders'));
}
for (const b of document.querySelectorAll<HTMLButtonElement>('[data-preset]')) {
  b.addEventListener('click', () => {
    sim.preset = b.dataset.preset!;
    socket.send(JSON.stringify({ type: 'SET_PRESET', preset: b.dataset.preset }));
  });
}
$('pause').addEventListener('click', () => socket.send(JSON.stringify({ type: 'SET_PAUSED', paused: !sim.paused })));
$('detach').addEventListener('click', () => {
  const detach = $('detach').textContent === 'Detach sensor';
  socket.send(JSON.stringify({ type: 'TRIGGER_ARTIFACT', artifact: detach ? 'detach' : 'none' }));
  $('detach').textContent = detach ? 'Normalize sensor' : 'Detach sensor';
});
$('clench').addEventListener('click', () => socket.send(JSON.stringify({ type: 'TRIGGER_ARTIFACT', artifact: 'clench' })));
$('load-pack').addEventListener('click', async () => {
  try {
    pack = await loadPack($<HTMLInputElement>('pack-url').value);
    await select('drone-pack');
  } catch (error) {
    $('status').textContent = (error as Error).message;
  }
});
$('stand-in').addEventListener('click', async () => {
  pack = standIn ??= makeStandInPack();
  await select('drone-pack');
});
$('run-check').addEventListener('click', () => runCheck());

// For automated checks (Playwright).
Object.assign(window, { t04: { runCheck, select, current: () => current } });
