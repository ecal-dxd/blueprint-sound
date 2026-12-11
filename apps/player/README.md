# Player (ticket T06)

The ready-made page where students build a Scene, hear it driven by SimData and save it (CONTEXT.md: Player). It has one view, `index.html`, what `/player/` opens. The old addresses `simple.html` and `advanced.html` only send people to `./`.

```sh
npm run fake-simdata   # or open SimData
npm run dev:player     # http://localhost:5173, also on the Wi-Fi (vite --host)
```

`?demo` in the address starts on the demo body; `?simdata=ws://…` picks another SimData (handled by `connect()`).

## What it does

Start with **New Scene** (a Layers Scene: each mapping adds a built-in tone or one of the student's own sounds) or **Upload a Scene** (any Scene, also one made with an example instrument), create mappings one by one (with a few suggestions); each one plays at once and can be muted or removed on its line. A mapping's body part and sound are fixed once it is made: open its line to change the part of the signal, the smoothing, Flip and, for a layer, the note. The pencil after a name renames the mapping (saved as its `name`). Two columns: the Scene on the left, a visualizer on the right (each mapping over the last 10 seconds, and the instrument's spectrum). An empty or all-muted Scene is silent. The page is plain white: the WebGL mood shader (`shader.ts`) is kept but switched off in CSS, and draws nothing while its canvas is hidden.

A bar floats at the top right, on a squircle: the four body Presets, always in view, and a circle, black while SimData (or the demo body) is live and grey while it is not. The circle opens the connection in words, the volume, and the key and scale of a Layers Scene. At the bottom, in the studio: the Scene's name and **New or upload** on the left, **Save Scene** on the right.

## Layout

- `src/simple/main.ts` mounts the page.
- `src/simple/items.ts` the model: mappings as items that play or are muted, stored as a normal Scene (muted ones are saved with `enabled: false`, so the file also plays in a student's own page with `loadScene()` and `play()`).
- `src/simple/simple-player.ts` the state: Bio, audio, instrument, the silence gate, remembered draft (`localStorage`, its own key).
- `src/simple/shader.ts` the background; `src/simple/mood.ts` mood weights and status words.
- `src/simple/ui/` the first window, the floating bars (`menu.ts`), the studio (Scene name, status line, Scene list with Mute and Remove with Undo), the "New mapping" window (`creator.ts`, chips on the left, and the mapping being made plays live with the Scene through `SimplePlayer.setTrial()` until Create, Pause or close; `body-preview.ts`, the live view on the right: every part of the body at once, then the last 10 seconds of the one chosen), the visualizer (`visualizer.ts`, a 2D canvas), the one slider with two ends for "Part of the signal" (`part-slider.ts`, two native range inputs on one track; in a Layers Scene the part is a window, `outside: "off"`, so the engine fades a layer out when the signal leaves it), the thin note slider (`note-slider.ts`) and the Contrast slider (`contrast-slider.ts`). `src/simple/outside.ts` works out what each mapping sends for the level behind its name and the visualizer: contrast around a running average, then the window, as the engine does.
- `src/simple/simple.css` the page; `src/simple/menu.css` the floating bars and the status lines; `src/simple/mapping.css` the mappings, their detail, the suggestions and the New mapping form.
- `src/simple/tokens.css` and `src/simple/components.css` the light design system: tokens (colours, radii, spacing, type) and base components (`.tile`, `.button`, `.segmented`, `.chip`, `.toggle`, the thin slider, fields). `simple.css` imports both. `src/simple/ui/range-fill.ts` draws the dark part of a `.filled` slider. With the dev server running, `/design.html` shows every token and component on one page (not part of the build).
- `src/ui/dom.ts` a tiny element helper; `src/ui/signals.ts` which signal a derived value follows, and the Preset SimData is in.
- `src/logic/` pure, tested helpers: curves and the starting Scene, mapping preview, signal names and units, `?demo`.
- `src/toolkit.ts` the only import of `blueprint-sound` for runtime code.
- `build/starter-pack.ts` a Vite plugin that serves (dev) and copies (build) the starter pack from `packs/drone-starter/` to `./packs/drone-starter/`: `pack.json`, its licence and the files it names, nothing else. The player passes that URL to the Drone Pack and to Layers. The example instruments and the starter pack's sounds are no longer offered when creating; the pack still loads so Scenes made with it keep playing (`pickableChoices` in `src/simple/layers.ts`).
- Inter comes from `@fontsource-variable/inter` (SIL OFL 1.1), bundled at build time: latin and latin-ext only.

The build uses relative URLs (`base: './'`), so the same `dist/` runs on GitHub Pages, from `npx blueprint-sound serve` and from any static server.

Phones on the dev server: the core uses `ws://<page host>/simdata` on http pages from another device, so the dev server proxies `/simdata` to `ws://127.0.0.1:8081`.

## Earlier versions

- The Library version with drag and drop is commit `b75b378` on `main`.
- The Advanced view (every control on one page: signal bars, ranges and curves, the SimData address, Pause, Detach and Normalize buttons) was removed after commit `2ece3a2`. Its code is in git history.
