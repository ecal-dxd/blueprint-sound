/**
 * A browser and Node stand-in for `new WebSocket('ws://127.0.0.1:8081')`.
 * It speaks SimData's protocol (SIMDATA_INIT, then 30 frames per second,
 * CONTROL_STATE on pause and speed changes) from a SimDataSimulator.
 *
 * It implements the parts of the WebSocket interface the toolkit uses:
 * readyState, send, close, onopen/onmessage/onclose/onerror and
 * addEventListener/removeEventListener for 'open' | 'message' | 'close' | 'error'.
 */
import type { PresetKey, SimDataCommand } from '../contracts.js';
import { SimDataSimulator } from './simulator.js';

type Kind = 'open' | 'message' | 'close' | 'error';
type Listener = (event: { data?: string; type: Kind }) => void;

export interface FakeSocketOptions {
  preset?: PresetKey;
  seed?: number;
  /** Frames per second. Default 30, like SimData. */
  rate?: number;
}

export class FakeSimDataSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readonly url: string;
  readyState = 0;
  readonly simulator: SimDataSimulator;

  onopen: Listener | null = null;
  onmessage: Listener | null = null;
  onclose: Listener | null = null;
  onerror: Listener | null = null;

  private readonly listeners: Record<Kind, Set<Listener>> = {
    open: new Set(),
    message: new Set(),
    close: new Set(),
    error: new Set(),
  };
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(url = 'demo:', options: FakeSocketOptions = {}) {
    this.url = url;
    const fromUrl = url.startsWith('demo:') ? (url.slice(5) as PresetKey) : undefined;
    this.simulator = new SimDataSimulator({ preset: options.preset ?? (fromUrl || 'baseline'), seed: options.seed });
    const period = 1000 / (options.rate ?? 30);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.emit('open');
      this.emit('message', JSON.stringify(this.simulator.init()));
      let last = Date.now();
      this.timer = setInterval(() => {
        const now = Date.now();
        const frame = this.simulator.tick((now - last) / 1000, now);
        last = now;
        this.emit('message', JSON.stringify(frame));
      }, period);
    }, 0);
  }

  send(data: string): void {
    if (this.readyState !== 1) throw new Error('FakeSimDataSocket is not open');
    let cmd: SimDataCommand;
    try {
      cmd = JSON.parse(data) as SimDataCommand;
    } catch {
      return; // SimData ignores malformed messages
    }
    const reply = this.simulator.command(cmd);
    if (reply) this.emit('message', JSON.stringify(reply));
  }

  close(): void {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.emit('close');
  }

  addEventListener(kind: Kind, listener: Listener): void {
    this.listeners[kind].add(listener);
  }

  removeEventListener(kind: Kind, listener: Listener): void {
    this.listeners[kind].delete(listener);
  }

  private emit(kind: Kind, data?: string) {
    const event = { type: kind, data };
    const handler = this[`on${kind}` as const];
    handler?.(event);
    for (const l of this.listeners[kind]) l(event);
  }
}
