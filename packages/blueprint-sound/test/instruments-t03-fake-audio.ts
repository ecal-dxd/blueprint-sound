/**
 * A small, pure-JS stand-in for OfflineAudioContext, for tests in Node (ticket T03).
 *
 * Node has no Web Audio, and the native `node-web-audio-api` package needs
 * system audio libraries (libpipewire) that our containers and CI lack. This
 * renderer implements just enough of the spec to render the toolkit's
 * instruments to real samples:
 *
 * - AudioParam automation: setValueAtTime, linearRampToValueAtTime,
 *   exponentialRampToValueAtTime, setTargetAtTime, cancelScheduledValues, and
 *   audio-rate modulation by connected nodes.
 * - Nodes: Gain, Oscillator (sine, square, sawtooth, triangle, PeriodicWave),
 *   BiquadFilter (lowpass, highpass, bandpass, peaking, lowshelf, highshelf,
 *   notch, allpass; coefficients per 128-frame block), AudioBufferSource (loop),
 *   StereoPanner, Delay (no cycles), WaveShaper (no oversampling), destination.
 * - onended, start and stop times, mono/stereo mixing with speaker rules.
 *
 * It is a test tool: oscillators are not band-limited, filters update once per
 * block. Levels and timing match a browser closely enough to check loudness,
 * silence, NaN and scheduling. Real-browser checks live in the manual page.
 */

const BLOCK = 128;

type Channels = Float32Array[];

interface AutomationEvent {
  type: 'set' | 'linear' | 'exp' | 'target';
  time: number;
  value: number;
  tau?: number;
}

export class FakeAudioParam {
  readonly inputs: FakeNode[] = [];
  private events: AutomationEvent[] = [];
  private starts: number[] = [];
  private dirty = false;
  private intrinsic: number;
  private last: number;

  constructor(
    private readonly ctx: FakeOfflineAudioContext,
    readonly defaultValue: number,
    readonly minValue = -3.4028234663852886e38,
    readonly maxValue = 3.4028234663852886e38,
  ) {
    this.intrinsic = defaultValue;
    this.last = defaultValue;
  }

  get value(): number {
    return this.ctx.rendering ? this.last : this.events.length ? this.valueAt(this.ctx.currentTime) : this.intrinsic;
  }
  set value(v: number) {
    if (this.events.length === 0) this.intrinsic = v;
    else this.setValueAtTime(v, this.ctx.currentTime);
  }

  /** All automation calls, for tests that inspect them. */
  get automation(): readonly AutomationEvent[] {
    return this.events;
  }

  private insert(e: AutomationEvent): this {
    for (const [k, v] of Object.entries(e)) {
      if (typeof v === 'number' && !Number.isFinite(v)) throw new TypeError(`AudioParam: ${k} is not finite (${v})`);
    }
    if (e.time < 0) throw new RangeError('AudioParam: negative time');
    let i = this.events.length;
    while (i > 0 && this.events[i - 1]!.time > e.time) i--;
    this.events.splice(i, 0, e);
    this.dirty = true;
    return this;
  }

  setValueAtTime(value: number, time: number) {
    return this.insert({ type: 'set', time, value });
  }
  linearRampToValueAtTime(value: number, time: number) {
    return this.insert({ type: 'linear', time, value });
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    if (value === 0) throw new RangeError('exponentialRampToValueAtTime: value must not be 0');
    return this.insert({ type: 'exp', time, value });
  }
  setTargetAtTime(value: number, time: number, tau: number) {
    if (tau < 0) throw new RangeError('setTargetAtTime: negative time constant');
    return this.insert({ type: 'target', time: Math.max(time, this.ctx.currentTime), value, tau });
  }
  cancelScheduledValues(time: number) {
    this.events = this.events.filter((e) => e.time < time);
    this.dirty = true;
    return this;
  }

  /** The value just after each event, so any later time can be computed directly. */
  private prepare(): void {
    this.starts = [];
    for (let i = 0; i < this.events.length; i++) {
      const e = this.events[i]!;
      if (e.type === 'target') this.starts.push(this.curve(i - 1, e.time));
      else this.starts.push(e.value);
    }
    this.dirty = false;
  }

