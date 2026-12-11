# T02 · Audio start, master bus and phone survival

## Goal
`startAudio()` gives every page (the player and students' own projects) sound that starts reliably from one tap, on laptops and on phones loaded over plain http, and keeps going.

## Read first
`CLAUDE.md`, `docs/adr/0003-*.md`, `contracts.ts` (`StartAudioOptions`, `AudioKit`), and the phone notes in the project's research note `04-devices-apps.md` (P1 phone page: silent switch, screen lock, reconnect) if your thread can read `/mnt/project-files/research/`.

## You own
`packages/blueprint-sound/src/audio/**`, `packages/blueprint-sound/test/audio*.test.ts`.

## Contract
- `startAudio(options?: StartAudioOptions): Promise<AudioKit>` as in `contracts.ts`. Call it from a user gesture.
- Add and export from `audio/index.ts`: `tapToStart(options?: StartAudioOptions & { label?: string; container?: HTMLElement }): Promise<AudioKit>`: a full-screen "Tap to start sound" overlay (big touch target, accessible button) that calls `startAudio` on tap, removes itself and resolves.

## Behaviour
- One shared `AudioContext` per page (reuse it on a second call). Master bus: `input` gain → volume gain → `DynamicsCompressorNode` set as a limiter → destination. No AudioWorklet.
- If `options.bio`, call `bio.useClock(() => ctx.currentTime)`.
- **iPhone silent switch:** set `navigator.audioSession.type = 'playback'` when it exists, and also start a silent looping `<audio>` element inside the gesture (the known fallback that makes Web Audio play with the switch on silent). Verify the approach against current sources and note what you could not test.
- **Screen lock:** `keepAwake` uses the Screen Wake Lock API when available (secure context), otherwise a muted, inline, looping video fallback started in the gesture. Release both on `close()`.
- **Interruptions:** resume on `visibilitychange` and on the next tap when iOS reports `interrupted` or `suspended`; `onStateChange` reports running or not.
- `setVolume` ramps (no clicks).

## Done when
- Unit tests for the bus and volume (mock or a minimal fake AudioContext) and for `tapToStart` DOM behaviour (jsdom or happy-dom is fine as a dev dependency of the workspace root: note it in your PR).
- A manual test page in `packages/blueprint-sound/test/manual/audio.html` (a tone and a button) that Martial can open on an iPhone through `serve` on Wednesday.
- `npm run check` and `npm run build` pass. PR `T02: audio and phones`.
