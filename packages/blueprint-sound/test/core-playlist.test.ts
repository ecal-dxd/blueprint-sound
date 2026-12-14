// Playlists: reading SimData's playlist_state, the step event, the playlist
// commands, the list of playlists, and the fake SimData playing them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  DEMO_PLAYLISTS,
  listPlaylists,
  onPlaylistStep,
  parsePlaylist,
  playlistOf,
  playlistOfFrame,
  playlistsUrl,
  presetOfStep,
  seekPlaylistStep,
  startPlaylist,
} from 'blueprint-sound';
import type { BioFrame, PlaylistStepEvent, SimDataFrame, SimDataPlaylist } from 'blueprint-sound';
import { SimDataSimulator } from '../src/fake/simulator.js';
import { startServer, type ServeHandle } from '../src/node/server.js';
import { FakeBio } from './scene-helpers.js';

/** SimData's own example playlist shape (docs/simdata-protocol.md §3.2), short steps. */
const PLAYLIST: SimDataPlaylist = {
  id: 'test_playlist',
  name: 'Test playlist',
  loop: true,
  transitionType: 'smooth',
  transitionDuration: 3,
  steps: [
    { id: 'a', name: 'Calm State', recordingFile: 'meditation_deep_flow.json', durationSeconds: 10 },
    { id: 'b', name: 'High Arousal', recordingFile: 'cognitive_stress_overload.json', durationSeconds: 5 },
    { id: 'c', name: 'Dropout', recordingFile: 'sensor_artifact_dropout.json', durationSeconds: 5 },
  ],
};

/** Run the simulator for `seconds` at 30 Hz; returns the last frame. */
function run(sim: SimDataSimulator, seconds: number): SimDataFrame {
  let frame = sim.tick(1 / 30);
  for (let i = 1; i < Math.round(seconds * 30); i++) frame = sim.tick(1 / 30);
  return frame;
}