  /** Value at `t` following event `i` (hold or target), ignoring later events. */
  private curve(i: number, t: number): number {
    if (i < 0) return this.intrinsic;
    const e = this.events[i]!;
    const start = this.starts[i]!;
    if (e.type === 'target') {
      if (e.tau === 0) return e.value;
      return e.value + (start - e.value) * Math.exp(-(t - e.time) / e.tau!);
    }
    return start;
  }

  valueAt(t: number): number {
    if (this.dirty) this.prepare();
    const ev = this.events;
    // First event strictly after t.
    let lo = 0;
    let hi = ev.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ev[mid]!.time <= t) lo = mid + 1;
      else hi = mid;
    }
    const next = ev[lo];
    if (next && (next.type === 'linear' || next.type === 'exp')) {
      const t0 = lo > 0 ? ev[lo - 1]!.time : 0;
      const v0 = lo > 0 ? this.starts[lo - 1]! : this.intrinsic;
      const k = next.time > t0 ? (t - t0) / (next.time - t0) : 1;
      if (next.type === 'linear') return v0 + (next.value - v0) * k;
      if (v0 === 0 || v0 * next.value < 0) return v0;
      return v0 * Math.pow(next.value / v0, k);
    }
    return this.curve(lo - 1, t);
  }

  /** Values for one block, including connected modulators. */
  render(block: number, rate: number, out: Float32Array): Float32Array {
    const t0 = (block * BLOCK) / rate;
    if (this.events.length === 0) out.fill(this.intrinsic);
    else for (let i = 0; i < BLOCK; i++) out[i] = this.valueAt(t0 + i / rate);
    for (const input of this.inputs) {
      const mono = downmix(input.pull(block));
      for (let i = 0; i < BLOCK; i++) out[i]! += mono[i]!;
    }
    for (let i = 0; i < BLOCK; i++) {
      const v = out[i]!;
      out[i] = v < this.minValue ? this.minValue : v > this.maxValue ? this.maxValue : v;
    }
    this.last = out[BLOCK - 1]!;
    return out;
  }

  /** One value per block (k-rate), for filter coefficients. */
  renderK(block: number, rate: number): number {
    const tmp = new Float32Array(BLOCK);
    return this.render(block, rate, tmp)[0]!;
  }
}

function downmix(ch: Channels): Float32Array {
  if (ch.length === 1) return ch[0]!;
  const out = new Float32Array(BLOCK);
  for (let i = 0; i < BLOCK; i++) out[i] = 0.5 * (ch[0]![i]! + ch[1]![i]!);
  return out;
}

const silence = (channels = 1): Channels => Array.from({ length: channels }, () => new Float32Array(BLOCK));

export abstract class FakeNode {
  readonly inputs: FakeNode[] = [];
  private readonly targets: (FakeNode | FakeAudioParam)[] = [];
  private cacheBlock = -1;
  private cache: Channels = silence();
  private busy = false;
  channelCount = 2;

  constructor(readonly context: FakeOfflineAudioContext) {}

  connect<T extends FakeNode | FakeAudioParam>(dest: T): T {
    if (!(dest instanceof FakeNode) && !(dest instanceof FakeAudioParam)) throw new TypeError('connect: not a node or param');
    if (!this.targets.includes(dest)) {
      this.targets.push(dest);
      dest.inputs.push(this);
    }
    return dest;
  }

  disconnect(dest?: FakeNode | FakeAudioParam): void {
    for (const t of dest ? [dest] : [...this.targets]) {
      const i = this.targets.indexOf(t);
      if (i >= 0) this.targets.splice(i, 1);
      const j = t.inputs.indexOf(this);
      if (j >= 0) t.inputs.splice(j, 1);
    }
  }

  get numberOfOutputs(): number {
    return 1;
  }

  pull(block: number): Channels {
    if (this.cacheBlock === block) return this.cache;
    if (this.busy) return silence(); // a cycle without delay: muted, like the spec
    this.busy = true;
    this.cache = this.process(block, this.mixInputs(block));
    this.cacheBlock = block;
    this.busy = false;
    return this.cache;
  }

