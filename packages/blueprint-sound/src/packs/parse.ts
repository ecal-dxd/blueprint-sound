/**
 * parsePack(): check a pack.json and return a PackManifest, or throw one Error
 * that lists every problem in words a student understands.
 */
import type { Curve, EventName, Mapping, PackLayer, PackManifest, ReadableName } from '../contracts.js';
import { DERIVED, EVENTS, SIGNALS } from '../contracts.js';

const CURVES: readonly Curve[] = ['linear', 'exp', 'log', 'smooth'];
const READABLE: readonly string[] = [...SIGNALS, ...DERIVED];
/** Layer ids become instrument input names: keep them short, lower case, no spaces. */
const LAYER_ID = /^[a-z][a-z0-9_-]*$/;

type Json = Record<string, unknown>;

const isObject = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const show = (v: unknown) => (typeof v === 'string' ? `'${v}'` : JSON.stringify(v));

/**
 * Check unknown JSON (a parsed pack.json) and return a valid PackManifest.
 * Missing `tuning` becomes 440, a missing layer `label` becomes its id, and a
 * missing `defaultMappings` becomes an empty list. Unknown extra fields are kept
 * out of the result. Throws an Error that lists every problem found.
 */
export function parsePack(json: unknown): PackManifest {
  const problems: string[] = [];
  const fail = (message: string) => problems.push(message);

  if (!isObject(json)) {
    throw new Error('pack.json must be a JSON object ({ ... }), with "format": "blueprint-sound/pack".');
  }

  if (json.format !== 'blueprint-sound/pack') {
    fail(`"format" must be "blueprint-sound/pack" (found ${json.format === undefined ? 'nothing' : show(json.format)}).`);
  }
  if (json.version !== 1) {
    fail(`"version" must be 1 (found ${json.version === undefined ? 'nothing' : show(json.version)}).`);
  }
  for (const field of ['id', 'name', 'key', 'license'] as const) {
    if (!isText(json[field])) {
      const hint =
        field === 'license' ? ', for example "CC0-1.0"' : field === 'key' ? ', for example "D"' : field === 'id' ? ', for example "my-pack"' : '';
      fail(`"${field}" must be some text${hint}.`);
    }
  }
  const tuning = json.tuning === undefined ? 440 : json.tuning;
  if (!isNumber(tuning) || tuning < 400 || tuning > 480) {
    fail(`"tuning" is the frequency of A4 in Hz, usually 440 (found ${show(json.tuning)}).`);
  }
  if (!isNumber(json.sampleRate) || json.sampleRate < 8000 || json.sampleRate > 192000) {
    fail(`"sampleRate" must be the files' sample rate in Hz, for example 44100 (found ${json.sampleRate === undefined ? 'nothing' : show(json.sampleRate)}).`);
  }

  // Layers
  const layers: PackLayer[] = [];
  if (!Array.isArray(json.layers) || json.layers.length === 0) {
    fail('"layers" must be a list with at least one layer, like { "id": "body", "label": "Body", "file": "body.wav" }.');
  } else {
    const seen = new Set<string>();
    json.layers.forEach((raw, i) => {
      const where = `Layer ${i + 1}`;
      if (!isObject(raw)) {
        fail(`${where} must be an object with "id" and "file".`);
        return;
      }
      const id = raw.id;
      if (!isText(id) || !LAYER_ID.test(id)) {
        fail(`${where}: "id" must be a short lower-case name without spaces, like "body" (found ${show(id)}).`);
      } else if (seen.has(id)) {
        fail(`${where}: the id '${id}' is used twice. Each layer needs its own id.`);
      } else {
        seen.add(id);
      }
      const label = raw.label === undefined ? id : raw.label;
      if (!isText(label)) fail(`${where}: "label" must be some text (found ${show(raw.label)}).`);
      if (!isText(raw.file)) fail(`${where}: "file" must be the path of a sound file next to pack.json, like "body.wav".`);
      for (const f of ['loopStart', 'loopEnd'] as const) {
        if (raw[f] !== undefined && (!isNumber(raw[f]) || (raw[f] as number) < 0)) {
          fail(`${where}: "${f}" must be a time in seconds, 0 or more (found ${show(raw[f])}).`);
        }
      }
      if (isNumber(raw.loopStart) && isNumber(raw.loopEnd) && raw.loopEnd <= raw.loopStart) {
        fail(`${where}: "loopEnd" (${raw.loopEnd} s) must come after "loopStart" (${raw.loopStart} s).`);
      }
      if (raw.gainDb !== undefined && (!isNumber(raw.gainDb) || raw.gainDb < -60 || raw.gainDb > 24)) {
        fail(`${where}: "gainDb" must be a number of decibels between -60 and 24 (found ${show(raw.gainDb)}).`);
      }
      if (isText(id) && isText(label) && isText(raw.file)) {
        const layer: PackLayer = { id, label, file: raw.file };
        if (isNumber(raw.loopStart)) layer.loopStart = raw.loopStart;
        if (isNumber(raw.loopEnd)) layer.loopEnd = raw.loopEnd;
        if (isNumber(raw.gainDb)) layer.gainDb = raw.gainDb;
        layers.push(layer);
      }
    });
  }
  const layerIds = layers.map((l) => l.id);

  // One-shots
  let oneshots: PackManifest['oneshots'];
  if (json.oneshots !== undefined) {
    if (!isObject(json.oneshots)) {
      fail('"oneshots" must be an object like { "eda.burst": ["gust-1.wav", "gust-2.wav"] }.');
    } else {
      oneshots = {};
      for (const [event, files] of Object.entries(json.oneshots)) {
        if (!(EVENTS as readonly string[]).includes(event)) {
          fail(`"oneshots" has ${show(event)}, which is not an event. Events are: ${EVENTS.join(', ')}.`);
          continue;
        }
        const list = typeof files === 'string' ? [files] : files;
        if (!Array.isArray(list) || list.length === 0 || !list.every(isText)) {
          fail(`"oneshots" → "${event}" must be a list of sound files, like ["hit-1.wav"].`);
          continue;
        }
        oneshots[event as EventName] = list as string[];
      }
    }
  }

  // Default mappings
  const defaultMappings: Mapping[] = [];
  if (json.defaultMappings !== undefined && !Array.isArray(json.defaultMappings)) {
    fail('"defaultMappings" must be a list, like [{ "from": "calm", "to": "body" }].');
  } else if (Array.isArray(json.defaultMappings)) {
    json.defaultMappings.forEach((raw, i) => {
      const m = parseMapping(raw, `Default mapping ${i + 1}`, layerIds, fail);
      if (m) defaultMappings.push(m);
    });
  }

  if (problems.length === 1) throw new Error(`pack.json: ${problems[0]}`);
  if (problems.length > 1) throw new Error(`pack.json has ${problems.length} problems:\n- ${problems.join('\n- ')}`);

  const manifest: PackManifest = {
    format: 'blueprint-sound/pack',
    version: 1,
    id: json.id as string,
    name: json.name as string,
    key: json.key as string,
    tuning: tuning as number,
    sampleRate: json.sampleRate as number,
    license: json.license as string,
    layers,
    defaultMappings,
  };
  if (oneshots && Object.keys(oneshots).length > 0) manifest.oneshots = oneshots;
  return manifest;
}

