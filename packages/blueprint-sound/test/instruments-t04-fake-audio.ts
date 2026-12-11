/**
 * A small pure-JS stand-in for OfflineAudioContext, for the T04 tests.
 *
 * Node has no Web Audio, and the native add-ons that provide one need system
 * audio libraries the CI image lacks. This fake really renders, block by block
 * (128 frames), the nodes the Mood Pad and the Drone Pack use: oscillators,
 * gain, biquad filters, buffer sources (with loops), stereo panners, constant
 * sources and convolvers (truncated to 2048 taps to stay fast), plus AudioParam
 * automation and param connections (LFOs). It also decodes PCM WAV files.
 *
 * It is a test double, not a reference: it is not band-limited and filters
 * update once per block. Levels are checked for real in Chromium with the
 * manual page (test/manual/instruments-t04.html).
 */

const BLOCK = 128;

type Signal = Float32Array[]; // 1 or 2 channels of BLOCK samples

type ParamEvent =
  | { kind: 'set'; time: number; value: number }
  | { kind: 'linear'; time: number; value: number }
  | { kind: 'exp'; time: number; value: number }
  | { kind: 'target'; time: number; target: number; tau: number };

type State = { kind: 'const'; value: number } | { kind: 'target'; t0: number; v0: number; target: number; tau: number };

const evalState = (s: State, t: number) =>
  s.kind === 'const' ? s.value : s.target + (s.v0 - s.target) * Math.exp(-(t - s.t0) / s.tau);

export class FakeAudioParam {
  readonly defaultValue: number;
  readonly minValue = -3.4e38;
  readonly maxValue = 3.4e38;
  readonly inputs = new Set<FakeNode>();
  events: ParamEvent[] = [];
  private initial: number;
  private cache: { block: number; data: Float32Array } | null = null;

  constructor(
    private readonly ctx: FakeOfflineAudioContext,
    value: number,
  ) {
    this.defaultValue = value;
    this.initial = value;
  }

  get value(): number {
    return this.valueAt(this.ctx.currentTime);
  }
  set value(v: number) {
    if (this.events.length === 0) this.initial = v;
    else this.setValueAtTime(v, this.ctx.currentTime);
  }

  private add(e: ParamEvent) {
    if (!Number.isFinite(e.time) || e.time < 0) throw new RangeError(`bad automation time ${e.time}`);
    const v = 'value' in e ? e.value : e.target;
    if (!Number.isFinite(v)) throw new TypeError(`non-finite automation value ${v}`);
    // Keep events sorted by time; same-time events keep their call order.
    let i = this.events.length;
    while (i > 0 && this.events[i - 1]!.time > e.time) i--;
    this.events.splice(i, 0, e);
    this.cache = null;
    return this;
  }
  setValueAtTime(value: number, time: number) {
    return this.add({ kind: 'set', time, value });
  }
  linearRampToValueAtTime(value: number, time: number) {
    return this.add({ kind: 'linear', time, value });
  }
  exponentialRampToValueAtTime(value: number, time: number) {
    if (value === 0) throw new RangeError('exponentialRampToValueAtTime cannot reach 0');
    return this.add({ kind: 'exp', time, value });
  }
  setTargetAtTime(target: number, time: number, tau: number) {
    if (!(tau > 0)) throw new RangeError('setTargetAtTime needs a time constant above 0');
    return this.add({ kind: 'target', time, target, tau });
  }
  cancelScheduledValues(time: number) {
    this.events = this.events.filter((e) => e.time < time);
    this.cache = null;
    return this;
  }
  cancelAndHoldAtTime(time: number) {
    const v = this.valueAt(time);
    this.cancelScheduledValues(time);
    return this.setValueAtTime(v, time);
  }

  /** The automation value (without connected inputs) at time t. */
  valueAt(t: number): number {
    let state: State = { kind: 'const', value: this.initial };
    let prevTime = 0;
    for (const e of this.events) {
      if (e.time > t) {
        if (e.kind === 'linear' || e.kind === 'exp') {
          const v0 = evalState(state, prevTime);
          const span = e.time - prevTime;
          const x = span > 0 ? (t - prevTime) / span : 1;
          if (e.kind === 'linear') return v0 + (e.value - v0) * x;
          return v0 * e.value > 0 ? v0 * Math.pow(e.value / v0, x) : v0;
        }
        return evalState(state, t);
      }
      const before = evalState(state, e.time);
      state = e.kind === 'target' ? { kind: 'target', t0: e.time, v0: before, target: e.target, tau: e.tau } : { kind: 'const', value: e.value };
      prevTime = e.time;
    }
    return evalState(state, t);
  }