  protected mixInputs(block: number): Channels {
    if (this.inputs.length === 0) return silence();
    const pulled = this.inputs.map((n) => n.pull(block));
    const channels = Math.max(...pulled.map((c) => c.length));
    const out = silence(channels);
    for (const ch of pulled) {
      for (let c = 0; c < channels; c++) {
        const src = ch.length === 1 ? ch[0]! : ch[c]!;
        const dst = out[c]!;
        for (let i = 0; i < BLOCK; i++) dst[i]! += src[i]!;
      }
    }
    return out;
  }

  protected abstract process(block: number, input: Channels): Channels;
}

class FakeGain extends FakeNode {
  readonly gain = new FakeAudioParam(this.context, 1);
  private readonly g = new Float32Array(BLOCK);
  protected process(block: number, input: Channels): Channels {
    const g = this.gain.render(block, this.context.sampleRate, this.g);
    return input.map((ch) => {
      const out = new Float32Array(BLOCK);
      for (let i = 0; i < BLOCK; i++) out[i] = ch[i]! * g[i]!;
      return out;
    });
  }
}

abstract class FakeScheduled extends FakeNode {
  onended: (() => void) | null = null;
  protected startTime = Infinity;
  protected stopTime = Infinity;
  private ended = false;

  start(when = 0): void {
    if (this.startTime !== Infinity) throw new Error('start() called twice');
    this.startTime = Math.max(when, this.context.currentTime);
    this.context.scheduled.add(this);
  }

  stop(when = 0): void {
    if (this.startTime === Infinity) throw new Error('stop() before start()');
    this.stopTime = Math.max(when, this.context.currentTime);
  }

  /** Frame range [from, to) in this block where the source plays. */
  protected window(block: number): [number, number] | null {
    const sr = this.context.sampleRate;
    const b0 = block * BLOCK;
    const from = Math.max(0, Math.ceil(this.startTime * sr) - b0);
    const to = Math.min(BLOCK, Math.ceil(this.stopTime * sr) - b0);
    return from < to ? [from, to] : null;
  }

  /** After each block: fire onended once the stop time has passed. */
  checkEnded(blockEnd: number): void {
    if (!this.ended && Math.ceil(this.stopTime * this.context.sampleRate) <= blockEnd) this.finish();
  }

  /** Called when the source has played everything (buffer end without loop). */
  protected finish(): void {
    if (!this.ended) {
      this.ended = true;
      this.context.scheduled.delete(this);
      this.context.queueEnded(this);
    }
  }
}

export class FakePeriodicWave {
  constructor(readonly table: Float32Array) {}
}

const TABLE = 4096;

function waveTable(real: ArrayLike<number>, imag: ArrayLike<number>, normalise: boolean): Float32Array {
  const table = new Float32Array(TABLE);
  const n = Math.min(real.length, imag.length);
  for (let k = 1; k < n; k++) {
    const a = real[k]!;
    const b = imag[k]!;
    if (a === 0 && b === 0) continue;
    for (let i = 0; i < TABLE; i++) {
      const ph = (2 * Math.PI * k * i) / TABLE;
      table[i]! += a * Math.cos(ph) + b * Math.sin(ph);
    }
  }
  if (normalise) {
    let peak = 0;
    for (const v of table) peak = Math.max(peak, Math.abs(v));
    if (peak > 0) for (let i = 0; i < TABLE; i++) table[i]! /= peak;
  }
  return table;
}

class FakeOscillator extends FakeScheduled {
  readonly frequency = new FakeAudioParam(this.context, 440, -this.context.sampleRate / 2, this.context.sampleRate / 2);
  readonly detune = new FakeAudioParam(this.context, 0);
  private kind: OscillatorType = 'sine';
  private table: Float32Array | null = null;
  private phase = 0;
  private readonly f = new Float32Array(BLOCK);
  private readonly d = new Float32Array(BLOCK);

  get type(): OscillatorType {
    return this.kind;
  }
  set type(t: OscillatorType) {
    if (t === 'custom') throw new Error("type 'custom': use setPeriodicWave()");
    this.kind = t;
    this.table = null;
  }