describe('the fake SimData plays playlists', () => {
  it('adds playlist_state in playlist mode, as SimData does', () => {
    const sim = new SimDataSimulator({ seed: 3 });
    expect(run(sim, 0.1).playlist_state).toBeUndefined();
    sim.command({ type: 'SET_PLAYLIST', playlist: PLAYLIST });
    const f = run(sim, 2);
    expect(f.mode).toBe('playlist');
    expect(f.states.stage_name).toBe('Stage 1/3: Calm State');
    expect(f.states.state_name).toBe('Calm State');
    expect(f.playlist_state).toMatchObject({
      isActive: true,
      playlistId: 'test_playlist',
      playlistName: 'Test playlist',
      currentStepIndex: 0,
      totalSteps: 3,
      currentStepName: 'Calm State',
      recordingFile: 'meditation_deep_flow.json',
      stepDurationSeconds: 10,
      totalPlaylistSeconds: 20,
      isTransitioning: false,
    });
    expect(f.playlist_state!.stepElapsedSeconds).toBeCloseTo(2, 0);
  });

  it('goes on to the next step, crossfading, and loops; speed makes steps shorter', () => {
    const sim = new SimDataSimulator({ seed: 3 });
    sim.command({ type: 'SET_PLAYLIST', playlist: PLAYLIST });
    let f = run(sim, 10.1);
    expect(f.playlist_state).toMatchObject({ currentStepIndex: 1, isTransitioning: true });
    expect(f.states.stage_name).toBe('Stage 2/3: High Arousal');
    f = run(sim, 3);
    expect(f.playlist_state!.isTransitioning).toBe(false);
    sim.command({ type: 'SET_SPEED', speed: 5 });
    f = run(sim, 2.1); // 10.5 s of SimData time: steps 2 and 3 are over
    expect(f.playlist_state!.currentStepIndex).toBe(0);
    expect(f.playlist_state!.playlistElapsedSeconds).toBeGreaterThan(20);
  });

  it('stays on the last step of a playlist that does not loop', () => {
    const sim = new SimDataSimulator({ seed: 3 });
    sim.command({ type: 'SET_PLAYLIST', playlist: { ...PLAYLIST, loop: false } });
    sim.command({ type: 'SET_SPEED', speed: 10 });
    const f = run(sim, 3);
    expect(f.playlist_state!.currentStepIndex).toBe(2);
    expect(f.playlist_state!.stepElapsedSeconds).toBeGreaterThan(5);
  });

  it('seeks, steps forward and back, and leaves the playlist for a Preset', () => {
    const sim = new SimDataSimulator({ seed: 3 });
    sim.command({ type: 'SET_PLAYLIST', playlist: PLAYLIST });
    run(sim, 1);
    sim.command({ type: 'PLAYLIST_SEEK', stepIndex: 1 });
    let f = run(sim, 0.5);
    expect(f.playlist_state).toMatchObject({ currentStepIndex: 1, isTransitioning: true });
    expect(f.playlist_state!.stepElapsedSeconds).toBeLessThan(1);
    sim.command({ type: 'PLAYLIST_SEEK', stepIndex: 99 });
    expect(run(sim, 0.1).playlist_state!.currentStepIndex).toBe(2);
    sim.command({ type: 'PLAYLIST_NEXT' });
    expect(run(sim, 0.1).playlist_state!.currentStepIndex).toBe(0);
    sim.command({ type: 'PLAYLIST_PREV' });
    expect(run(sim, 0.1).playlist_state!.currentStepIndex).toBe(2);
    sim.command({ type: 'SET_PRESET', preset: 'stress' });
    f = run(sim, 0.1);
    expect(f.mode).toBe('preset');
    expect(f.playlist_state).toBeUndefined();
    expect(f.states.artifact_flag).toBe(false); // the dropout step's detached sensor is put back
    sim.command({ type: 'SET_MODE', mode: 'playlist' });
    expect(run(sim, 0.1).playlist_state!.currentStepIndex).toBe(2); // SimData goes on where it was
  });

  it('moves toward the Preset each recording sounds like, and detaches the sensor for a dropout', () => {
    expect(presetOfStep({ name: 'x', recordingFile: 'cognitive_stress_overload.json' })).toEqual({ preset: 'stress', artifact: 'none' });
    expect(presetOfStep({ name: 'x', recordingFile: 'drowsiness_hypnagogia.csv' }).preset).toBe('drowsiness');
    expect(presetOfStep({ name: 'Baseline Rest', recordingFile: 'meditation_deep_flow.json' }).preset).toBe('meditation');
    expect(presetOfStep({ name: 'Mystery', recordingFile: 'own.csv' }).preset).toBe('baseline');
    expect(presetOfStep({ name: 'x', recordingFile: 'sensor_artifact_dropout.json' }).artifact).toBe('detach');

    const sim = new SimDataSimulator({ seed: 3 });
    sim.command({ type: 'SET_PLAYLIST', playlist: PLAYLIST });
    sim.command({ type: 'PLAYLIST_SEEK', stepIndex: 2 });
    const f = run(sim, 0.5);
    expect(f.states.artifact_flag).toBe(true);
    expect(f.biometrics.eeg.alpha).toBe(0);
  });

  it('ignores a playlist it cannot play', () => {
    const sim = new SimDataSimulator({ seed: 3 });
    sim.command({ type: 'SET_PLAYLIST', playlist: { ...PLAYLIST, steps: [] } });
    expect(run(sim, 0.1).mode).toBe('preset');
  });

  it("has its own demo playlists, which it can play", () => {
    expect(DEMO_PLAYLISTS.length).toBeGreaterThan(0);
    for (const p of DEMO_PLAYLISTS) expect(parsePlaylist(p)).toEqual(p);
  });
});

