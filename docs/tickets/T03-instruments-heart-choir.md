# T03 · Instruments: Heart & Breath and Band Choir

## Goal
Two of the player's four instruments, as `InstrumentDefinition`s: they must sound good on laptop speakers and on a phone speaker.

## Read first
`CLAUDE.md`, `CONTEXT.md` (Instrument, Mapping, Scene, Signal lost), `contracts.ts` (`Instrument`, `InstrumentDefinition`, `Scene`), `docs/simdata-protocol.md` §5 (signals, ranges, rhythms).

## You own
`packages/blueprint-sound/src/instruments/heart-breath.ts`, `band-choir.ts`, any helper files named `src/instruments/heart-breath-*.ts` or `band-choir-*.ts` or `src/instruments/shared-t03-*.ts`, and `packages/blueprint-sound/test/instruments-t03*.test.ts`. Do not edit `instruments/index.ts` (the registry is already wired).

## The instruments
- **Heart & Breath** (`heart-breath`): a soft "lub-dub" on every heartbeat, plus a breath drone that swells and brightens as the lungs fill (a gentle pitch glide is welcome, like SimData's unused `BioSonification.ts`: 180→270 Hz). Inputs (0–1): `breath` (swell), `warmth` (filter, e.g. from calm), `pulse` (lub-dub level). Triggers: `beat` (strength → velocity), `inhale` and `exhale` (optional soft chime). Default scene: breath→breath, calm→warmth, coherence→pulse; heartbeat→beat.
- **Band Choir** (`band-choir`): six sustained voices, one per EEG band, each shifted up five octaves (×32) from the band's centre: delta 2 Hz → 64, theta 6 → 192, alpha 10 → 320, smr 13.5 → 432, beta 22 → 704, gamma 40 → 1280 Hz. Each band's power sets its voice level; give each voice a distinct timbre and slow movement so it sounds like a choir, not test tones. Inputs: `delta`…`gamma`, plus `air` (overall brightness). Triggers: `shimmer` (on state change). Default scene: each band to its own voice (smoothing 0.5 s) and calm→air; state.change→shimmer.

## Rules
- Plain Web Audio nodes only; no AudioWorklet; no dependencies. Smooth every parameter (`setTargetAtTime`), no zipper or clicks.
- `setLost(input, true)` fades what that input drives over ~2 s; `false` fades back. Band Choir under detach (EEG lost) fades all six voices but keeps a quiet pad if `air` is still live; never jump to a zero pitch.
- Respect a sensible loudness so the four instruments sit at similar levels (peak ≤ −6 dBFS at default settings).
- `create()` must work with an `OfflineAudioContext` for tests.

## Done when
- Tests render a few seconds in an `OfflineAudioContext` (if your environment lacks it, use a light fake and say so in the PR) and check: non-silent output, no NaN, triggers schedule at the given time, `setLost` fades.
- A manual page `packages/blueprint-sound/test/manual/instruments-t03.html` driven by `FakeSimDataSocket` and sliders.
- `npm run check` and `npm run build` pass. PR `T03: Heart & Breath and Band Choir`.
