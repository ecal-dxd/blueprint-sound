// @vitest-environment happy-dom
// "Copy code": the code a student pastes into their own page (code.ts), and
// the window next to Save Scene that shows it (ui/copy-code.ts). The code is
// run here with a stand-in toolkit, to check it plays the Scene it shows.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Scene } from 'blueprint-sound';
import { CODE_KINDS, CDN_URL, codeTokens, literal, sceneCode, variableOf, type CodeInput, type CodeKind } from '../src/simple/code.js';
import { copyText, mountCopyCode, renderCode, soundsOf } from '../src/simple/ui/copy-code.js';
import { itemsFromScene } from '../src/simple/items.js';
import type { SimplePlayer } from '../src/simple/simple-player.js';

const moodPad: Scene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Slow evening',
  instrument: 'mood-pad',
  mappings: [
    { from: 'calm', to: 'mood', smoothing: 2, inRange: [0.1, 0.30000000000000004] },
    { from: 'eda.tonic', to: 'brightness', curve: 'smooth', enabled: false },
  ],
  events: [{ from: 'breath.in', to: 'chord' }],
};

const layers: Scene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Rain and bells',
  instrument: 'layers',
  key: 'D',
  scale: 'pentatonic',
  layers: [
    { id: 'pad', name: 'Warm pad', sound: { tone: 'pad' }, play: 'hold' },
    { id: 'rain', name: 'Rain', sound: { file: 'rain.wav' }, play: 'hold' },
    { id: 'wind', name: 'Wind', sound: { file: 'drone-starter/air.wav' }, play: 'hold' },
    {
      id: 'glass',
      name: 'Glass',
      sound: { tone: 'bell', recipe: { character: 'bright', brightness: 0.62, thickness: 0.3, movement: 0.1, octave: 1, fadeIn: 0.01, fadeOut: 1.2, holds: false } } as never,
      play: 'once',
      melody: 'up',
      note: 74,
    },
  ],
  mappings: [
    { from: 'calm', to: 'pad', smoothing: 1 },
    { from: 'breath', to: 'rain' },
    { from: 'focus', to: 'wind' },
  ],
  events: [
    { from: 'heartbeat', to: 'glass' },
    { from: 'calm', level: 0.7, direction: 'down', to: 'glass' },
    { from: 'heartbeat', to: 'pad' },
  ],
};

const tonesOnly: Scene = {
  format: 'blueprint-sound/scene',
  version: 1,
  name: 'Tones',
  instrument: 'layers',
  layers: [{ id: 'bell', name: 'Bell', sound: { tone: 'bell' }, play: 'once' }],
  mappings: [],
  events: [{ from: 'breath.out', to: 'bell' }],
};

const names = (scene: Scene) => ({
  mappings: scene.mappings.map((m) => `${m.from} to ${m.to}`),
  events: scene.events.map((e) => `${e.from} to ${e.to}`),
});

/** The page's own script (not the CDN one). */
function inlineScript(page: string): string {
  const scripts = [...page.matchAll(/<script>\n([\s\S]*?)<\/script>/g)];
  expect(scripts).toHaveLength(1);
  return scripts[0]![1]!;
}

/** A stand-in toolkit that records what the code asks of it. */
function fakeToolkit() {
  const hooks: { kind: 'on' | 'onCross'; args: unknown[] }[] = [];
  const bio = {
    n: vi.fn(() => 0.5),
    on: (...args: unknown[]) => hooks.push({ kind: 'on', args }),
    onCross: (...args: unknown[]) => hooks.push({ kind: 'onCross', args }),
  };
  const audio = { ctx: {} };
  const playing = { paused: false, pause: vi.fn(), resume: vi.fn(), stop: vi.fn() };
  const added: unknown[] = [];
  const packs: string[] = [];
  class SoundLibrary {
    add = vi.fn(async (files: unknown) => void added.push(files));
    addPackUrl = vi.fn(async (url: string) => void packs.push(url));
  }
  const toolkit = {
    connect: vi.fn(() => bio),
    startAudio: vi.fn(async () => audio),
    tapToStart: vi.fn(async () => audio),
    play: vi.fn(async () => playing),
    SoundLibrary,
    STARTER_PACK_CDN_URL: 'https://cdn.example/packs/drone-starter/',
  };
  return { toolkit, bio, audio, hooks, added, packs, playing };
}