  setPeriodicWave(wave: FakePeriodicWave): void {
    this.kind = 'custom';
    this.table = wave.table;
  }

  protected process(block: number): Channels {
    const out = new Float32Array(BLOCK);
    const sr = this.context.sampleRate;
    const f = this.frequency.render(block, sr, this.f);
    const d = this.detune.render(block, sr, this.d);
    const w = this.window(block);
    if (!w) return [out];
    for (let i = w[0]; i < w[1]; i++) {
      const p = this.phase;
      let v: number;
      switch (this.kind) {
        case 'sine':
          v = Math.sin(2 * Math.PI * p);
          break;
        case 'square':
          v = p < 0.5 ? 1 : -1;
          break;
        case 'sawtooth':
          v = 2 * (p < 0.5 ? p : p - 1);
          break;
        case 'triangle':
          v = p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
          break;
        default: {
          const x = p * TABLE;
          const j = Math.floor(x);
          const frac = x - j;
          const a = this.table![j % TABLE]!;
          const b = this.table![(j + 1) % TABLE]!;
          v = a + (b - a) * frac;
        }
      }
      out[i] = v;
      const hz = f[i]! * Math.pow(2, d[i]! / 1200);
      this.phase = (p + hz / sr) % 1;
      if (this.phase < 0) this.phase += 1;
    }
    return [out];
  }
}

class FakeBufferSource extends FakeScheduled {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate = new FakeAudioParam(this.context, 1);
  private pos = -1;
  private offset = 0;

  override start(when = 0, offset = 0): void {
    super.start(when);
    this.offset = offset;
  }

  protected process(block: number): Channels {
    const buf = this.buffer;
    const channels = buf ? buf.numberOfChannels : 1;
    const out = silence(channels);
    const w = this.window(block);
    if (!w || !buf) return out;
    if (this.pos < 0) this.pos = this.offset * buf.sampleRate;
    const rate = this.playbackRate.renderK(block, this.context.sampleRate) * (buf.sampleRate / this.context.sampleRate);
    const ls = this.loop && this.loopEnd > this.loopStart ? this.loopStart * buf.sampleRate : 0;
    const le = this.loop && this.loopEnd > this.loopStart ? this.loopEnd * buf.sampleRate : buf.length;
    for (let i = w[0]; i < w[1]; i++) {
      if (this.pos >= le) {
        if (!this.loop) {
          this.finish();
          break;
        }
        this.pos = ls + ((this.pos - ls) % (le - ls));
      }
      const j = Math.floor(this.pos);
      for (let c = 0; c < channels; c++) out[c]![i] = buf.getChannelData(c)[j] ?? 0;
      this.pos += rate;
    }
    return out;
  }
}

class FakeBiquad extends FakeNode {
  type: BiquadFilterType = 'lowpass';
  readonly frequency = new FakeAudioParam(this.context, 350, 0, this.context.sampleRate / 2);
  readonly Q = new FakeAudioParam(this.context, 1);
  readonly gain = new FakeAudioParam(this.context, 0);
  readonly detune = new FakeAudioParam(this.context, 0);
  private state: number[][] = [];

  protected process(block: number, input: Channels): Channels {
    const sr = this.context.sampleRate;
    const f0 = Math.min(sr / 2, Math.max(0, this.frequency.renderK(block, sr) * Math.pow(2, this.detune.renderK(block, sr) / 1200)));
    const q = this.Q.renderK(block, sr);
    const g = this.gain.renderK(block, sr);
    const [b0, b1, b2, a1, a2] = coefficients(this.type, f0 / sr, q, g);
    return input.map((ch, c) => {
      const s = (this.state[c] ??= [0, 0, 0, 0]);
      const out = new Float32Array(BLOCK);
      let [x1, x2, y1, y2] = s as [number, number, number, number];
      for (let i = 0; i < BLOCK; i++) {
        const x = ch[i]!;
        const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        out[i] = y;
      }
      this.state[c] = [x1, x2, y1, y2];
      return out;
    });
  }
}

