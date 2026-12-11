# Player (ticket T06)

The ready-made page where students hear the four instruments driven by SimData, change their mappings and save Scenes (CONTEXT.md: Player).

```sh
npm run fake-simdata   # or open SimData
npm run dev:player     # http://localhost:5173, also on the Wi-Fi (vite --host)
```

`?demo` in the address starts in Demo; `?simdata=ws://…` picks another SimData (handled by `connect()`).

## Layout

- `src/main.ts` mounts the page; `src/player.ts` holds the state (Bio, AudioKit, the running instrument and the Scene being edited) and tells the UI about changes.
- `src/ui/` one module per panel: connection bar and volume, instrument picker, signals, mappings, Scene, SimData controls.
- `src/logic/` pure, tested helpers: status words, Scene edits, mapping preview, remembered settings.
- `src/toolkit.ts` the only import of `blueprint-sound` for runtime code. Heart & Breath and Band Choir (T03) are still stubs on `main`, so it uses the stand-ins in `src/dev/` for those two. When T03 lands, delete `src/dev/` and the fallback in `toolkit.ts`.
- `build/starter-pack.ts` a Vite plugin that serves (dev) and copies (build) the starter pack from `packs/drone-starter/` to `./packs/drone-starter/`: `pack.json`, its licence and the files it names, nothing else. The player passes that URL to the Drone Pack.

The build uses relative URLs (`base: './'`), so the same `dist/` runs on GitHub Pages, from `npx blueprint-sound serve` and from any static server.

Phones on the dev server: the core uses `ws://<page host>/simdata` on http pages from another device, so the dev server proxies `/simdata` to `ws://127.0.0.1:8081`.