describe('reading the playlist', () => {
  it('playlistOfFrame: null outside playlist mode, the step and times inside', () => {
    const sim = new SimDataSimulator({ seed: 3 });
    expect(playlistOfFrame(run(sim, 0.1))).toBeNull();
    expect(playlistOfFrame(null)).toBeNull();
    sim.command({ type: 'SET_PLAYLIST', playlist: PLAYLIST });
    run(sim, 10.5);
    const p = playlistOfFrame(sim.tick(1 / 30))!;
    expect(p).toMatchObject({ id: 'test_playlist', name: 'Test playlist', step: 1, stepName: 'High Arousal', steps: 3, stepDuration: 5, duration: 20 });
    expect(p.stepTime).toBeCloseTo(0.5, 0);
    expect(p.time).toBeCloseTo(10.5, 0);
    expect(p.transition).toBeGreaterThan(0);
    expect(p.recording).toBe('cognitive_stress_overload.json');
  });

  it('copes with a partial playlist_state', () => {
    const raw = { mode: 'playlist', playlist_state: { isActive: true, currentStepIndex: 7, totalSteps: 2 } } as unknown as SimDataFrame;
    expect(playlistOfFrame(raw)).toMatchObject({ step: 1, steps: 2, stepName: 'Step 2', name: 'Playlist', transition: null });
    const off = { mode: 'playlist', playlist_state: { isActive: false } } as unknown as SimDataFrame;
    expect(playlistOfFrame(off)).toBeNull();
  });
});

describe('onPlaylistStep', () => {
  const frameOf = (raw: SimDataFrame, time: number) => ({ time, raw }) as BioFrame;

  it('fires when a step starts, not for the step playing when it starts listening', () => {
    const sim = new SimDataSimulator({ seed: 3 });
    const bio = new FakeBio();
    const deliver = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds * 30); i++) {
        bio.time += 1 / 30;
        bio.frame = frameOf(sim.tick(1 / 30), bio.time);
        for (const cb of [...(bio as unknown as { frames: Set<(f: BioFrame) => void> }).frames]) cb(bio.frame);
      }
    };
    sim.command({ type: 'SET_PLAYLIST', playlist: PLAYLIST });
    deliver(0.5);
    const seen: PlaylistStepEvent[] = [];
    onPlaylistStep(bio, (e) => seen.push(e));
    deliver(10);
    expect(seen.map((e) => [e.step, e.name, e.from, e.playlist])).toEqual([[1, 'High Arousal', 0, 'test_playlist']]);
    expect(seen[0]!.time).toBeGreaterThan(10);

    // A playlist that starts: its first step, from nothing.
    sim.command({ type: 'SET_PRESET', preset: 'baseline' });
    deliver(0.2);
    sim.command({ type: 'SET_PLAYLIST', playlist: PLAYLIST });
    deliver(0.2);
    expect(seen.at(-1)).toMatchObject({ step: 0, from: null });
    // A seek.
    sim.command({ type: 'PLAYLIST_SEEK', stepIndex: 2 });
    deliver(0.2);
    expect(seen.at(-1)).toMatchObject({ step: 2, from: 0, name: 'Dropout' });
  });

  it('playlistOf reads the Bio', () => {
    const bio = new FakeBio();
    expect(playlistOf(bio)).toBeNull();
    const sim = new SimDataSimulator({ seed: 3 });
    sim.command({ type: 'SET_PLAYLIST', playlist: PLAYLIST });
    bio.frame = frameOf(sim.tick(1 / 30), 0);
    expect(playlistOf(bio)?.stepName).toBe('Calm State');
  });
});

describe('playlist commands', () => {
  it('reach SimData through bio.send', () => {
    const bio = new FakeBio();
    const send = vi.spyOn(bio, 'send');
    startPlaylist(bio, PLAYLIST);
    seekPlaylistStep(bio, 2.2);
    seekPlaylistStep(bio, -3);
    expect(send.mock.calls.map((c) => (c as unknown[])[0])).toEqual([
      { type: 'SET_PLAYLIST', playlist: PLAYLIST },
      { type: 'PLAYLIST_SEEK', stepIndex: 2 },
      { type: 'PLAYLIST_SEEK', stepIndex: 0 },
    ]);
  });
});

