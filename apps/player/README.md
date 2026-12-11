# Player (ticket T06)

The ready-made page where students hear the four instruments driven by SimData, change their mappings and save Scenes (CONTEXT.md: Player). It has two views:

- **Simple** (`index.html`, what `/player/` opens): a guided way to build a Scene, see below.
- **Advanced** (`advanced.html`): every control on one page. The Layout section below is about this view.

`simple.html` only sends old links to `./`.

```sh
npm run fake-simdata   # or open SimData
npm run dev:player     # http://localhost:5173, also on the Wi-Fi (vite --host)
```

`?demo` in the address starts in Demo; `?simdata=ws://…` picks another SimData (handled by `connect()`).

## Layout

- `src/main.ts` mounts the page; `src/player.ts` holds the state (Bio, AudioKit, the running instrument and the Scene being edited) and tells the UI about changes.
- `src/ui/` one module per panel: connection bar and volume, instrument picker, signals, mappings, Scene, SimData controls.
- `src/logic/` pure, tested helpers: status words, Scene edits, mapping preview, remembered settings.
- `src/toolkit.ts` the only import of `blueprint-sound` for runtime code. While a ticket's piece is still a stub on `main`, it falls back to a stand-in in `src/dev/`. When T02–T05 are all on `main`, delete `src/dev/` and the fallbacks.
- `build/starter-pack.ts` a Vite plugin that serves (dev) and copies (build) the starter pack from `packs/drone-starter/` to `./packs/drone-starter/`: `pack.json`, its licence and the files it names, nothing else. The player passes that URL to the Drone Pack.

The build uses relative URLs (`base: './'`), so the same `dist/` runs on GitHub Pages, from `npx blueprint-sound serve` and from any static server.

Phones on the dev server: the core uses `ws://<page host>/simdata` on http pages from another device, so the dev server proxies `/simdata` to `ws://127.0.0.1:8081`.

## Simple view

`index.html` is the player's first page: a guided way to build a Scene, for students who find the Advanced view too much at first. Start with **New Scene** or **Upload a Scene**, create mappings one by one (with suggestions from the instrument's default Scene); each one plays at once and can be muted or removed on its line. Two columns: the Scene on the left, a visualizer on the right (each mapping over the last 10 seconds, and the instrument's spectrum). An empty or all-muted Scene is silent. Behind it, a WebGL shader shows the body's mood (the four Presets), with one small touch per tracked part of the body.

- `src/simple/items.ts` the model: mappings as items that play or are muted, stored as a normal Scene (muted ones are saved with `enabled: false`, so the file also opens in the Advanced view).
- `src/simple/simple-player.ts` the state: Bio, audio, instrument, the silence gate, remembered draft (`localStorage`, its own key).
- `src/simple/shader.ts` the background; `src/simple/mood.ts` mood weights and status words.
- `src/simple/ui/` the first window, the studio (Scene, body, Mute, Remove with Undo), the "New mapping" form, the visualizer (`visualizer.ts`, a 2D canvas) and the one slider with two ends for "Part of the signal to use" (`part-slider.ts`, two native range inputs on one track).
- The Library version with drag and drop is commit `b75b378` on `main`, if it is ever wanted back.
- Inter comes from `@fontsource-variable/inter` (SIL OFL 1.1), bundled at build time: latin and latin-ext only.
