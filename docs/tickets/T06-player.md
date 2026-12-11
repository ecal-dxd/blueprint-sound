# T06 · The player page

## Goal
The page students open on day one, on a laptop and on a phone: hear the four instruments driven by SimData, change mappings, save and load Scenes. Week 1 in class is Listen and Tweak, so this page is the course's first impression.

## Read first
`CLAUDE.md`, `CONTEXT.md` (use its words in the UI: Signal, Event, Signal lost, Instrument, Mapping, Scene, Preset), `docs/v1-plan.md`, `contracts.ts`.

## You own
`apps/player/**` (including `apps/player/test/`).

## Works with (build against the contracts; they land on `main` during the sprint)
`connect()` (T01), `tapToStart()` / `startAudio()` (T02), `instruments` (T03, T04), `play()`, `runScene`, scene files (T05), the starter pack (T09). Until a piece lands, use a small adapter in `apps/player/src/dev/` (for example wrap `FakeSimDataSocket`), and delete it before the final review. Rebase on `main` as pieces land.

## The page
- **Start:** a clear "Tap to start sound" step (T02's `tapToStart`).
- **Connection bar:** live / demo / connecting, the SimData address, and Signal lost in plain words ("SimData is paused", "A sensor is detached: EEG and EDA are lost", "Can't reach SimData"). A Demo switch (fake SimData) so the page works without SimData.
- **Instrument picker:** the four instruments with one-line descriptions.
- **Signals:** compact live bars for every signal and pulses for events (heartbeat, breath in and out, EDA burst). Show the `focus` warning (it measures activation).
- **Mappings:** for the current scene, edit each mapping (signal, input, in-range, curve, invert, on/off), add and remove mappings, live.
- **Scenes:** save (download `.scene.json`), load (file picker), reset to the instrument's default.
- **SimData controls:** preset buttons (Baseline, Meditation, Stress, Drowsiness), pause, and "detach sensor" / "normalize" for testing Signal lost. Label them as controls that change SimData for everyone connected to it.
- **Volume.**
- **Phones first:** one column on small screens, touch targets ≥ 44 px, readable in sunlight, works on iPhone Safari and Android Chrome over plain http (no service worker, no AudioWorklet). Respect `prefers-color-scheme`.
- **Accessible:** real buttons and labels, keyboard usable, contrast AA.
- **Packs:** the build must include the starter pack under `packs/drone-starter/` (copy it from the repository's `packs/drone-starter/` in Vite's build, e.g. a small plugin or `publicDir` setup inside `apps/player/`), and pass that URL to the Drone Pack.
- Relative URLs only (`base: './'`), so the same build runs on GitHub Pages and from `serve`.

## Done when
- `npm run dev:player` with `npm run fake-simdata` shows live data, all four instruments play, mappings edit live, a Scene saves and loads back identically.
- A few tests for your own UI logic (Vitest; a DOM environment is fine).
- `npm run check` and `npm run build` pass. PR `T06: player` with screenshots at phone and laptop widths.
