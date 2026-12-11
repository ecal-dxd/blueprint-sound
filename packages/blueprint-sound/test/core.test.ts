import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BioCore, type SocketLike } from '../src/core/bio.js';
import { resolveUrl } from '../src/core/url.js';
import { breathPhaseOf } from '../src/core/bio.js';
import { FakeSimDataSocket } from '../src/fake/fake-socket.js';
import type { BioStatus, PresetKey } from '../src/contracts.js';

let sockets: FakeSimDataSocket[] = [];
const fakeOpen = (preset: PresetKey = 'baseline') => (url: string): SocketLike => {
  const s = new FakeSimDataSocket(url, { preset, seed: 7 });
  sockets.push(s);
  return s as unknown as SocketLike;
};
const now = () => Date.now() / 1000;

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
  sockets = [];
});
afterEach(() => {
  vi.useRealTimers();
});

function make(preset: PresetKey = 'baseline', extra = {}) {
  return new BioCore({ url: 'ws://test', ...extra }, { openSocket: fakeOpen(preset), now });
}

describe('connect()', () => {
  it('goes live and reads smoothed signals in units and 0–1', () => {
    const bio = make('stress');
    expect(bio.status.connection).toBe('connecting');
    vi.advanceTimersByTime(5000);
    expect(bio.status.connection).toBe('live');
    expect(bio.status.source).toBe('simdata');
    expect(bio.status.lost).toEqual({});
    expect(bio.value('bpm')).toBeGreaterThan(85);
    expect(bio.n('bpm')).toBeGreaterThan(0.4);
    expect(bio.n('beta')).toBeGreaterThan(0.6);
    expect(bio.frame?.state).toBe('Cognitive Stress / Overload');
    expect(bio.frame?.stateId).toBe(2);
    bio.close();
  });

  it('beats in time with bpm', () => {
    const bio = make('baseline');
    const beats: number[] = [];
    let bpmSum = 0;
    let frames = 0;
    bio.on('heartbeat', (b) => beats.push(b.time));
    bio.onFrame((f) => {
      bpmSum += f.values.bpm;
      frames++;
    });
    vi.advanceTimersByTime(61_000);
    const meanBpm = bpmSum / frames;
    expect(Math.abs(beats.length - meanBpm)).toBeLessThan(3);
    // Events fire at most the lookahead before their time.
    for (let i = 1; i < beats.length; i++) expect(beats[i]! - beats[i - 1]!).toBeGreaterThan(0.5);
    expect(bio.value('heart.phase')).toBeGreaterThanOrEqual(0);
    expect(bio.value('heart.phase')).toBeLessThan(1);
    bio.close();
  });

  it('keeps beats on time when timers are throttled (hidden page), thanks to frames', () => {
    const bio = new BioCore({ url: 'ws://test' }, { openSocket: fakeOpen('baseline'), now, schedulerMs: 1000 });
    const beats: number[] = [];
    let bpmSum = 0;
    let frames = 0;
    bio.on('heartbeat', (b) => beats.push(b.time));
    bio.onFrame((f) => {
      bpmSum += f.values.bpm;
      frames++;
    });
    vi.advanceTimersByTime(61_000);
    expect(Math.abs(beats.length - bpmSum / frames)).toBeLessThan(3);
    const gaps = beats.slice(1).map((t, i) => t - beats[i]!);
    // With only the 1 s timer, gaps would snap to whole seconds; with frames they follow bpm.
    expect(gaps.filter((g) => Math.abs(g - Math.round(g)) > 0.05).length).toBeGreaterThan(gaps.length / 2);
    bio.close();
  });

  it('alternates breath events and estimates the breath rate', () => {
    const bio = make('stress'); // 18 breaths per minute
    const turns: string[] = [];
    bio.on('breath.in', () => turns.push('in'));
    bio.on('breath.out', () => turns.push('out'));
    vi.advanceTimersByTime(40_000);
    expect(turns.length).toBeGreaterThan(15);
    for (let i = 1; i < turns.length; i++) expect(turns[i]).not.toBe(turns[i - 1]);
    expect(bio.value('breath.rate')).toBeGreaterThan(12);
    expect(bio.value('breath.rate')).toBeLessThan(26);
    bio.close();
  });

  it('marks every signal lost while paused, holds values and stops the heart', () => {
    const bio = make('baseline');
    const statuses: BioStatus[] = [];
    bio.onStatus((s) => statuses.push(s));
    vi.advanceTimersByTime(3000);
    const held = bio.value('bpm');
    bio.send({ type: 'SET_PAUSED', paused: true });
    vi.advanceTimersByTime(100);
    expect(bio.status.paused).toBe(true);
    expect(bio.lost('bpm')).toBe('paused');
    expect(bio.lost('alpha')).toBe('paused');
    let beats = 0;
    bio.on('heartbeat', () => beats++);
    vi.advanceTimersByTime(5000);
    expect(beats).toBe(0);
    expect(Math.abs(bio.value('bpm') - held)).toBeLessThan(3);
    bio.send({ type: 'SET_PAUSED', paused: false });
    vi.advanceTimersByTime(3000);
    expect(bio.status.paused).toBe(false);
    expect(beats).toBeGreaterThan(1);
    expect(statuses.some((s) => s.paused)).toBe(true);
    bio.close();
  });

  it('marks EEG and EDA lost on detach, keeps heart and breath, never drops to 0', () => {
    const bio = make('meditation');
    vi.advanceTimersByTime(3000);
    const alpha = bio.value('alpha');
    bio.send({ type: 'TRIGGER_ARTIFACT', artifact: 'detach' });
    vi.advanceTimersByTime(3000);
    expect(bio.status.detached).toBe(true);
    expect(bio.lost('alpha')).toBe('detached');
    expect(bio.lost('eda.tonic')).toBe('detached');
    expect(bio.lost('calm')).toBe('detached');
    expect(bio.lost('bpm')).toBeNull();
    expect(bio.lost('breath')).toBeNull();
    expect(bio.value('alpha')).toBeCloseTo(alpha, 1);
    expect(bio.value('eda.tonic')).toBeGreaterThan(1);
    bio.send({ type: 'TRIGGER_ARTIFACT', artifact: 'none' });
    vi.advanceTimersByTime(1000);
    expect(bio.status.detached).toBe(false);
    expect(bio.lost('alpha')).toBeNull();
    bio.close();
  });

  it('emits artifact, state and EDA burst events', () => {
    const bio = make('baseline');
    const seen: string[] = [];
    for (const e of ['artifact.on', 'artifact.off', 'state.change', 'eda.burst'] as const) bio.on(e, () => seen.push(e));
    vi.advanceTimersByTime(2000);
    bio.send({ type: 'TRIGGER_ARTIFACT', artifact: 'clench' });
    vi.advanceTimersByTime(3000);
    bio.send({ type: 'SET_PRESET', preset: 'stress' });
    vi.advanceTimersByTime(1000);
    expect(seen).toContain('artifact.on');
    expect(seen).toContain('artifact.off');
    expect(seen).toContain('eda.burst');
    expect(seen).toContain('state.change');
    bio.close();
  });

  it('reports disconnection, keeps values and reconnects', () => {
    const bio = make('baseline');
    vi.advanceTimersByTime(2000);
    const bpm = bio.value('bpm');
    sockets[0]!.close();
    vi.advanceTimersByTime(10);
    expect(bio.status.connection).toBe('disconnected');
    expect(bio.lost('bpm')).toBe('disconnected');
    expect(Math.abs(bio.value('bpm') - bpm)).toBeLessThan(3);
    vi.advanceTimersByTime(2000);
    expect(sockets.length).toBeGreaterThan(1);
    expect(bio.status.connection).toBe('live');
    expect(bio.lost('bpm')).toBeNull();
    bio.close();
  });

  it('retries when a socket only reports an error (Node) or never opens', () => {
    let attempts = 0;
    const errorOnly = (): SocketLike => {
      attempts++;
      const s = { readyState: 0, send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null } as SocketLike;
      // Like Node 22 on a refused connection: error, no close, readyState stays 0.
      if (attempts <= 2) setTimeout(() => s.onerror?.({}), 5);
      // The third attempt hangs: no event at all, so the connect timeout must retry.
      return s;
    };
    const bio = new BioCore({ url: 'ws://refused' }, { openSocket: errorOnly, now });
    vi.advanceTimersByTime(2000);
    expect(attempts).toBe(3);
    expect(bio.status.connection).toBe('disconnected');
    vi.advanceTimersByTime(7000);
    expect(attempts).toBe(4);
    bio.close();
  });

  it('falls back to the demo when SimData never answers', () => {
    const dead = (): SocketLike => {
      const s = { readyState: 0, send() {}, close() {}, onopen: null, onmessage: null, onclose: null, onerror: null } as SocketLike;
      setTimeout(() => s.onclose?.({}), 5);
      return s;
    };
    const bio = new BioCore(
      { url: 'ws://nowhere', fallbackToDemo: 2 },
      { openSocket: (url) => (url.startsWith('demo:') ? (new FakeSimDataSocket(url) as unknown as SocketLike) : dead()), now },
    );
    vi.advanceTimersByTime(1500);
    expect(bio.status.connection).toBe('disconnected');
    vi.advanceTimersByTime(2000);
    expect(bio.status.source).toBe('demo');
    expect(bio.status.connection).toBe('live');
    bio.close();
  });

  it('puts event times on the clock given by useClock', () => {
    const bio = make('baseline');
    bio.useClock(() => Date.now() / 1000 - 999_000);
    const times: number[] = [];
    bio.on('heartbeat', (b) => times.push(b.time));
    vi.advanceTimersByTime(5000);
    expect(times.length).toBeGreaterThan(2);
    for (const t of times) expect(t).toBeLessThan(10);
    bio.close();
  });
});