  /** A-rate values for one block, plus connected inputs (down-mixed to mono). */
  block(index: number): Float32Array {
    if (this.cache?.block === index) return this.cache.data;
    const out = new Float32Array(BLOCK);
    const sr = this.ctx.sampleRate;
    const t0 = (index * BLOCK) / sr;
    if (this.events.length === 0) out.fill(this.initial);
    else for (let i = 0; i < BLOCK; i++) out[i] = this.valueAt(t0 + i / sr);
    for (const node of this.inputs) {
      const s = node.pull(index);
      for (let i = 0; i < BLOCK; i++) out[i]! += s.length === 1 ? s[0]![i]! : (s[0]![i]! + s[1]![i]!) / 2;
    }
    this.cache = { block: index, data: out };
    return out;
  }
}

export class FakeAudioBuffer {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  private readonly data: Float32Array[];
  constructor(options: { numberOfChannels: number; length: number; sampleRate: number }) {
    this.numberOfChannels = options.numberOfChannels;
    this.length = options.length;
    this.sampleRate = options.sampleRate;
    this.data = Array.from({ length: options.numberOfChannels }, () => new Float32Array(options.length));
  }
  get duration() {
    return this.length / this.sampleRate;
  }
  getChannelData(c: number): Float32Array {
    const d = this.data[c];
    if (!d) throw new RangeError(`no channel ${c}`);
    return d;
  }
  copyToChannel(source: Float32Array, c: number, offset = 0) {
    this.getChannelData(c).set(source, offset);
  }
}

type Destination = FakeNode | FakeAudioParam;

export abstract class FakeNode {
  readonly inputs = new Set<FakeNode>();
  private readonly outputs = new Set<Destination>();
  private cache: { block: number; data: Signal } | null = null;
  channelCount = 2;
  channelCountMode = 'max';
  channelInterpretation = 'speakers';
  numberOfInputs = 1;
  numberOfOutputs = 1;

  constructor(readonly context: FakeOfflineAudioContext) {
    context.nodes.add(this);
  }

  connect<T extends Destination>(destination: T): T {
    if (!(destination instanceof FakeNode) && !(destination instanceof FakeAudioParam)) {
      throw new TypeError('connect() needs a node or an AudioParam of the same context');
    }
    destination.inputs.add(this);
    this.outputs.add(destination);
    return destination;
  }

  disconnect(destination?: Destination) {
    for (const d of [...this.outputs]) {
      if (destination && d !== destination) continue;
      d.inputs.delete(this);
      this.outputs.delete(d);
    }
  }

  get connectedTo(): ReadonlySet<Destination> {
    return this.outputs;
  }

  /** Sum of inputs for this block (mono if every input is mono). */
  protected mixInputs(index: number): Signal | null {
    let out: Signal | null = null;
    for (const node of this.inputs) {
      const s = node.pull(index);
      if (!out) {
        out = s.map((c) => Float32Array.from(c));
        continue;
      }
      if (s.length === 2 && out.length === 1) out = [out[0]!, Float32Array.from(out[0]!)];
      for (let c = 0; c < out.length; c++) {
        const src = s[Math.min(c, s.length - 1)]!;
        const dst = out[c]!;
        for (let i = 0; i < BLOCK; i++) dst[i]! += src[i]!;
      }
    }
    return out;
  }

  pull(index: number): Signal {
    if (this.cache?.block === index) return this.cache.data;
    const data = this.process(index);
    this.cache = { block: index, data };
    return data;
  }

  protected abstract process(index: number): Signal;
}

const silence = (channels = 1): Signal => Array.from({ length: channels }, () => new Float32Array(BLOCK));

export class FakeGainNode extends FakeNode {
  readonly gain = new FakeAudioParam(this.context, 1);
  protected process(index: number): Signal {
    const input = this.mixInputs(index);
    if (!input) return silence();
    const g = this.gain.block(index);
    for (const ch of input) for (let i = 0; i < BLOCK; i++) ch[i]! *= g[i]!;
    return input;
  }
}