/** Run code as a classic script, with BlueprintSound and the page's globals. */
function run(code: string, toolkit: object) {
  const fetch = vi.fn(async () => ({ ok: true, status: 200, blob: async () => new Blob(['zip']) }));
  const canvas = { getContext: () => ({ clearRect() {}, beginPath() {}, arc() {}, fill() {} }), width: 0, height: 0 };
  const doc = {
    getElementById: (id: string) => (id === 'view' ? canvas : document.getElementById(id)),
  };
  // eslint-disable-next-line @typescript-eslint/no-implied-eval
  const fn = new Function('BlueprintSound', 'document', 'fetch', 'requestAnimationFrame', 'addEventListener', 'innerWidth', 'innerHeight', 'devicePixelRatio', code);
  fn(toolkit, doc, fetch, () => 0, () => undefined, 800, 600, 2);
  return { fetch };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('the code: written out', () => {
  it('writes values as JavaScript: single quotes, bare keys, short decimals', () => {
    expect(literal({ from: 'calm', 'eda.tonic': 1, inRange: [0.1, 0.30000000000000004] })).toBe(
      "{ from: 'calm', 'eda.tonic': 1, inRange: [0.1, 0.3] }",
    );
    expect(literal("it's <b>")).toBe("'it\\'s \\x3Cb>'");
    expect(variableOf('eda.tonic')).toBe('edaTonic');
    expect(variableOf('breath.phase')).toBe('breathPhase');
    expect(variableOf('calm')).toBe('calm');
  });

  it('loads the toolkit like the examples: the CDN in a classic script, BlueprintSound', () => {
    const page = sceneCode('page', { scene: moodPad, names: names(moodPad) });
    expect(page).toContain(`<script src="${CDN_URL}"></script>`);
    expect(page).toContain('const { connect, startAudio, play } = BlueprintSound;');
    expect(page).toContain('const bio = connect();');
    expect(page).toContain('<button id="start">Start sound</button>');
    expect(page).toContain('<p class="error" id="error" role="alert"></p>');
    expect(page).not.toMatch(/\bimport\b.*from/);
  });

  it('lists what you hear in a tile, muted mappings marked', () => {
    const page = sceneCode('page', { scene: moodPad, names: names(moodPad) });
    expect(page).toContain('<p>calm to mood</p>');
    expect(page).toContain('<p>eda.tonic to brightness (muted)</p>');
    expect(page).toContain('<p>breath.in to chord</p>');
  });

  it('says what focus measures, when the Scene uses it', () => {
    expect(sceneCode('page', { scene: layers })).toContain('focus measures activation');
    expect(sceneCode('page', { scene: moodPad })).not.toContain('focus measures activation');
  });

  it("can't be broken out of by a name", () => {
    const scene = { ...tonesOnly, name: 'a</script><script>alert(1)</script>"&' };
    for (const kind of ['page', 'visuals'] as const) {
      const page = sceneCode(kind, { scene, names: { mappings: [], events: ['x </script> y'] } });
      expect(page.match(/<\/script>/g)).toHaveLength(2); // the CDN script's and the page's own
      expect(page).toContain('<title>a&lt; /script&gt;&lt;script&gt;alert(1)&lt; /script&gt;&quot;&amp;</title>');
    }
  });
});

describe('the code: run with a stand-in toolkit', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  const cases: [string, CodeInput, { library: boolean; zip?: string; starter?: boolean }][] = [
    ['a Mood Pad Scene', { scene: moodPad, names: names(moodPad) }, { library: false }],
    ['a Layers Scene with built-in and made tones', { scene: tonesOnly, names: names(tonesOnly) }, { library: false }],
    ['a Layers Scene with own sounds and the starter pack', { scene: layers, names: names(layers), zip: 'Rain and bells.zip', starter: true }, { library: true, zip: 'Rain and bells.zip', starter: true }],
    ['a Layers Scene with the starter pack only', { scene: layers, names: names(layers), starter: true }, { library: true, starter: true }],
  ];

  for (const [what, input, expected] of cases) {
    for (const kind of ['page', 'visuals'] as const) {
      it(`${kind}: ${what} plays the same Scene from the Start sound button`, async () => {
        const page = sceneCode(kind, input);
        document.body.innerHTML = page.slice(page.indexOf('<body>') + 6, page.indexOf('<script>\n'));
        const t = fakeToolkit();
        const { fetch } = run(inlineScript(page), t.toolkit);
        expect(t.toolkit.connect).toHaveBeenCalledWith();
        expect(t.toolkit.play).not.toHaveBeenCalled();

        document.getElementById('start')!.click();
        await flush();
        await flush();
        expect(t.toolkit.startAudio).toHaveBeenCalledWith({ bio: t.bio });
        expect(t.toolkit.play).toHaveBeenCalledTimes(1);
        const [id, bio, audio, scene, options] = t.toolkit.play.mock.calls[0] as unknown as [string, unknown, unknown, Scene, { sounds?: unknown }?];
        expect([id, bio, audio]).toEqual([input.scene.instrument, t.bio, t.audio]);
        expect(scene).toEqual(JSON.parse(JSON.stringify(input.scene).replace('0.30000000000000004', '0.3')));
        expect(!!options?.sounds).toBe(expected.library);
        expect(t.packs).toEqual(expected.starter ? [t.toolkit.STARTER_PACK_CDN_URL] : []);
        if (expected.zip) {
          expect(fetch).toHaveBeenCalledWith(expected.zip);
          expect(t.added).toHaveLength(1);
        } else {
          expect(fetch).not.toHaveBeenCalled();
        }
        expect(document.getElementById('start')!.hidden).toBe(true);

        const pause = document.getElementById('pause')!;
        expect(pause.hidden).toBe(false);
        pause.click();
        expect(t.playing.pause).toHaveBeenCalled();
      });
    }

    it(`script: ${what} plays on the first tap, hooks in place`, async () => {
      const code = sceneCode('script', input);
      expect(code).toContain(`//   <script src="${CDN_URL}"></script>`);
      expect(code).toMatch(/^\/\/ With npm \(Vite…\), write instead: import \{ connect, tapToStart, play[^}]*\} from 'blueprint-sound';$/m);
      const t = fakeToolkit();
      run(code, t.toolkit);
      await flush();
      await flush();
      expect(t.toolkit.tapToStart).toHaveBeenCalledWith({ bio: t.bio });
      expect(t.toolkit.play).toHaveBeenCalledTimes(1);
      expect((t.toolkit.play.mock.calls[0] as unknown[])[0]).toBe(input.scene.instrument);
    });
  }

  it('one hook per event and per crossing, with the mappings it plays', () => {
    const code = sceneCode('script', { scene: layers, names: names(layers), starter: true });
    const t = fakeToolkit();
    run(code, t.toolkit);
    expect(t.hooks.map((h) => [h.kind, h.args[0], h.args.length === 3 ? h.args[1] : undefined])).toEqual([
      ['on', 'heartbeat', undefined],
      ['onCross', 'calm', { level: 0.7, direction: 'down' }],
    ]);
    expect(code).toContain('// heartbeat to glass\n  // heartbeat to pad\n});');
    expect(code).toContain("//   bio.n('calm')    calm to pad");
  });

  it('visuals: draw() reads each signal that plays, and events flash', () => {
    const page = sceneCode('visuals', { scene: moodPad, names: names(moodPad) });
    expect(page).toContain("const calm = bio.n('calm'); // calm to mood");
    expect(page).not.toContain("bio.n('eda.tonic')"); // muted
    expect(page).toContain("bio.on('breath.in', () => {\n      // breath.in to chord\n      flash = 1;\n    });");
    expect(page).toContain('<canvas id="view"></canvas>');
  });

  it('every kind of code is valid JavaScript', () => {
    for (const kind of CODE_KINDS) {
      for (const scene of [moodPad, layers, tonesOnly]) {
        const code = sceneCode(kind, { scene, names: names(scene), zip: 'x.zip', starter: true });
        // eslint-disable-next-line @typescript-eslint/no-implied-eval
        expect(() => new Function(kind === 'script' ? code : inlineScript(code))).not.toThrow();
      }
    }
  });
});