/** Normalised biquad coefficients, as the Web Audio spec defines them. */
function coefficients(type: BiquadFilterType, f: number, Q: number, G: number): [number, number, number, number, number] {
  if (f >= 0.5) {
    if (type === 'lowpass') return [1, 0, 0, 0, 0];
    if (type === 'highpass' || type === 'bandpass') return [0, 0, 0, 0, 0];
  }
  if (f <= 0) {
    if (type === 'lowpass' || type === 'bandpass') return [0, 0, 0, 0, 0];
    if (type === 'highpass') return [1, 0, 0, 0, 0];
  }
  const w0 = 2 * Math.PI * f;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const A = Math.pow(10, G / 40);
  const alphaQ = sin / (2 * Math.max(Q, 1e-4));
  const alphaQdB = sin / (2 * Math.pow(10, Q / 20));
  const alphaS = (sin / 2) * Math.SQRT2;
  let b0: number, b1: number, b2: number, a0: number, a1: number, a2: number;
  switch (type) {
    case 'lowpass':
      [b0, b1, b2, a0, a1, a2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alphaQdB, -2 * cos, 1 - alphaQdB];
      break;
    case 'highpass':
      [b0, b1, b2, a0, a1, a2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alphaQdB, -2 * cos, 1 - alphaQdB];
      break;
    case 'bandpass':
      [b0, b1, b2, a0, a1, a2] = [alphaQ, 0, -alphaQ, 1 + alphaQ, -2 * cos, 1 - alphaQ];
      break;
    case 'notch':
      [b0, b1, b2, a0, a1, a2] = [1, -2 * cos, 1, 1 + alphaQ, -2 * cos, 1 - alphaQ];
      break;
    case 'allpass':
      [b0, b1, b2, a0, a1, a2] = [1 - alphaQ, -2 * cos, 1 + alphaQ, 1 + alphaQ, -2 * cos, 1 - alphaQ];
      break;
    case 'peaking':
      [b0, b1, b2, a0, a1, a2] = [1 + alphaQ * A, -2 * cos, 1 - alphaQ * A, 1 + alphaQ / A, -2 * cos, 1 - alphaQ / A];
      break;
    case 'lowshelf': {
      const s = 2 * Math.sqrt(A) * alphaS;
      b0 = A * (A + 1 - (A - 1) * cos + s);
      b1 = 2 * A * (A - 1 - (A + 1) * cos);
      b2 = A * (A + 1 - (A - 1) * cos - s);
      a0 = A + 1 + (A - 1) * cos + s;
      a1 = -2 * (A - 1 + (A + 1) * cos);
      a2 = A + 1 + (A - 1) * cos - s;
      break;
    }
    case 'highshelf': {
      const s = 2 * Math.sqrt(A) * alphaS;
      b0 = A * (A + 1 + (A - 1) * cos + s);
      b1 = -2 * A * (A - 1 + (A + 1) * cos);
      b2 = A * (A + 1 + (A - 1) * cos - s);
      a0 = A + 1 - (A - 1) * cos + s;
      a1 = 2 * (A - 1 - (A + 1) * cos);
      a2 = A + 1 - (A - 1) * cos - s;
      break;
    }
  }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
}

class FakeStereoPanner extends FakeNode {
  readonly pan = new FakeAudioParam(this.context, 0, -1, 1);
  private readonly p = new Float32Array(BLOCK);
  protected process(block: number, input: Channels): Channels {
    const pan = this.pan.render(block, this.context.sampleRate, this.p);
    const L = new Float32Array(BLOCK);
    const R = new Float32Array(BLOCK);
    for (let i = 0; i < BLOCK; i++) {
      const p = pan[i]!;
      if (input.length === 1) {
        const x = ((p + 1) / 2) * (Math.PI / 2);
        L[i] = input[0]![i]! * Math.cos(x);
        R[i] = input[0]![i]! * Math.sin(x);
      } else if (p <= 0) {
        const x = (p + 1) * (Math.PI / 2);
        L[i] = input[0]![i]! + input[1]![i]! * Math.cos(x);
        R[i] = input[1]![i]! * Math.sin(x);
      } else {
        const x = p * (Math.PI / 2);
        L[i] = input[0]![i]! * Math.cos(x);
        R[i] = input[1]![i]! + input[0]![i]! * Math.sin(x);
      }
    }
    return [L, R];
  }
}