abstract class FakeScheduledSource extends FakeNode {
  protected startTime = Infinity;
  protected stopTime = Infinity;
  private endedFired = false;
  onended: (() => void) | null = null;
  private listeners: (() => void)[] = [];
  override numberOfInputs = 0;

  start(when = 0, ..._rest: number[]) {
    if (this.startTime !== Infinity) throw new Error('InvalidStateError: start() called twice');
    this.startTime = Math.max(0, when);
  }
  stop(when = 0) {
    if (this.startTime === Infinity) throw new Error('InvalidStateError: stop() before start()');
    this.stopTime = Math.max(0, when);
  }
  addEventListener(type: string, listener: () => void) {
    if (type === 'ended') this.listeners.push(listener);
  }
  removeEventListener(type: string, listener: () => void) {
    if (type === 'ended') this.listeners = this.listeners.filter((l) => l !== listener);
  }
  protected ended() {
    if (this.endedFired) return;
    this.endedFired = true;
    queueMicrotask(() => {
      this.onended?.();
      for (const l of this.listeners) l();
    });
  }
  get started() {
    return this.startTime !== Infinity;
  }
  get startedAt() {
    return this.startTime;
  }
  get stoppedAt() {
    return this.stopTime;
  }
  /** Is this source sounding at time t? Fires `ended` once it has stopped. */
  protected active(t: number) {
    if (t >= this.stopTime) {
      this.ended();
      return false;
    }
    return t >= this.startTime;
  }
}

export class FakeOscillatorNode extends FakeScheduledSource {
  readonly frequency = new FakeAudioParam(this.context, 440);
  readonly detune = new FakeAudioParam(this.context, 0);
  type: 'sine' | 'square' | 'sawtooth' | 'triangle' | 'custom' = 'sine';
  private wave: { real: Float32Array; imag: Float32Array } | null = null;
  private phase = 0;

  setPeriodicWave(wave: { real: Float32Array; imag: Float32Array }) {
    this.wave = wave;
    this.type = 'custom';
  }

  private shape(p: number): number {
    switch (this.type) {
      case 'sine':
        return Math.sin(2 * Math.PI * p);
      case 'square':
        return p < 0.5 ? 1 : -1;
      case 'sawtooth':
        return 2 * (p - Math.floor(p + 0.5));
      case 'triangle':
        return p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
      case 'custom': {
        const w = this.wave!;
        let v = 0;
        for (let k = 1; k < w.imag.length; k++) v += w.imag[k]! * Math.sin(2 * Math.PI * k * p) + w.real[k]! * Math.cos(2 * Math.PI * k * p);
        return v;
      }
    }
  }

  protected process(index: number): Signal {
    const out = new Float32Array(BLOCK);
    const sr = this.context.sampleRate;
    const f = this.frequency.block(index);
    const d = this.detune.block(index);
    for (let i = 0; i < BLOCK; i++) {
      const t = (index * BLOCK + i) / sr;
      if (!this.active(t)) continue;
      out[i] = this.shape(this.phase);
      this.phase += (f[i]! * Math.pow(2, d[i]! / 1200)) / sr;
      this.phase -= Math.floor(this.phase);
    }
    return [out];
  }
}

export class FakeConstantSourceNode extends FakeScheduledSource {
  readonly offset = new FakeAudioParam(this.context, 1);
  protected process(index: number): Signal {
    const out = new Float32Array(BLOCK);
    const o = this.offset.block(index);
    for (let i = 0; i < BLOCK; i++) if (this.active((index * BLOCK + i) / this.context.sampleRate)) out[i] = o[i]!;
    return [out];
  }
}

export class FakeAudioBufferSourceNode extends FakeScheduledSource {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  readonly playbackRate = new FakeAudioParam(this.context, 1);
  readonly detune = new FakeAudioParam(this.context, 0);
  private offset = 0;
  private position = -1; // in buffer frames; -1 = not started yet
  private finished = false;

  override start(when = 0, offset = 0) {
    super.start(when);
    this.offset = offset;
  }

  /** Where playback is now, in seconds of the buffer (for tests). */
  get playhead() {
    return this.buffer && this.position >= 0 ? this.position / this.buffer.sampleRate : 0;
  }