describe('the preview', () => {
  it('finds comments, and leaves addresses in strings alone', () => {
    const code = "<!-- note -->\n<script src=\"https://x/y\"></script>\nconst a = 'b'; // c\n/* d */ e";
    const tokens = codeTokens(code);
    expect(tokens.map((t) => t.text).join('')).toBe(code);
    expect(tokens.filter((t) => t.kind === 'comment').map((t) => t.text)).toEqual(['<!-- note -->', '// c', '/* d */']);
    expect(tokens.find((t) => t.text.includes('https'))?.kind).toBe('string');
  });

  it('shows comments in grey', () => {
    const el = document.createElement('code');
    renderCode(el, 'a(); // b\nc();');
    expect(el.textContent).toBe('a(); // b\nc();');
    expect(el.querySelector('.code-comment')?.textContent).toBe('// b');
  });
});

describe('what the sounds need', () => {
  const library = {
    files: new Set(['rain.wav']),
    remote: new Set(['drone-starter/air.wav']),
    filesOf(sound: { file?: string }) {
      return new Map(sound.file && this.files.has(sound.file) ? [[sound.file, new Blob()]] : []);
    },
    has(sound: { file?: string; tone?: string }) {
      return 'tone' in sound || this.files.has(sound.file!) || this.remote.has(sound.file!);
    },
  };

  it('own files: the .zip Save Scene makes; starter pack sounds: from the CDN', () => {
    expect(soundsOf(layers, library as never)).toEqual({ zip: 'Rain and bells.zip', starter: true, missing: false });
    expect(soundsOf(tonesOnly, library as never)).toEqual({ zip: null, starter: false, missing: false });
    expect(soundsOf(moodPad, library as never)).toEqual({ zip: null, starter: false, missing: false });
  });

  it('a sound file not here any more still needs the .zip, and says so', () => {
    const scene = { ...tonesOnly, layers: [{ id: 'x', name: 'X', sound: { file: 'gone.wav' }, play: 'hold' as const }] };
    expect(soundsOf(scene, library as never)).toEqual({ zip: 'Tones.zip', starter: false, missing: true });
  });
});

