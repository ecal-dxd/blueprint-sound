import { afterEach, describe, expect, it, vi } from 'vitest';
import { playScenes, stateKeyOf, STATE_KEYS } from 'blueprint-sound';
import type { AudioKit, Bio, LoadedScene, Scene } from 'blueprint-sound';
import { fakeInstrument, fakeNode } from './scene-helpers.js';
import { StateBio, chainOf, mixAudio, stubInstruments } from './scene-mix-helpers.js';

const scene = (name: string, extra: Partial<Scene> = {}): Scene => ({
  format: 'blueprint-sound/scene',
  version: 1,
  name,
  instrument: 'mood-pad',
  mappings: [{ from: 'calm', to: 'warmth' }],
  events: [],
  ...extra,
});

const calm = scene('Calm');
const storm = scene('Storm', { instrument: 'drone-pack', mappings: [] });
const rain = scene('Rain', { instrument: 'heart-breath', mappings: [{ from: 'breath', to: 'swell' }] });

async function setup(options: Parameters<typeof playScenes>[3] = {}, bio: StateBio = new StateBio(), at = 0) {
  const { audio, ctx, input } = mixAudio(at);
  const made = stubInstruments(ctx);
  const mix = await playScenes({ calm, storm, rain }, bio, audio, options);
  const chain = (i: number) => chainOf(made[i]!.output);
  return { mix, made, chain, bio, ctx, input, audio };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('playScenes()', () => {
  it('plays every scene on its own instrument, each through its own fader, into one bus', async () => {
    const { mix, made, chain, input } = await setup();
    expect(mix.names).toEqual(['calm', 'storm', 'rain']);
    expect(made.map((m) => m.id)).toEqual(['mood-pad', 'drone-pack', 'heart-breath']);
    const buses = new Set([0, 1, 2].map((i) => chain(i).bus));
    expect(buses.size).toBe(1);
    const bus = chain(0).bus;
    expect(bus.connections).toEqual([input]);
    // The Mix fades in from silence.
    expect(bus.gain.value).toBe(0);
    expect(bus.gain.target).toBe(1);
    for (const i of [0, 1, 2]) {
      expect(chain(i).fader.gain.target).toBe(1);
      expect(chain(i).gain.gain.target).toBe(1);
    }
    expect(mix.get('storm').instrument).toBe(made[1]!.inst);
    expect(mix.scenes.every((s) => s.audible)).toBe(true);
  });

  it('runs each scene’s mappings', async () => {
    const { made, bio } = await setup();
    bio.tick({ calm: 0.25, breath: 0.75 });
    expect(made[0]!.inst.last.get('warmth')).toBeCloseTo(0.25);
    expect(made[2]!.inst.last.get('swell')).toBeCloseTo(0.75);
  });

  it('names scenes from an array by their own name, and keeps names unique', async () => {
    const { audio, ctx } = mixAudio();
    stubInstruments(ctx);
    const mix = await playScenes([calm, scene('Calm'), storm], new StateBio(), audio);
    expect(mix.names).toEqual(['Calm', 'Calm 2', 'Storm']);
    expect(mix.get(1).name).toBe('Calm 2');
    expect(mix.get('storm').name).toBe('Storm'); // any case
  });

  it('says which scenes exist when a name is wrong', async () => {
    const { mix } = await setup();
    expect(() => mix.setVolume('strom', 0.5)).toThrow("There is no scene called 'strom' in this mix. Scenes are: 'calm', 'storm', 'rain'.");
    expect(() => mix.get(7)).toThrow('There is no scene number 7 in this mix: it has 3 (0 to 2).');
  });

  it('needs at least one scene', async () => {
    const { audio } = mixAudio();
    await expect(playScenes([], new StateBio(), audio)).rejects.toThrow('playScenes() needs at least one scene');
  });

  it('setVolume() glides, takes slider strings, and refuses what is not a number', async () => {
    const { mix, chain } = await setup();
    mix.setVolume('storm', '0.4');
    expect(chain(1).gain.gain.lastTarget).toMatchObject({ value: 0.4 });
    expect(chain(1).gain.gain.lastTarget!.timeConstant).toBeCloseTo(0.05 / 3);
    expect(mix.get('storm').volume).toBe(0.4);
    mix.setVolume('storm', 3);
    expect(mix.get('storm').volume).toBe(1);
    expect(() => mix.setVolume('storm', 'loud')).toThrow('setVolume() needs a number from 0 to 1');
  });

  it('mute() and unmute() fade one scene, and keep its volume', async () => {
    const { mix, chain } = await setup();
    mix.setVolume('calm', 0.5);
    mix.mute('calm');
    expect(chain(0).gain.gain.target).toBe(0);
    expect(mix.get('calm').muted).toBe(true);
    expect(mix.get('calm').audible).toBe(false);
    mix.unmute('calm');
    expect(chain(0).gain.gain.target).toBe(0.5);
  });

  it('solo() hears one scene only, and solo(null) brings the others back', async () => {
    const { mix, chain } = await setup();
    mix.mute('rain');
    mix.solo('storm');
    expect([0, 1, 2].map((i) => chain(i).gain.gain.target)).toEqual([0, 1, 0]);
    mix.solo(null);
    expect([0, 1, 2].map((i) => chain(i).gain.gain.target)).toEqual([1, 1, 0]); // rain is still muted
  });

  it('crossfade() fades the scenes named in and all the others out', async () => {
    const { mix, chain, ctx } = await setup();
    ctx.currentTime = 10;
    mix.crossfade('storm', 4);
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([0, 1, 0]);
    expect(chain(0).fader.gain.lastTarget).toMatchObject({ time: 10 });
    expect(chain(0).fader.gain.lastTarget!.timeConstant).toBeCloseTo(4 / 3);
    expect(mix.get('calm').level).toBe(0);

    mix.crossfade(['calm', 'rain']);
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([1, 0, 1]);
    // Fading in is a little steeper than fading out (default 3 s).
    expect(chain(0).fader.gain.lastTarget!.timeConstant).toBeCloseTo(3 / 4);
    expect(chain(1).fader.gain.lastTarget!.timeConstant).toBeCloseTo(3 / 3);

    mix.crossfade({ calm: 0.7, storm: 0.3 }, 1);
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([0.7, 0.3, 0]);

    mix.crossfade(mix.names);
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([1, 1, 1]);
  });

  it('start: only those scenes are heard at first', async () => {
    const { mix, chain } = await setup({ start: 'calm' });
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([1, 0, 0]);
    expect(mix.scenes.map((s) => s.audible)).toEqual([true, false, false]);
  });

  it('pause() and resume() fade the whole Mix', async () => {
    const { mix, chain } = await setup();
    const bus = chain(0).bus;
    mix.pause();
    expect(mix.paused).toBe(true);
    expect(bus.gain.target).toBe(0);
    expect(bus.gain.lastTarget!.timeConstant).toBeCloseTo(0.1);
    mix.resume(0.6);
    expect(mix.paused).toBe(false);
    expect(bus.gain.target).toBe(1);
    expect(bus.gain.lastTarget!.timeConstant).toBeCloseTo(0.2);
  });

  it('stop() fades out, then stops and disposes every instrument and disconnects', async () => {
    vi.useFakeTimers();
    const { mix, made, chain, bio } = await setup({ follow: { stress: 'storm' } });
    const bus = chain(0).bus;
    mix.stop();
    expect(bus.gain.target).toBe(0);
    expect(made.some((m) => m.inst.disposed)).toBe(false);
    vi.runAllTimers();
    expect(made.every((m) => m.inst.disposed)).toBe(true);
    expect(bus.connections).toEqual([]);
    expect(bio.frameListeners).toBe(0);
    expect(bio.listeners()).toBe(0);
    mix.crossfade('storm'); // no effect, no error
  });

  it('remove() fades one scene out and stops it; add() fades a new one in', async () => {
    vi.useFakeTimers();
    const { mix, made, chain } = await setup();
    mix.remove('rain', 1);
    expect(mix.names).toEqual(['calm', 'storm']);
    expect(chain(2).fader.gain.target).toBe(0);
    vi.runAllTimers();
    expect(made[2]!.inst.disposed).toBe(true);

    const added = await mix.add(scene('Calm', { volume: 0.5 }), { name: 'calm', fade: 2 });
    expect(added.name).toBe('calm 2');
    const c = chainOf(made[3]!.output);
    expect(c.fader.gain.value).toBe(0);
    expect(c.fader.gain.target).toBe(1);
    expect(c.bus).toBe(chain(0).bus);

    const silent = await mix.add(rain, { heard: false });
    expect(silent.level).toBe(0);
    expect(chainOf(made[4]!.output).fader.gain.target).toBe(0);
  });

  it('when one scene can’t start, stops the others and says which one', async () => {
    vi.useFakeTimers();
    const { audio, ctx } = mixAudio();
    const made = stubInstruments(ctx);
    const broken: LoadedScene = {
      scene: storm,
      play: async () => {
        throw new Error('no sound card');
      },
    };
    await expect(playScenes({ calm, broken }, new StateBio(), audio)).rejects.toThrow('The scene "broken" could not start: no sound card');
    vi.runAllTimers();
    expect(made[0]!.inst.disposed).toBe(true);
  });

  it('plays a loaded scene with its own play() into that scene’s fader (the Layers mode does this)', async () => {
    const { audio, ctx, input } = mixAudio();
    stubInstruments(ctx);
    const output = fakeNode({ context: ctx });
    const inst = fakeInstrument({ output: output as unknown as AudioNode });
    let given: AudioKit | null = null;
    let givenBio: Bio | null = null;
    const layers: LoadedScene = {
      scene: { ...calm, name: 'Layers', instrument: 'layers' as never },
      play: async (b, kit) => {
        given = kit;
        givenBio = b;
        output.connect(kit.input);
        return { instrument: inst, runner: { scene: calm, update() {}, stop() {} }, stop: () => inst.dispose() };
      },
    };
    const bio = new StateBio();
    const mix = await playScenes([layers], bio, audio);
    expect(givenBio).toBe(bio);
    expect(given!.ctx).toBe(audio.ctx);
    expect(given!.input).not.toBe(input);
    const fader = output.connections[0] as ReturnType<typeof mixAudio>['gains'][number];
    expect(given!.input).toBe(fader);
    expect(mix.get('Layers').instrument).toBe(inst);
  });
});

describe('Mix.follow()', () => {
  it('reads SimData state names as keys', () => {
    expect(STATE_KEYS).toEqual(['baseline', 'meditation', 'stress', 'drowsiness', 'coherence', 'focus', 'other']);
    expect(stateKeyOf('Cognitive Stress / Overload')).toBe('stress');
    expect(stateKeyOf('Deep Meditation / Flow')).toBe('meditation');
    expect(stateKeyOf('Active Focus / Processing')).toBe('focus');
    expect(stateKeyOf('Something new')).toBe('other');
  });

  it('starts on the scene for the current state, then crossfades when the state changes', async () => {
    const bio = new StateBio();
    bio.state = 'Deep Meditation / Flow';
    bio.tick();
    const { mix, chain } = await setup({ follow: { meditation: 'calm', stress: ['storm', 'rain'] }, fade: 5 }, bio);
    // Already on the right scene, with no fade.
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([1, 0, 0]);
    expect(chain(1).fader.gain.lastTarget!.timeConstant).toBeLessThan(0.01);

    bio.enter('Cognitive Stress / Overload', 0.2);
    expect(chain(1).fader.gain.target).toBe(0); // waits for the hold (0.5 s)
    bio.run(12);
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([0, 1, 1]);
    expect(chain(0).fader.gain.lastTarget!.timeConstant).toBeCloseTo(5 / 3);
    expect(mix.get('storm').level).toBe(1);
  });

  it('uses default for other states, and holds still for a state with no rule and no default', async () => {
    const { mix, chain, bio } = await setup();
    mix.follow({ stress: 'storm', default: 'calm' }, { hold: 0, fade: 2 });
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([1, 1, 1]); // no frame yet
    bio.enter('Baseline / Neutral');
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([1, 0, 0]);
    expect(chain(1).fader.gain.lastTarget!.timeConstant).toBeCloseTo(2 / 3);
    bio.enter('Cognitive Stress / Overload');
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([0, 1, 0]);

    mix.follow({ meditation: 'rain' }, { hold: 0 });
    bio.enter('Drowsiness / Hypnagogia');
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([0, 1, 0]);
  });

  it('matches a full state name too', async () => {
    const { mix, chain, bio } = await setup();
    mix.follow({ 'Cardiorespiratory Coherence': 'rain' }, { hold: 0 });
    bio.enter('Cardiorespiratory Coherence');
    expect(chain(2).fader.gain.target).toBe(1);
    expect(chain(0).fader.gain.target).toBe(0);
  });

  it('follows a function on every frame, with a hold against flicker', async () => {
    const { mix, chain, bio } = await setup();
    mix.follow((b) => (b.n('calm') > 0.6 ? 'calm' : 'storm'), { hold: 0.5 });
    bio.tick({ calm: 0.9 }); // first choice: right away
    expect([0, 1].map((i) => chain(i).fader.gain.target)).toEqual([1, 0]);
    bio.run(6, { calm: 0.5 }); // 0.2 s below: not long enough
    bio.run(3, { calm: 0.7 });
    expect(chain(0).fader.gain.target).toBe(1);
    bio.run(20, { calm: 0.5 }); // 0.67 s below
    expect([0, 1].map((i) => chain(i).fader.gain.target)).toEqual([0, 1]);
  });

  it('a function can blend scenes by amount', async () => {
    const { mix, chain, bio } = await setup();
    mix.follow((b) => ({ calm: b.n('calm'), storm: 1 - b.n('calm') }), { hold: 0, fade: 0.5 });
    bio.tick({ calm: 0.25 });
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([0.25, 0.75, 0]);
  });

  it('follow(null) stops following', async () => {
    const { mix, chain, bio } = await setup();
    mix.follow({ stress: 'storm' }, { hold: 0 });
    mix.follow(null);
    bio.enter('Cognitive Stress / Overload');
    expect(chain(0).fader.gain.target).toBe(1);
    expect(bio.frameListeners).toBe(3); // only the three scenes' runners
  });

  it('throws at once for a scene that is not in the mix', async () => {
    const { mix } = await setup();
    expect(() => mix.follow({ stress: 'thunder' })).toThrow("There is no scene called 'thunder' in this mix.");
  });

  it('throws from playScenes() too, and stops what it started', async () => {
    vi.useFakeTimers();
    const { audio, ctx } = mixAudio();
    const made = stubInstruments(ctx);
    await expect(playScenes({ calm }, new StateBio(), audio, { follow: { stress: 'thunder' } })).rejects.toThrow('thunder');
    vi.runAllTimers();
    expect(made[0]!.inst.disposed).toBe(true);
  });

  it('warns when a key is a signal, not a state', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { mix } = await setup();
    mix.follow({ calm: 'calm' });
    expect(warn.mock.calls[0]![0]).toContain("'calm' is a signal, not one of SimData's states");
    expect(warn.mock.calls[0]![0]).toContain("mix.follow((bio) => (bio.n('calm') > 0.5");
  });

  it('warns once, and keeps going, when a function returns a scene that is not there', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { mix, bio, chain } = await setup();
    mix.follow(() => 'thunder');
    bio.run(5);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(chain(0).fader.gain.target).toBe(1);
  });

  it('with no frame yet, starts silent and fades in on the first frame', async () => {
    const { chain, bio } = await setup({ follow: { default: 'rain' }, fadeIn: 2 });
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([0, 0, 0]);
    bio.tick();
    expect([0, 1, 2].map((i) => chain(i).fader.gain.target)).toEqual([0, 0, 1]);
    expect(chain(2).fader.gain.lastTarget!.timeConstant).toBeCloseTo(2 / 4);
  });
});