  protected process(index: number): Signal {
    const b = this.buffer;
    const channels = b?.numberOfChannels ?? 1;
    const out = silence(channels);
    if (!b) return out;
    const sr = this.context.sampleRate;
    const rate = this.playbackRate.block(index);
    const det = this.detune.block(index);
    let ls = 0;
    let le = b.length;
    if (this.loop && this.loopEnd > this.loopStart && this.loopEnd > 0) {
      ls = Math.max(0, Math.min(b.length, this.loopStart * b.sampleRate));
      le = Math.max(ls + 1, Math.min(b.length, this.loopEnd * b.sampleRate));
    }
    for (let i = 0; i < BLOCK; i++) {
      const t = (index * BLOCK + i) / sr;
      if (this.finished || !this.active(t)) continue;
      if (this.position < 0) this.position = this.offset * b.sampleRate;
      if (this.loop) {
        while (this.position >= le) this.position -= le - ls;
      } else if (this.position >= b.length) {
        this.finished = true;
        this.ended();
        continue;
      }
      const p0 = Math.floor(this.position);
      const frac = this.position - p0;
      const p1 = this.loop && p0 + 1 >= le ? ls : Math.min(p0 + 1, b.length - 1);
      for (let c = 0; c < channels; c++) {
        const d = b.getChannelData(c);
        out[c]![i] = d[p0]! * (1 - frac) + d[p1]! * frac;
      }
      this.position += (rate[i]! * Math.pow(2, det[i]! / 1200) * b.sampleRate) / sr;
    }
    return out;
  }
}

type FilterType = 'lowpass' | 'highpass' | 'bandpass' | 'lowshelf' | 'highshelf' | 'peaking' | 'notch' | 'allpass';

export class FakeBiquadFilterNode extends FakeNode {
  type: FilterType = 'lowpass';
  readonly frequency = new FakeAudioParam(this.context, 350);
  readonly detune = new FakeAudioParam(this.context, 0);
  readonly Q = new FakeAudioParam(this.context, 1);
  readonly gain = new FakeAudioParam(this.context, 0);
  private state: { x1: number; x2: number; y1: number; y2: number }[] = [];

  /** RBJ cookbook coefficients with Web Audio's conventions (lowpass/highpass Q in dB). */
  coefficients(freq: number, q: number, gainDb: number) {
    const nyquist = this.context.sampleRate / 2;
    const f = Math.max(10, Math.min(nyquist * 0.999, freq));
    const w0 = (2 * Math.PI * f) / this.context.sampleRate;
    const cos = Math.cos(w0);
    const sin = Math.sin(w0);
    const A = Math.pow(10, gainDb / 40);
    let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
    switch (this.type) {
      case 'lowpass': {
        const alpha = sin / (2 * Math.pow(10, q / 20));
        [b0, b1, b2, a0, a1, a2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];
        break;
      }
      case 'highpass': {
        const alpha = sin / (2 * Math.pow(10, q / 20));
        [b0, b1, b2, a0, a1, a2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2, 1 + alpha, -2 * cos, 1 - alpha];
        break;
      }
      case 'bandpass': {
        const alpha = sin / (2 * Math.max(q, 1e-4));
        [b0, b1, b2, a0, a1, a2] = [alpha, 0, -alpha, 1 + alpha, -2 * cos, 1 - alpha];
        break;
      }
      case 'notch': {
        const alpha = sin / (2 * Math.max(q, 1e-4));
        [b0, b1, b2, a0, a1, a2] = [1, -2 * cos, 1, 1 + alpha, -2 * cos, 1 - alpha];
        break;
      }
      case 'allpass': {
        const alpha = sin / (2 * Math.max(q, 1e-4));
        [b0, b1, b2, a0, a1, a2] = [1 - alpha, -2 * cos, 1 + alpha, 1 + alpha, -2 * cos, 1 - alpha];
        break;
      }
      case 'peaking': {
        const alpha = sin / (2 * Math.max(q, 1e-4));
        [b0, b1, b2, a0, a1, a2] = [1 + alpha * A, -2 * cos, 1 - alpha * A, 1 + alpha / A, -2 * cos, 1 - alpha / A];
        break;
      }
      case 'lowshelf':
      case 'highshelf': {
        const alpha = (sin / 2) * Math.SQRT2;
        const k = 2 * Math.sqrt(A) * alpha;
        if (this.type === 'lowshelf') {
          [b0, b1, b2] = [A * (A + 1 - (A - 1) * cos + k), 2 * A * (A - 1 - (A + 1) * cos), A * (A + 1 - (A - 1) * cos - k)];
          [a0, a1, a2] = [A + 1 + (A - 1) * cos + k, -2 * (A - 1 + (A + 1) * cos), A + 1 + (A - 1) * cos - k];
        } else {
          [b0, b1, b2] = [A * (A + 1 + (A - 1) * cos + k), -2 * A * (A - 1 + (A + 1) * cos), A * (A + 1 + (A - 1) * cos - k)];
          [a0, a1, a2] = [A + 1 - (A - 1) * cos + k, 2 * (A - 1 - (A + 1) * cos), A + 1 - (A - 1) * cos - k];
        }
        break;
      }
    }
    return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
  }