describe('the clipboard', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses the clipboard API where the page is secure', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    expect(await copyText('hello')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('hello');
  });

  it('on plain http (phones), falls back to the copy command', async () => {
    vi.stubGlobal('isSecureContext', false);
    const exec = vi.fn(() => true);
    document.execCommand = exec;
    expect(await copyText('hello')).toBe(true);
    expect(exec).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
  });
});

describe('the Copy code window', () => {
  function player(scene: Scene): SimplePlayer {
    return {
      scene,
      items: itemsFromScene(scene),
      instrument: null,
      library: { filesOf: () => new Map(), has: () => true },
      download: vi.fn(async () => undefined),
    } as unknown as SimplePlayer;
  }

  function open(scene: Scene) {
    const button = document.createElement('button');
    document.body.append(button);
    const p = player(scene);
    mountCopyCode(p, button);
    button.click();
    return { p, dialog: document.querySelector<HTMLDialogElement>('#copy-code-window')! };
  }

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('opens on the code of the Scene, and the drop-down changes it', () => {
    const { dialog } = open(moodPad);
    expect(dialog.open).toBe(true);
    const pre = dialog.querySelector('.copy-code-preview')!;
    expect(pre.textContent).toContain('<!doctype html>');

    const select = dialog.querySelector<HTMLSelectElement>('select')!;
    expect([...select.options].map((o) => o.value)).toEqual([...CODE_KINDS]);
    select.value = 'script' satisfies CodeKind;
    select.dispatchEvent(new Event('change'));
    expect(pre.textContent).toMatch(/^\/\/ Load the toolkit first/);
    expect(dialog.querySelector('.copy-code-hint')!.textContent).toContain('your own script');
  });

  it('Copy code copies what the preview shows', async () => {
    const { dialog } = open(tonesOnly);
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    dialog.querySelector<HTMLButtonElement>('#copy-code-copy')!.click();
    await flush();
    expect(writeText).toHaveBeenCalledWith(dialog.querySelector('.copy-code-preview')!.textContent);
    expect(dialog.querySelector('#copy-code-copy')!.textContent).toBe('Copied');
    vi.unstubAllGlobals();
  });

  it('with own sounds, says to put the .zip next to the page, and saves it', () => {
    const button = document.createElement('button');
    document.body.append(button);
    const p = {
      ...player(layers),
      library: { filesOf: (s: { file?: string }) => new Map(s.file === 'rain.wav' ? [['rain.wav', new Blob()]] : []), has: () => true },
    } as unknown as SimplePlayer;
    mountCopyCode(p, button);
    button.click();
    const dialog = document.querySelector<HTMLDialogElement>('#copy-code-window')!;
    const note = dialog.querySelector<HTMLElement>('.copy-code-note')!;
    expect(note.hidden).toBe(false);
    expect(note.textContent).toContain('"Rain and bells.zip"');
    note.querySelector<HTMLButtonElement>('button')!.click();
    expect(p.download).toHaveBeenCalled();
    expect(dialog.querySelector('.copy-code-preview')!.textContent).toContain("const SOUNDS_ZIP = 'Rain and bells.zip';");
  });
});
