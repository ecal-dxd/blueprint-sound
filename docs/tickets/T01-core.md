# T01 · Core: connect(), signals, events, signal lost

**Owner:** the core thread (it also integrates everything on Monday 14 December).

## Goal
`connect()` returns a `Bio` (see `contracts.ts`) that every other piece uses: smoothed signals in units and 0–1, derived values, events on the right time, and an honest status, including Signal lost.

## You own
`packages/blueprint-sound/src/core/**`, `packages/blueprint-sound/test/core*.test.ts`. As integrator you may also edit `contracts.ts`, `src/index.ts` and `bio-schema.json` on `main` when another ticket requests a contract change.

## Contract
`export function connect(options?: ConnectOptions): Bio` exactly as in `contracts.ts`.

## Behaviour
- **URL:** `options.url`, else `?simdata=`, else `ws://<page host>/simdata` when the page is http from a non-local host (phone on `serve`), else `ws://127.0.0.1:8081`. `demo:` / `demo:<preset>` / `options.demo` use `FakeSimDataSocket`. `fallbackToDemo` switches after N seconds without a frame.
- **Reconnect** with backoff (0.5 s doubling to 5 s), forever, while not closed.
- **Parse** SIMDATA_INIT, CONTROL_STATE and frames (frames have `biometrics`). Ignore anything else.
- **Normalise** with `schema/index.ts`. `value()` and `n()` are one-pole smoothed (time constant `smoothing`, default 0.15 s) and evaluated on read against `clock()`.
- **Derived:** `heart.phase` from a phase accumulator on bpm; `breath.phase` from `respiration.value` and the inhale/exhale flag (0 at inhale start, ~0.5 at exhale start); `breath.rate` in breaths per minute from the last turns.
- **Events:** `heartbeat` from the accumulator, scheduled with `lookahead` (fire up to 0.05 s early, `time` = exact beat time); `breath.in` / `breath.out` on the phase flag; `eda.burst` when phasic rises above 0.05 µS after being under 0.02; `state.change`, `stage.change` on string changes (with `stateIdOf`); `artifact.on` / `artifact.off` on flag edges. Run the scheduler on a timer (~10 ms) so beats keep their time between 30 Hz frames.
- **Status and Signal lost:** paused (from INIT/CONTROL_STATE, and also when frames repeat identically for `staleAfter`) → every signal lost with `'paused'`, heartbeat stops; detached (artifact flag and all EEG bands exactly 0) → `LOST_ON_DETACH` signals lost with `'detached'`; socket closed or no frame for `staleAfter` → all lost with `'disconnected'`. While lost, `value()`/`n()` hold the last good value. Emit `onStatus` only on change.
- `send()` JSON-encodes commands; `useClock()` swaps the clock (startAudio sets the AudioContext clock); `close()` stops timers and the socket.

## Done when
- Unit tests drive the core with `FakeSimDataSocket` / `SimDataSimulator` (fake timers): heartbeat count matches bpm over 60 s within ±1; breath events alternate; pause and detach produce the right lost reasons and hold values; reconnect after close.
- `npm run check` and `npm run build` pass. PR `T01: core` to `main`.