  protected process(index: number): Signal {
    const input = this.mixInputs(index) ?? silence();
    const f = this.frequency.block(index);
    const d = this.detune.block(index);
    const q = this.Q.block(index);
    const g = this.gain.block(index);
    while (this.state.length < input.length) this.state.push({ x1: 0, x2: 0, y1: 0, y2: 0 });
    // Coefficients update every 16 frames: close enough for a test double.
    for (let start = 0; start < BLOCK; start += 16) {
      const k = this.coefficients(f[start]! * Math.pow(2, d[start]! / 1200), q[start]!, g[start]!);
      input.forEach((ch, c) => {
        const s = this.state[c]!;
        for (let i = start; i < start + 16; i++) {
          const x = ch[i]!;
          const y = k.b0 * x + k.b1 * s.x1 + k.b2 * s.x2 - k.a1 * s.y1 - k.a2 * s.y2;
          s.x2 = s.x1;
          s.x1 = x;
          s.y2 = s.y1;
          s.y1 = Math.abs(y) < 1e-30 ? 0 : y;
          ch[i] = y;
        }
      });
    }
    return input;
  }
}

export class FakeStereoPannerNode extends FakeNode {
  readonly pan = new FakeAudioParam(this.context, 0);
  protected process(index: number): Signal {
    const input = this.mixInputs(index);
    const L = new Float32Array(BLOCK);
    const R = new Float32Array(BLOCK);
    if (!input) return [L, R];
    const p = this.pan.block(index);
    for (let i = 0; i < BLOCK; i++) {
      const pan = Math.max(-1, Math.min(1, p[i]!));
      if (input.length === 1) {
        const x = (pan + 1) / 2;
        L[i] = input[0]![i]! * Math.cos((x * Math.PI) / 2);
        R[i] = input[0]![i]! * Math.sin((x * Math.PI) / 2);
      } else if (pan <= 0) {
        const x = pan + 1;
        L[i] = input[0]![i]! + input[1]![i]! * Math.cos((x * Math.PI) / 2);
        R[i] = input[1]![i]! * Math.sin((x * Math.PI) / 2);
      } else {
        L[i] = input[0]![i]! * Math.cos((pan * Math.PI) / 2);
        R[i] = input[1]![i]! + input[0]![i]! * Math.sin((pan * Math.PI) / 2);
      }
    }
    return [L, R];
  }
}

/** Direct convolution with the first 2048 taps of the impulse response, with Web Audio's normalisation. */
export class FakeConvolverNode extends FakeNode {
  normalize = true;
  private ir: Float32Array[] | null = null;
  private scale = 1;
  private history: Float32Array[] = [];
  static readonly MAX_TAPS = 2048;

  get buffer(): FakeAudioBuffer | null {
    return null;
  }
  set buffer(b: FakeAudioBuffer | null) {
    if (!b) {
      this.ir = null;
      return;
    }
    const taps = Math.min(b.length, FakeConvolverNode.MAX_TAPS);
    this.ir = Array.from({ length: b.numberOfChannels }, (_, c) => b.getChannelData(c).slice(0, taps));
    let scale = 1;
    if (this.normalize) {
      let power = 0;
      for (let c = 0; c < b.numberOfChannels; c++) for (const x of b.getChannelData(c)) power += x * x;
      power = Math.sqrt(power / (b.numberOfChannels * b.length));
      if (!Number.isFinite(power) || power < 0.000125) power = 0.000125;
      scale = (1 / power) * 0.00125 * (44100 / b.sampleRate);
    }
    this.scale = scale;
  }