class FakeDelay extends FakeNode {
  readonly delayTime: FakeAudioParam;
  private lines: Float32Array[] = [];
  private write = 0;
  private readonly size: number;
  private readonly d = new Float32Array(BLOCK);
  constructor(ctx: FakeOfflineAudioContext, max: number) {
    super(ctx);
    this.delayTime = new FakeAudioParam(ctx, 0, 0, max);
    this.size = Math.ceil(max * ctx.sampleRate) + BLOCK + 2;
  }
  protected process(block: number, input: Channels): Channels {
    const sr = this.context.sampleRate;
    const d = this.delayTime.render(block, sr, this.d);
    const out = input.map(() => new Float32Array(BLOCK));
    input.forEach((_, c) => (this.lines[c] ??= new Float32Array(this.size)));
    for (let i = 0; i < BLOCK; i++) {
      const w = (this.write + i) % this.size;
      input.forEach((ch, c) => {
        this.lines[c]![w] = ch[i]!;
      });
      const back = d[i]! * sr;
      const r = w - back;
      const j = Math.floor(r);
      const frac = r - j;
      input.forEach((_, c) => {
        const line = this.lines[c]!;
        const a = line[((j % this.size) + this.size) % this.size]!;
        const b = line[(((j + 1) % this.size) + this.size) % this.size]!;
        out[c]![i] = a + (b - a) * frac;
      });
    }
    this.write = (this.write + BLOCK) % this.size;
    return out;
  }
}

class FakeWaveShaper extends FakeNode {
  curve: Float32Array | null = null;
  oversample: OverSampleType = 'none';
  protected process(_block: number, input: Channels): Channels {
    const curve = this.curve;
    if (!curve || curve.length < 2) return input;
    const n = curve.length;
    return input.map((ch) => {
      const out = new Float32Array(BLOCK);
      for (let i = 0; i < BLOCK; i++) {
        const v = ((Math.min(1, Math.max(-1, ch[i]!)) + 1) / 2) * (n - 1);
        const j = Math.min(n - 2, Math.floor(v));
        const k = v - j;
        out[i] = curve[j]! + (curve[j + 1]! - curve[j]!) * k;
      }
      return out;
    });
  }
}

class FakeDestination extends FakeNode {
  readonly maxChannelCount: number;
  constructor(ctx: FakeOfflineAudioContext, channels: number) {
    super(ctx);
    this.maxChannelCount = channels;
    this.channelCount = channels;
  }
  protected process(_block: number, input: Channels): Channels {
    if (this.channelCount === 1) return [downmix(input)];
    if (input.length === 1) return [input[0]!, input[0]!];
    return input;
  }
}

export class FakeAudioBuffer {
  private readonly data: Float32Array[];
  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.data = Array.from({ length: numberOfChannels }, () => new Float32Array(length));
  }
  get duration(): number {
    return this.length / this.sampleRate;
  }
  getChannelData(c: number): Float32Array {
    const d = this.data[c];
    if (!d) throw new RangeError(`No channel ${c}`);
    return d;
  }
}

/** Render a graph offline in Node. Cast it to BaseAudioContext to pass it to an instrument. */
export class FakeOfflineAudioContext {
  readonly destination: FakeDestination;
  readonly state = 'suspended';
  rendering = false;
  private frame = 0;
  private endedQueue: { onended: (() => void) | null }[] = [];
  /** Sources that have started and not ended yet. */
  readonly scheduled = new Set<FakeScheduled>();
  /** Every node created, for tests that count or inspect them. */
  readonly created: FakeNode[] = [];

  constructor(
    readonly numberOfChannels: number,
    readonly length: number,
    readonly sampleRate: number,
  ) {
    this.destination = new FakeDestination(this, numberOfChannels);
  }

  get currentTime(): number {
    return this.frame / this.sampleRate;
  }

  private track<T extends FakeNode>(node: T): T {
    this.created.push(node);
    return node;
  }