describe('listing playlists', () => {
  it('playlistsUrl follows the WebSocket address', () => {
    expect(playlistsUrl('ws://127.0.0.1:8081')).toBe('http://127.0.0.1:8081/api/playlists');
    expect(playlistsUrl('ws://192.168.1.20:5050/simdata')).toBe('http://192.168.1.20:5050/simdata/api/playlists');
    expect(playlistsUrl('wss://example.org/simdata/')).toBe('https://example.org/simdata/api/playlists');
    expect(playlistsUrl('demo:baseline')).toBeNull();
    expect(playlistsUrl('not a url')).toBeNull();
  });

  it('parsePlaylist keeps what SimData can play and fills in the rest', () => {
    expect(parsePlaylist({ id: 'x', steps: [{ recordingFile: 'a.json' }] })).toEqual({
      id: 'x',
      name: 'x',
      loop: true,
      transitionType: 'smooth',
      transitionDuration: 3,
      steps: [{ id: 'step_1', name: 'Step 1', recordingFile: 'a.json', durationSeconds: 30 }],
    });
    expect(parsePlaylist({ id: 'x', steps: [] })).toBeNull();
    expect(parsePlaylist({ id: 'x', steps: [{ name: 'no file' }] })).toBeNull();
    expect(parsePlaylist({ steps: [{ recordingFile: 'a.json' }] })).toBeNull();
    expect(parsePlaylist('nope')).toBeNull();
  });

  it("gives the demo body's own playlists, as copies", async () => {
    const bio = new FakeBio();
    const list = await listPlaylists(bio);
    expect(list.map((p) => p.id)).toEqual(DEMO_PLAYLISTS.map((p) => p.id));
    list[0]!.steps.length = 0;
    expect(DEMO_PLAYLISTS[0]!.steps.length).toBeGreaterThan(0);
  });

  it("asks SimData's /api/playlists, and says so plainly when it can't", async () => {
    const bio = new FakeBio();
    bio.status = { ...bio.status, source: 'simdata', url: 'ws://127.0.0.1:8081' };
    const fetcher = vi.fn(async () => new Response(JSON.stringify({ playlists: [PLAYLIST, { id: 'broken' }] })));
    expect(await listPlaylists(bio, fetcher as unknown as typeof fetch)).toEqual([PLAYLIST]);
    expect(fetcher).toHaveBeenCalledWith('http://127.0.0.1:8081/api/playlists', expect.anything());
    const failing = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(listPlaylists(bio, failing as unknown as typeof fetch)).rejects.toThrow("Can't ask SimData for its playlists");
  });
});

describe('serve passes SimData’s playlists on to phones', () => {
  let simdata: Server | null = null;
  let serve: ServeHandle | null = null;
  afterEach(async () => {
    await serve?.close();
    await new Promise<void>((r) => (simdata ? simdata.close(() => r()) : r()));
    serve = null;
    simdata = null;
  });

  it('GET /simdata/api/playlists answers with SimData’s list, and 502 when SimData is away', async () => {
    simdata = createServer((req, res) => {
      if (req.url === '/api/playlists') res.end(JSON.stringify({ playlists: [PLAYLIST] }));
      else res.writeHead(404).end();
    });
    await new Promise<void>((r) => simdata!.listen(0, '127.0.0.1', r));
    const port = (simdata.address() as AddressInfo).port;
    serve = await startServer({ folder: process.cwd(), toolkitDir: null, port: 0, host: '127.0.0.1', simdata: new URL(`ws://127.0.0.1:${port}`) });
    const res = await fetch(`http://127.0.0.1:${serve.port}/simdata/api/playlists`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/json/);
    expect(await res.json()).toEqual({ playlists: [PLAYLIST] });

    await serve.close();
    serve = await startServer({ folder: process.cwd(), toolkitDir: null, port: 0, host: '127.0.0.1', simdata: new URL('ws://127.0.0.1:9') });
    const away = await fetch(`http://127.0.0.1:${serve.port}/simdata/api/playlists`);
    expect(away.status).toBe(502);
    expect((await away.json()).error).toMatch(/SimData/);
  });
});