describe('resolveUrl', () => {
  const loc = (href: string) => new URL(href) as unknown as Location;
  it('follows the documented order', () => {
    expect(resolveUrl({ demo: true })).toBe('demo:baseline');
    expect(resolveUrl({ demo: 'stress' })).toBe('demo:stress');
    expect(resolveUrl({ url: 'ws://x:1' }, loc('http://192.168.1.5:8080/'))).toBe('ws://x:1');
    expect(resolveUrl({}, loc('http://192.168.1.5:8080/?simdata=ws://y:2'))).toBe('ws://y:2');
    expect(resolveUrl({}, loc('http://192.168.1.5:8080/'))).toBe('ws://192.168.1.5:8080/simdata');
    expect(resolveUrl({}, loc('http://localhost:5173/'))).toBe('ws://127.0.0.1:8081');
    expect(resolveUrl({}, loc('https://ecal-dxd.github.io/blueprint-sound/player/'))).toBe('ws://127.0.0.1:8081');
    expect(resolveUrl({}, undefined)).toBe('ws://127.0.0.1:8081');
  });
});

describe('breathPhaseOf', () => {
  it('runs 0 → 0.5 on inhale and 0.5 → 1 on exhale', () => {
    expect(breathPhaseOf(0, 'inhale')).toBeCloseTo(0);
    expect(breathPhaseOf(1, 'inhale')).toBeCloseTo(0.5);
    expect(breathPhaseOf(1, 'exhale')).toBeCloseTo(0.5);
    expect(breathPhaseOf(0, 'exhale')).toBeCloseTo(1);
    expect(breathPhaseOf(0.5, 'inhale')).toBeCloseTo(0.25);
  });
});