  createGain() {
    return this.track(new FakeGain(this));
  }
  createOscillator() {
    return this.track(new FakeOscillator(this));
  }
  createBiquadFilter() {
    return this.track(new FakeBiquad(this));
  }
  createBufferSource() {
    return this.track(new FakeBufferSource(this));
  }
  createStereoPanner() {
    return this.track(new FakeStereoPanner(this));
  }
  createDelay(max = 1) {
    return this.track(new FakeDelay(this, max));
  }
  createWaveShaper() {
    return this.track(new FakeWaveShaper(this));
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    return new FakeAudioBuffer(channels, length, sampleRate);
  }
  createPeriodicWave(real: ArrayLike<number>, imag: ArrayLike<number>, options?: { disableNormalization?: boolean }) {
    return new FakePeriodicWave(waveTable(real, imag, !options?.disableNormalization));
  }

  queueEnded(node: { onended: (() => void) | null }): void {
    this.endedQueue.push(node);
  }

  /** Render `length` frames. Optional `onBlock` runs before each block, at its start time. */
  async startRendering(onBlock?: (time: number) => void): Promise<FakeAudioBuffer> {
    const out = new FakeAudioBuffer(this.numberOfChannels, this.length, this.sampleRate);
    const blocks = Math.ceil(this.length / BLOCK);
    for (let b = 0; b < blocks; b++) {
      this.frame = b * BLOCK;
      onBlock?.(this.currentTime);
      this.rendering = true;
      const ch = this.destination.pull(b);
      this.rendering = false;
      for (let c = 0; c < this.numberOfChannels; c++) {
        const dst = out.getChannelData(c);
        const src = ch[c] ?? ch[0]!;
        for (let i = 0; i < BLOCK && b * BLOCK + i < this.length; i++) dst[b * BLOCK + i] = src[i]!;
      }
      this.frame = (b + 1) * BLOCK;
      for (const node of [...this.scheduled]) node.checkEnded(this.frame);
      const ended = this.endedQueue;
      this.endedQueue = [];
      for (const node of ended) node.onended?.();
    }
    this.frame = this.length;
    return out;
  }
}

// ---------------------------------------------------------------------------
// Analysis helpers for tests
// ---------------------------------------------------------------------------

export const toDb = (x: number): number => 20 * Math.log10(Math.max(x, 1e-12));

/** RMS level of `data` between two times, in dBFS. */
export function rmsDb(data: Float32Array, sampleRate: number, from = 0, to = data.length / sampleRate): number {
  const a = Math.max(0, Math.floor(from * sampleRate));
  const b = Math.min(data.length, Math.floor(to * sampleRate));
  let sum = 0;
  for (let i = a; i < b; i++) sum += data[i]! * data[i]!;
  return toDb(Math.sqrt(sum / Math.max(1, b - a)));
}

/** Peak level of `data`, in dBFS. */
export function peakDb(data: Float32Array): number {
  let peak = 0;
  for (const v of data) peak = Math.max(peak, Math.abs(v));
  return toDb(peak);
}

export function countNotFinite(data: Float32Array): number {
  let n = 0;
  for (const v of data) if (!Number.isFinite(v)) n++;
  return n;
}

/** A second-order high-pass (Butterworth), to estimate what a phone speaker can play. */
export function highpass(data: Float32Array, sampleRate: number, cutoff: number): Float32Array {
  const [b0, b1, b2, a1, a2] = coefficients('highpass', cutoff / sampleRate, -3.0103, 0);
  const out = new Float32Array(data.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i]!;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

/** Amplitude of one frequency in `data` (Goertzel), between two times. */
export function toneLevel(data: Float32Array, sampleRate: number, freq: number, from: number, to: number): number {
  const a = Math.floor(from * sampleRate);
  const b = Math.floor(to * sampleRate);
  const w = (2 * Math.PI * freq) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s1 = 0;
  let s2 = 0;
  for (let i = a; i < b; i++) {
    // Hann window to keep neighbouring voices out.
    const win = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - a)) / (b - a));
    const s = data[i]! * win + coeff * s1 - s2;
    s2 = s1;
    s1 = s;
  }
  const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
  return toDb((2 * Math.sqrt(Math.max(power, 0))) / ((b - a) / 2));
}
