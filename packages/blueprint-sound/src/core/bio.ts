import type {
  Bio,
  BioEventMap,
  BioFrame,
  BioStatus,
  ConnectOptions,
  ConnectionStatus,
  CrossEvent,
  CrossOptions,
  EventName,
  LostReason,
  ReadableName,
  SignalName,
  SimDataCommand,
  SimDataFrame,
  SimDataMessage,
  StateId,
  Unsubscribe,
} from '../contracts.js';
import { SIGNALS } from '../contracts.js';
import { LOST_ON_DETACH, normalise, rangeOf, stateIdOf } from '../schema/index.js';
import { FakeSimDataSocket } from '../fake/fake-socket.js';
import { Smoother } from './smoother.js';
import { watchCross } from './cross.js';
import { demoPreset, resolveUrl } from './url.js';

/** The part of the WebSocket interface the core uses. FakeSimDataSocket has it too. */
export interface SocketLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((event: unknown) => void) | null;
  onmessage: ((event: { data?: unknown }) => void) | null;
  onclose: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface CoreDeps {
  /** Opens a socket for a URL. Default: FakeSimDataSocket for `demo:` URLs, the global WebSocket otherwise. */
  openSocket?: (url: string) => SocketLike;
  /** Monotonic internal time in seconds. Default: performance.now() / 1000. */
  now?: () => number;
  /** Page location for URL resolution. Default: globalThis.location. */
  location?: Location;
  /** Scheduler period in ms. Default 10. Tests raise it to mimic Chrome's throttling of hidden pages. */
  schedulerMs?: number;
}

const SCHEDULER_MS = 10;
const RECONNECT_MIN = 0.5;
const RECONNECT_MAX = 5;
/** Give up on a socket that has not opened after this many seconds, and retry. */
const CONNECT_TIMEOUT = 5;
const DEFAULT_BREATH_RATE = 12;

const PATHS: Record<SignalName, (f: SimDataFrame) => number> = {
  breath: (f) => f.biometrics.respiration.value,
  bpm: (f) => f.biometrics.hrv.bpm,
  rmssd: (f) => f.biometrics.hrv.rmssd,
  coherence: (f) => f.biometrics.hrv.coherence,
  delta: (f) => f.biometrics.eeg.delta,
  theta: (f) => f.biometrics.eeg.theta,
  alpha: (f) => f.biometrics.eeg.alpha,
  smr: (f) => f.biometrics.eeg.smr,
  beta: (f) => f.biometrics.eeg.beta,
  gamma: (f) => f.biometrics.eeg.gamma,
  'eda.tonic': (f) => f.biometrics.eda.tonic,
  'eda.phasic': (f) => f.biometrics.eda.phasic,
  calm: (f) => f.states.calm_index,
  focus: (f) => f.states.focus_index,
};

function defaultOpenSocket(url: string): SocketLike {
  if (url.startsWith('demo:')) return new FakeSimDataSocket(url) as unknown as SocketLike;
  const WS = (globalThis as { WebSocket?: new (url: string) => SocketLike }).WebSocket;
  if (!WS) throw new Error('blueprint-sound: this environment has no WebSocket (use Node 22 or newer, or a browser)');
  return new WS(url);
}

const isFrame = (m: unknown): m is SimDataFrame =>
  typeof m === 'object' && m !== null && 'biometrics' in m && 'states' in m;

/** Breath phase 0–1 from SimData's breath value and flag: 0 = inhale starts, 0.5 = exhale starts. */
export function breathPhaseOf(value: number, phase: 'inhale' | 'exhale'): number {
  const x = Math.acos(Math.min(1, Math.max(-1, 1 - 2 * value))) / Math.PI; // 0 empty … 1 full
  return phase === 'inhale' ? x / 2 : 1 - x / 2;
}

/** The core behind connect(). Exported for tests; students use connect(). */
export class BioCore implements Bio {
  private readonly options: Required<Omit<ConnectOptions, 'url' | 'demo' | 'fallbackToDemo'>> &
    Pick<ConnectOptions, 'fallbackToDemo'>;
  private readonly openSocket: (url: string) => SocketLike;
  private readonly now: () => number;
  private externalClock: (() => number) | null = null;

  private url: string;
  private socket: SocketLike | null = null;
  private closed = false;
  private reconnectDelay = RECONNECT_MIN;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly scheduler: ReturnType<typeof setInterval>;

