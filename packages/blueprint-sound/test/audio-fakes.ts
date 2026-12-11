// A small fake AudioContext and phone APIs for the T02 tests (audio*.test.ts).
// Only what startAudio() touches. Not a test file itself.

import { vi, type Mock } from 'vitest';

export class FakeParam {
  value: number;
  calls: Array<[string, ...number[]]> = [];
  constructor(value: number) {
    this.value = value;
  }
  setValueAtTime(value: number, time: number) {
    this.calls.push(['setValueAtTime', value, time]);
    this.value = value;
    return this;
  }
  setTargetAtTime(target: number, time: number, timeConstant: number) {
    this.calls.push(['setTargetAtTime', target, time, timeConstant]);
    return this;
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.calls.push(['linearRampToValueAtTime', value, time]);
    return this;
  }
  cancelScheduledValues(time: number) {
    this.calls.push(['cancelScheduledValues', time]);
    return this;
  }
  cancelAndHoldAtTime(time: number) {
    this.calls.push(['cancelAndHoldAtTime', time]);
    return this;
  }
}

export class FakeNode {
  readonly outputs: FakeNode[] = [];
  disconnected = false;
  constructor(
    readonly kind: string,
    readonly context: FakeAudioContext,
  ) {}
  connect<T extends FakeNode>(destination: T): T {
    this.outputs.push(destination);
    return destination;
  }
  disconnect() {
    this.outputs.length = 0;
    this.disconnected = true;
  }
}

export class FakeGain extends FakeNode {
  readonly gain = new FakeParam(1);
  constructor(context: FakeAudioContext) {
    super('gain', context);
  }
}

export class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam(-24);
  readonly knee = new FakeParam(30);
  readonly ratio = new FakeParam(12);
  readonly attack = new FakeParam(0.003);
  readonly release = new FakeParam(0.25);
  constructor(context: FakeAudioContext) {
    super('compressor', context);
  }
}

export class FakeBufferSource extends FakeNode {
  buffer: unknown = null;
  started = false;
  onended: (() => void) | null = null;
  constructor(context: FakeAudioContext) {
    super('buffer-source', context);
  }
  start() {
    this.started = true;
  }
}

export class FakeAudioContext extends EventTarget {
  static instances: FakeAudioContext[] = [];
  /** When false, resume() stays pending, like iOS outside a tap. */
  static allowResume = true;

  state: string = 'suspended';
  sampleRate = 48000;
  currentTime = 0;
  readonly destination = new FakeNode('destination', this);
  readonly gains: FakeGain[] = [];
  compressor: FakeCompressor | null = null;
  readonly sources: FakeBufferSource[] = [];
  resumeCalls = 0;
  closeCalls = 0;

  constructor() {
    super();
    FakeAudioContext.instances.push(this);
  }

  static get last(): FakeAudioContext {
    const ctx = FakeAudioContext.instances.at(-1);
    if (!ctx) throw new Error('no FakeAudioContext yet');
    return ctx;
  }

  static reset() {
    FakeAudioContext.instances = [];
    FakeAudioContext.allowResume = true;
  }

  createGain() {
    const gain = new FakeGain(this);
    this.gains.push(gain);
    return gain;
  }
  createDynamicsCompressor() {
    this.compressor = new FakeCompressor(this);
    return this.compressor;
  }
  createBufferSource() {
    const source = new FakeBufferSource(this);
    this.sources.push(source);
    return source;
  }
  createBuffer(channels: number, length: number, sampleRate: number) {
    return { channels, length, sampleRate };
  }
  resume(): Promise<void> {
    this.resumeCalls++;
    if (this.state === 'closed') return Promise.reject(new Error('closed'));
    if (!FakeAudioContext.allowResume) return new Promise(() => {});
    return Promise.resolve().then(() => this.setState('running'));
  }
  suspend(): Promise<void> {
    return Promise.resolve().then(() => this.setState('suspended'));
  }
  close(): Promise<void> {
    this.closeCalls++;
    return Promise.resolve().then(() => this.setState('closed'));
  }
  /** Simulate the system: 'interrupted' (iOS call, Siri), 'suspended', 'running'. */
  setState(state: string) {
    if (this.state === state) return;
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

/** Install the fake as the page's AudioContext. */
export function installFakeAudio() {
  FakeAudioContext.reset();
  vi.stubGlobal('AudioContext', FakeAudioContext);
}

const definedOnNavigator: string[] = [];
const definedOnDocument: string[] = [];

/** Define (or override) a navigator property for one test. */
export function setNavigator(name: string, value: unknown) {
  Object.defineProperty(navigator, name, { value, configurable: true, writable: true });
  definedOnNavigator.push(name);
}

export function setVisibility(state: 'visible' | 'hidden', dispatch = true) {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  Object.defineProperty(document, 'hidden', { value: state === 'hidden', configurable: true });
  definedOnDocument.push('visibilityState', 'hidden');
  if (dispatch) document.dispatchEvent(new Event('visibilitychange'));
}

export const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
export const ANDROID_UA =
  'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36';

/** A Screen Wake Lock API fake. */
export function fakeWakeLock(options: { refuse?: boolean } = {}) {
  const sentinels: Array<EventTarget & { released: boolean; release: Mock<() => Promise<void>> }> = [];
  const request = vi.fn((type: string) => {
    if (type !== 'screen') return Promise.reject(new TypeError('type'));
    if (options.refuse) return Promise.reject(new DOMException('refused', 'NotAllowedError'));
    const sentinel = Object.assign(new EventTarget(), {
      released: false,
      release: vi.fn(() => {
        sentinel.released = true;
        sentinel.dispatchEvent(new Event('release'));
        return Promise.resolve();
      }),
    });
    sentinels.push(sentinel);
    return Promise.resolve(sentinel);
  });
  setNavigator('wakeLock', { request });
  return { request, sentinels };
}

/** Undo setNavigator, setVisibility and the stubbed globals. */
export function restorePage() {
  for (const name of definedOnNavigator.splice(0)) delete (navigator as unknown as Record<string, unknown>)[name];
  for (const name of definedOnDocument.splice(0)) delete (document as unknown as Record<string, unknown>)[name];
  vi.unstubAllGlobals();
  document.body.innerHTML = '';
  document.getElementById('blueprint-sound-tap-style')?.remove();
}

/** Let promise callbacks run. */
export async function flush(times = 5) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}
