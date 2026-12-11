# T04 · Instruments: Mood Pad and Drone Pack

## Goal
The other two instruments of the player, plus the pack loader that lets students play their own drone packs later.

## Read first
`CLAUDE.md`, `CONTEXT.md` (Pack, Instrument, Mapping, Scene, Signal lost), `contracts.ts` (`Instrument`, `InstrumentDefinition`, `PackManifest`, `LoadedPackRef`), `docs/simdata-protocol.md` §5.

## You own
`packages/blueprint-sound/src/instruments/mood-pad.ts`, `drone-pack.ts`, helpers named `mood-pad-*.ts` / `drone-pack-*.ts`, the new folder `packages/blueprint-sound/src/packs/` (loader and validation), and `packages/blueprint-sound/test/instruments-t04*.test.ts`. Export the pack API from `src/packs/index.ts`; the core thread will add `export * from './packs/index.js'` to `src/index.ts` (request it in your PR).

## The instruments
- **Mood Pad** (`mood-pad`): a warm chord pad. `mood` (from calm) moves the harmony from minor and tense to major and open; `brightness` (from focus or beta) opens the filter and adds movement; `swell` (from breath) breathes the level; `density` adds or removes chord tones. Trigger `chord`: move to the next chord in the current mode on each `breath.out`. Default scene: calm→mood, focus→brightness, breath→swell; breath.out→chord. Note in its description that focus measures activation.
- **Drone Pack** (`drone-pack`): plays a pack (see `PackManifest`): every layer loops seamlessly (`loopStart`/`loopEnd`), each layer id is an input (0–1, equal-power gain), and `oneshots` play on triggers named after their event (`eda.burst` → trigger `eda.burst`). Inputs are known only after the pack loads, so `create()` loads first. Default scene: the pack's `defaultMappings` plus its oneshot events.

## Pack loader (`src/packs/`)
- `parsePack(json: unknown): PackManifest` with readable errors; `loadPack(baseUrl: string): Promise<LoadedPackRef>` fetches `pack.json`.
- `DEFAULT_PACK_URL`: where the starter pack lives. Resolve, in order: the `pack` option; a pack folder next to the loaded script (`import.meta.url` for ESM; for the CDN script, capture `document.currentScript.src` at load time) at `packs/drone-starter/`; else `https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/packs/drone-starter/`. T10 copies the starter pack into `dist/packs/drone-starter/`.
- The starter pack itself comes from T09 (`packs/drone-starter/pack.json` with layers `sub`, `body`, `air`, `tension` and a `eda.burst` oneshot). Until it lands, test with a tiny generated pack in your tests.

## Rules
Plain Web Audio, no AudioWorklet, no dependencies; smooth everything; `setLost` fades over ~2 s; peak ≤ −6 dBFS at defaults; `create()` works with an `OfflineAudioContext`.

## Done when
- Tests: Mood Pad renders and changes chord on trigger; pack validation rejects bad manifests with clear messages; Drone Pack loads a generated pack (mock `fetch`), loops, maps inputs, plays a oneshot, fades on `setLost`.
- A manual page `packages/blueprint-sound/test/manual/instruments-t04.html`.
- `npm run check` and `npm run build` pass. PR `T04: Mood Pad, Drone Pack and packs`.