  protected process(index: number): Signal {
    const ir = this.ir;
    const input = this.mixInputs(index) ?? silence();
    if (!ir) return silence(2);
    const taps = ir[0]!.length;
    const outChannels = Math.max(ir.length, input.length);
    while (this.history.length < input.length) this.history.push(new Float32Array(taps + BLOCK));
    const out = silence(outChannels);
    input.forEach((ch, c) => {
      const h = this.history[c]!;
      h.copyWithin(0, BLOCK);
      h.set(ch, taps);
    });
    for (let c = 0; c < outChannels; c++) {
      const h = this.history[Math.min(c, input.length - 1)]!;
      const k = ir[Math.min(c, ir.length - 1)]!;
      const o = out[c]!;
      for (let i = 0; i < BLOCK; i++) {
        let acc = 0;
        const end = taps + i;
        for (let j = 0; j < taps; j++) acc += k[j]! * h[end - j]!;
        o[i] = acc * this.scale;
      }
    }
    return out;
  }
}

export class FakeDestinationNode extends FakeNode {
  maxChannelCount = 2;
  protected process(index: number): Signal {
    return this.mixInputs(index) ?? silence();
  }
}

/** Decode a PCM (16, 24, 32-bit) or float32 WAV file. */
export function decodeWav(data: ArrayBuffer): FakeAudioBuffer {
  const view = new DataView(data);
  const tag = (o: number) => String.fromCharCode(view.getUint8(o), view.getUint8(o + 1), view.getUint8(o + 2), view.getUint8(o + 3));
  if (data.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('EncodingError: not a WAV file');
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  let offset = 12;
  while (offset + 8 <= data.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === 'fmt ') {
      fmt = { format: view.getUint16(body, true), channels: view.getUint16(body + 2, true), sampleRate: view.getUint32(body + 4, true), bits: view.getUint16(body + 14, true) };
    } else if (id === 'data' && fmt) {
      const bytes = fmt.bits / 8;
      const frames = Math.floor(size / (bytes * fmt.channels));
      const buffer = new FakeAudioBuffer({ numberOfChannels: fmt.channels, length: frames, sampleRate: fmt.sampleRate });
      for (let c = 0; c < fmt.channels; c++) {
        const ch = buffer.getChannelData(c);
        for (let i = 0; i < frames; i++) {
          const p = body + (i * fmt.channels + c) * bytes;
          if (fmt.format === 3) ch[i] = view.getFloat32(p, true);
          else if (fmt.bits === 16) ch[i] = view.getInt16(p, true) / 32768;
          else if (fmt.bits === 24) ch[i] = ((view.getUint8(p) | (view.getUint8(p + 1) << 8) | (view.getInt8(p + 2) << 16)) / 8388608);
          else if (fmt.bits === 32) ch[i] = view.getInt32(p, true) / 2147483648;
        }
      }
      return buffer;
    }
    offset = body + size + (size % 2);
  }
  throw new Error('EncodingError: WAV file without fmt or data chunk');
}

export class FakeOfflineAudioContext {
  readonly sampleRate: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly nodes = new Set<FakeNode>();
  readonly destination: FakeDestinationNode;
  currentTime = 0;
  state: 'suspended' | 'running' | 'closed' = 'suspended';

  constructor(numberOfChannels: number, length: number, sampleRate: number);
  constructor(options: { numberOfChannels?: number; length: number; sampleRate: number });
  constructor(a: number | { numberOfChannels?: number; length: number; sampleRate: number }, length?: number, sampleRate?: number) {
    const o = typeof a === 'number' ? { numberOfChannels: a, length: length!, sampleRate: sampleRate! } : a;
    this.numberOfChannels = o.numberOfChannels ?? 2;
    this.length = o.length;
    this.sampleRate = o.sampleRate;
    this.destination = new FakeDestinationNode(this);
  }