function parseRange(v: unknown): v is [number, number] {
  return Array.isArray(v) && v.length === 2 && v.every((x) => isNumber(x) && x >= 0 && x <= 1);
}

function parseMapping(raw: unknown, where: string, layerIds: string[], fail: (m: string) => void): Mapping | null {
  if (!isObject(raw)) {
    fail(`${where} must be an object like { "from": "calm", "to": "body" }.`);
    return null;
  }
  let ok = true;
  const bad = (m: string) => {
    ok = false;
    fail(m);
  };
  if (typeof raw.from !== 'string' || !READABLE.includes(raw.from)) {
    bad(`${where} reads ${show(raw.from)}, which is not a signal. Signals are: ${READABLE.join(', ')}.`);
  }
  if (typeof raw.to !== 'string' || !layerIds.includes(raw.to)) {
    bad(`${where} drives ${show(raw.to)}, which is not a layer. Layers are: ${layerIds.join(', ') || 'none yet'}.`);
  }
  for (const f of ['inRange', 'outRange'] as const) {
    if (raw[f] !== undefined && !parseRange(raw[f])) bad(`${where}: "${f}" must be two numbers between 0 and 1, like [0.2, 1].`);
  }
  if (raw.curve !== undefined && !CURVES.includes(raw.curve as Curve)) {
    bad(`${where}: "curve" must be one of ${CURVES.join(', ')} (found ${show(raw.curve)}).`);
  }
  for (const f of ['invert', 'enabled'] as const) {
    if (raw[f] !== undefined && typeof raw[f] !== 'boolean') bad(`${where}: "${f}" must be true or false.`);
  }
  if (raw.smoothing !== undefined && (!isNumber(raw.smoothing) || raw.smoothing < 0)) {
    bad(`${where}: "smoothing" must be a number of seconds, 0 or more.`);
  }
  if (!ok) return null;
  const m: Mapping = { from: raw.from as ReadableName, to: raw.to as string };
  if (raw.inRange !== undefined) m.inRange = [...(raw.inRange as [number, number])];
  if (raw.outRange !== undefined) m.outRange = [...(raw.outRange as [number, number])];
  if (raw.curve !== undefined) m.curve = raw.curve as Curve;
  if (raw.invert !== undefined) m.invert = raw.invert as boolean;
  if (raw.smoothing !== undefined) m.smoothing = raw.smoothing as number;
  if (raw.enabled !== undefined) m.enabled = raw.enabled as boolean;
  return m;
}