  private connection: ConnectionStatus = 'connecting';
  private simPaused = false;
  private frozenSince = -1;
  private lastBiometrics = '';
  private lastFrameAt = -1;
  private everHadFrame = false;
  private currentStatus: BioStatus;
  private lastFrame: BioFrame | null = null;

  private readonly smoothers = new Map<ReadableName, Smoother>();
  private breathPhase = 0;
  private breathRate = Number.NaN;
  private lastTurn: Record<'inhale' | 'exhale', number> = { inhale: -1, exhale: -1 };

  // Heart clock (internal time).
  private lastBeat = -1;
  private beatCount = 0;

  // EDA burst detector.
  private edaArmed = true;

  private readonly listeners = new Map<string, Set<(arg: never) => void>>();

  constructor(options: ConnectOptions = {}, deps: CoreDeps = {}) {
    this.options = {
      smoothing: options.smoothing ?? 0.15,
      lookahead: options.lookahead ?? 0.05,
      staleAfter: options.staleAfter ?? 1,
      fallbackToDemo: options.fallbackToDemo ?? false,
    };
    this.openSocket = deps.openSocket ?? defaultOpenSocket;
    this.now = deps.now ?? (() => performance.now() / 1000);
    this.url = resolveUrl(options, deps.location ?? globalThis.location);
    for (const name of [...SIGNALS, 'breath.rate'] as ReadableName[]) {
      this.smoothers.set(name, new Smoother(this.options.smoothing));
    }
    this.currentStatus = this.computeStatus();
    this.scheduler = setInterval(() => this.tick(), deps.schedulerMs ?? SCHEDULER_MS);
    const fallback = this.options.fallbackToDemo;
    if (typeof fallback === 'number' && !demoPreset(this.url)) {
      this.fallbackTimer = setTimeout(() => {
        if (!this.everHadFrame && !this.closed) this.switchTo('demo:baseline');
      }, fallback * 1000);
    }
    this.open();
  }

  // ---------------------------------------------------------------- public API

  get status(): BioStatus {
    return this.currentStatus;
  }

  get frame(): BioFrame | null {
    return this.lastFrame;
  }

  value(name: ReadableName): number {
    const t = this.now();
    if (name === 'heart.phase') return this.heartPhase(t);
    if (name === 'breath.phase') return this.breathPhase;
    const s = this.smoothers.get(name);
    if (!s) throw new Error(`blueprint-sound: unknown signal '${name}'`);
    if (name === 'breath.rate' && !s.ready) return DEFAULT_BREATH_RATE;
    const v = s.read(t);
    return Number.isNaN(v) ? rangeOf(name)[0] : v;
  }

  n(name: ReadableName): number {
    if (name === 'heart.phase' || name === 'breath.phase') return this.value(name);
    return normalise(name, this.value(name));
  }

  lost(name: SignalName): LostReason | null {
    return this.currentStatus.lost[name] ?? null;
  }

  on<E extends EventName>(event: E, callback: (event: BioEventMap[E]) => void): Unsubscribe {
    return this.listen(event, callback);
  }

  onCross(signal: ReadableName, level: number | CrossOptions, callback: (event: CrossEvent) => void): Unsubscribe {
    return watchCross(this, signal, level, callback);
  }

  onFrame(callback: (frame: BioFrame) => void): Unsubscribe {
    return this.listen('frame', callback);
  }

  onStatus(callback: (status: BioStatus) => void): Unsubscribe {
    return this.listen('status', callback);
  }

  clock(): number {
    return this.externalClock ? this.externalClock() : this.now();
  }

  useClock(clock: () => number): void {
    this.externalClock = clock;
  }

  send(command: SimDataCommand): void {
    if (this.socket && this.socket.readyState === 1) {
      this.socket.send(JSON.stringify(command));
    } else {
      console.warn('blueprint-sound: not connected to SimData, command not sent', command);
    }
  }