  createGain() {
    return new FakeGainNode(this);
  }
  createOscillator() {
    return new FakeOscillatorNode(this);
  }
  createConstantSource() {
    return new FakeConstantSourceNode(this);
  }
  createBufferSource() {
    return new FakeAudioBufferSourceNode(this);
  }
  createBiquadFilter() {
    return new FakeBiquadFilterNode(this);
  }
  createStereoPanner() {
    return new FakeStereoPannerNode(this);
  }
  createConvolver() {
    return new FakeConvolverNode(this);
  }
  createBuffer(numberOfChannels: number, length: number, sampleRate: number) {
    return new FakeAudioBuffer({ numberOfChannels, length, sampleRate });
  }
  createPeriodicWave(real: Float32Array | number[], imag: Float32Array | number[]) {
    const r = Float32Array.from(real);
    const i = Float32Array.from(imag);
    // Web Audio normalises a periodic wave so its peak is 1.
    let peak = 0;
    for (let s = 0; s < 512; s++) {
      let v = 0;
      for (let k = 1; k < i.length; k++) v += i[k]! * Math.sin((2 * Math.PI * k * s) / 512) + r[k]! * Math.cos((2 * Math.PI * k * s) / 512);
      peak = Math.max(peak, Math.abs(v));
    }
    if (peak > 0) for (let k = 0; k < i.length; k++) (r[k]! /= peak), (i[k]! /= peak);
    return { real: r, imag: i };
  }
  async decodeAudioData(data: ArrayBuffer) {
    return decodeWav(data);
  }

  /** Render the whole length. Like the real one, it can run once. */
  async startRendering(): Promise<FakeAudioBuffer> {
    if (this.state !== 'suspended') throw new Error('InvalidStateError: already rendered');
    this.state = 'running';
    const out = new FakeAudioBuffer({ numberOfChannels: this.numberOfChannels, length: this.length, sampleRate: this.sampleRate });
    const blocks = Math.ceil(this.length / BLOCK);
    for (let b = 0; b < blocks; b++) {
      this.currentTime = (b * BLOCK) / this.sampleRate;
      const s = this.destination.pull(b);
      for (let c = 0; c < this.numberOfChannels; c++) {
        const src = s[Math.min(c, s.length - 1)]!;
        const n = Math.min(BLOCK, this.length - b * BLOCK);
        out.getChannelData(c).set(src.subarray(0, n), b * BLOCK);
      }
      await Promise.resolve(); // let `ended` handlers run, like the real thing
    }
    this.currentTime = this.length / this.sampleRate;
    this.state = 'closed';
    return out;
  }
}

/** Encode mono or stereo float samples as a 16-bit PCM WAV file. */
export function encodeWav(channels: Float32Array[], sampleRate: number): ArrayBuffer {
  const frames = channels[0]!.length;
  const n = channels.length;
  const buffer = new ArrayBuffer(44 + frames * n * 2);
  const v = new DataView(buffer);
  const str = (o: number, s: string) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + frames * n * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, n, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * n * 2, true);
  v.setUint16(32, n * 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, frames * n * 2, true);
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < n; c++) {
      const x = Math.max(-1, Math.min(1, channels[c]![i]!));
      v.setInt16(44 + (i * n + c) * 2, Math.round(x * 32767), true);
    }
  }
  return buffer;
}

// ---------------------------------------------------------------------------
// Measuring helpers
// ---------------------------------------------------------------------------

export const toDb = (x: number) => 20 * Math.log10(Math.max(x, 1e-12));

/** Peak and RMS (both channels) of a buffer, optionally between two times in seconds. */
export function measure(buffer: FakeAudioBuffer, from = 0, to = buffer.duration) {
  const a = Math.max(0, Math.floor(from * buffer.sampleRate));
  const b = Math.min(buffer.length, Math.floor(to * buffer.sampleRate));
  let peak = 0;
  let sum = 0;
  let nan = false;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const d = buffer.getChannelData(c);
    for (let i = a; i < b; i++) {
      const x = d[i]!;
      if (!Number.isFinite(x)) nan = true;
      peak = Math.max(peak, Math.abs(x));
      sum += x * x;
    }
  }
  const rms = Math.sqrt(sum / Math.max(1, (b - a) * buffer.numberOfChannels));
  return { peak, rms, peakDb: toDb(peak), rmsDb: toDb(rms), nan };
}

/** Make a fake offline context typed as the real one, for instrument create(). */
export function offline(seconds: number, sampleRate = 8000) {
  const fake = new FakeOfflineAudioContext({ numberOfChannels: 2, length: Math.round(seconds * sampleRate), sampleRate });
  return { fake, ctx: fake as unknown as BaseAudioContext };
}