  close(): void {
    this.closed = true;
    clearInterval(this.scheduler);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.fallbackTimer) clearTimeout(this.fallbackTimer);
    this.dropSocket();
    this.connection = 'disconnected';
    this.updateStatus();
    this.listeners.clear();
  }

  // ---------------------------------------------------------------- connection

  private open(): void {
    if (this.closed) return;
    let socket: SocketLike;
    try {
      socket = this.openSocket(this.url);
    } catch (err) {
      console.warn('blueprint-sound: cannot open', this.url, err);
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;
    const fail = () => {
      if (this.socket !== socket) return;
      this.dropSocket();
      this.connection = 'disconnected';
      this.updateStatus();
      this.scheduleReconnect();
    };
    this.openTimer = setTimeout(() => {
      if (socket.readyState !== 1) fail();
    }, CONNECT_TIMEOUT * 1000);
    socket.onopen = () => {
      if (this.openTimer) clearTimeout(this.openTimer);
      this.openTimer = null;
      this.reconnectDelay = RECONNECT_MIN;
    };
    socket.onmessage = (e) => this.onMessage(e.data);
    // Browsers fire close after an error, but Node 22's WebSocket fires only error on a
    // refused connection (readyState stays 0), so treat an error before open as a close.
    socket.onerror = () => {
      if (socket.readyState !== 1) fail();
    };
    socket.onclose = fail;
  }

  /** Detach and close the current socket without triggering a reconnect. */
  private dropSocket(): void {
    if (this.openTimer) clearTimeout(this.openTimer);
    this.openTimer = null;
    const s = this.socket;
    this.socket = null;
    if (!s) return;
    s.onopen = null;
    s.onmessage = null;
    s.onerror = null;
    s.onclose = null;
    try {
      s.close();
    } catch {
      /* already closed */
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.reconnectTimer) return;
    const delay = this.reconnectDelay;
    this.reconnectDelay = Math.min(RECONNECT_MAX, delay * 2);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.open();
    }, delay * 1000);
  }

  private switchTo(url: string): void {
    this.url = url;
    this.dropSocket();
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.reconnectDelay = RECONNECT_MIN;
    this.open();
    this.updateStatus();
  }

  private onMessage(data: unknown): void {
    let msg: SimDataMessage;
    try {
      msg = JSON.parse(String(data)) as SimDataMessage;
    } catch {
      return;
    }
    if (isFrame(msg)) {
      this.onSimFrame(msg);
    } else if (msg && typeof msg === 'object' && 'type' in msg) {
      if (msg.type === 'SIMDATA_INIT' || msg.type === 'CONTROL_STATE') {
        this.simPaused = Boolean(msg.isPaused);
        this.updateStatus();
      }
    }
  }

  // ---------------------------------------------------------------- frames

  private onSimFrame(raw: SimDataFrame): void {
    const t = this.now();
    const prev = this.lastFrame;
    this.lastFrameAt = t;
    this.everHadFrame = true;
    this.connection = 'live';

    // Frozen frames also mean "paused" (for clients that missed CONTROL_STATE).
    const bio = JSON.stringify(raw.biometrics);
    if (bio === this.lastBiometrics) {
      if (this.frozenSince < 0) this.frozenSince = t;
    } else {
      this.frozenSince = -1;
      this.lastBiometrics = bio;
    }

    const values = {} as Record<SignalName, number>;
    const n = {} as Record<SignalName, number>;
    for (const name of SIGNALS) {
      const v = Number(PATHS[name](raw));
      values[name] = v;
      n[name] = normalise(name, v);
    }
    const state = raw.states.state_name;
    const frame: BioFrame = {
      time: this.toClock(t),
      raw,
      values,
      n,
      breathPhase: raw.biometrics.respiration.phase,
      state,
      stateId: stateIdOf(state),
      stage: raw.states.stage_name,
      artifact: raw.states.artifact_flag,
    };
    this.lastFrame = frame;

    const wasPaused = this.currentStatus.paused || this.currentStatus.connection !== 'live';
    this.updateStatus();
    const status = this.currentStatus;
    if (wasPaused && !status.paused) this.lastBeat = -1; // restart the heart clock cleanly

    // Smoothing targets: lost signals hold their last good value.
    for (const name of SIGNALS) {
      if (!status.lost[name]) this.smoothers.get(name)!.set(values[name], t);
    }
    if (!status.lost.breath) this.breathPhase = breathPhaseOf(values.breath, frame.breathPhase);

    if (prev && !status.paused) this.emitFrameEvents(prev, frame, t);
    this.emit('frame', frame);
    // Also schedule beats on every frame: hidden pages (a bridge page behind a DAW) get
    // their timers throttled to once per second, but WebSocket messages keep arriving at
    // 30 Hz, and the lookahead (0.05 s) is longer than the gap between frames.
    this.tick();
  }

  private emitFrameEvents(prev: BioFrame, frame: BioFrame, t: number): void {
    const time = this.toClock(t);
    const status = this.currentStatus;
    if (frame.state !== prev.state) {
      this.emit('state.change', { time, from: prev.state, to: frame.state, fromId: prev.stateId, toId: frame.stateId as StateId });
    }
    if (frame.stage !== prev.stage) this.emit('stage.change', { time, from: prev.stage, to: frame.stage });
    if (frame.artifact && !prev.artifact) this.emit('artifact.on', { time });
    if (!frame.artifact && prev.artifact) this.emit('artifact.off', { time });

    if (frame.breathPhase !== prev.breathPhase && !status.lost.breath) {
      const kind = frame.breathPhase;
      const before = this.lastTurn[kind];
      this.lastTurn[kind] = t;
      if (before >= 0 && t - before > 0.5) {
        const rate = 60 / (t - before);
        this.breathRate = Number.isNaN(this.breathRate) ? rate : 0.5 * this.breathRate + 0.5 * rate;
        this.smoothers.get('breath.rate')!.set(this.breathRate, t);
      }
      this.emit(kind === 'inhale' ? 'breath.in' : 'breath.out', { time, rate: this.breathRate });
    }

    const phasic = frame.values['eda.phasic'];
    if (status.lost['eda.phasic']) {
      this.edaArmed = true;
    } else if (this.edaArmed && phasic > 0.05) {
      this.edaArmed = false;
      this.emit('eda.burst', { time, level: phasic });
    } else if (phasic < 0.02) {
      this.edaArmed = true;
    }
  }

  // ---------------------------------------------------------------- scheduler

  private tick(): void {
    const t = this.now();
    if (this.lastFrameAt >= 0) this.updateStatus();
    const status = this.currentStatus;
    if (status.lost.bpm || status.paused) return;

    const bpm = this.value('bpm');
    if (!(bpm > 0)) return;
    const period = 60 / bpm;
    if (this.lastBeat < 0) {
      this.lastBeat = t; // first beat after one period
      return;
    }
    let next = this.lastBeat + period;
    if (next < t - 0.25) next = t; // after a stall, do not fire a burst of late beats
    while (next <= t + this.options.lookahead) {
      this.lastBeat = next;
      this.beatCount += 1;
      this.emit('heartbeat', {
        time: this.toClock(next),
        bpm,
        count: this.beatCount,
        strength: this.n('coherence'),
      });
      next = this.lastBeat + period;
    }
  }

  private heartPhase(t: number): number {
    if (this.lastBeat < 0) return 0;
    const bpm = this.value('bpm');
    const x = (t - this.lastBeat) / (60 / bpm);
    return ((x % 1) + 1) % 1;
  }

  // ---------------------------------------------------------------- status

  private computeStatus(): BioStatus {
    const t = this.now();
    const frame = this.lastFrame;
    const stale = this.lastFrameAt < 0 || t - this.lastFrameAt > this.options.staleAfter;
    const frozen = this.frozenSince >= 0 && t - this.frozenSince >= this.options.staleAfter;
    const paused = this.connection === 'live' && !stale && (this.simPaused || frozen);
    const eeg = frame?.raw.biometrics.eeg;
    const detached = Boolean(
      frame && frame.artifact && eeg && eeg.alpha === 0 && eeg.beta === 0 && eeg.theta === 0 && eeg.delta === 0,
    );

    const lost: Partial<Record<SignalName, LostReason>> = {};
    const reason: LostReason | null =
      this.connection !== 'live' || stale ? 'disconnected' : paused ? 'paused' : null;
    if (reason) {
      for (const name of SIGNALS) lost[name] = reason;
    } else if (detached) {
      for (const name of LOST_ON_DETACH) lost[name] = 'detached';
    }
    return {
      connection: this.connection === 'live' && stale ? 'disconnected' : this.connection,
      source: demoPreset(this.url) ? 'demo' : 'simdata',
      url: this.url,
      paused,
      detached,
      lost,
    };
  }

  private updateStatus(): void {
    const next = this.computeStatus();
    if (JSON.stringify(next) !== JSON.stringify(this.currentStatus)) {
      this.currentStatus = next;
      this.emit('status', next);
    }
  }

  // ---------------------------------------------------------------- helpers

  private toClock(internal: number): number {
    if (!this.externalClock) return internal;
    return internal + (this.externalClock() - this.now());
  }

  private listen(kind: string, callback: (arg: never) => void): Unsubscribe {
    let set = this.listeners.get(kind);
    if (!set) this.listeners.set(kind, (set = new Set()));
    set.add(callback);
    return () => set.delete(callback);
  }

  private emit(kind: string, payload: unknown): void {
    const set = this.listeners.get(kind);
    if (!set) return;
    for (const cb of [...set]) {
      try {
        (cb as (arg: unknown) => void)(payload);
      } catch (err) {
        console.error(`blueprint-sound: a '${kind}' listener threw`, err);
      }
    }
  }
}
