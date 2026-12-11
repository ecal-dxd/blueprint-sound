# T08 · `npx blueprint-sound serve`

## Goal
One command on the student's laptop that lets a phone on the same Wi-Fi open the player, or the student's own project, with live SimData (ADR 0003: iPhones block live data on secure pages, so phones load plain http from the laptop).

## Read first
`CLAUDE.md`, `docs/adr/0003-*.md`, `docs/simdata-protocol.md` §2 (ports, `/status`), `contracts.ts` → `ConnectOptions.url` (how the core finds SimData).

## You own
`packages/blueprint-sound/bin/**`, `packages/blueprint-sound/src/node/**` (Node-only code, never imported by `src/index.ts`), `packages/blueprint-sound/test/serve*.test.ts`, and the `dependencies` field of `packages/blueprint-sound/package.json` (runtime dependencies for the CLI only, e.g. `ws` and a QR code library; keep them few).

## Command
```
npx blueprint-sound serve [folder] [--port 8080] [--simdata ws://127.0.0.1:8081] [--no-qr]
```
- Serves `folder` (default: the built player at `dist/player/`, copied there by T10) over **http on all interfaces**. If the player is missing, say how to build it.
- Also serves the package's own `dist/` at `/blueprint-sound/` (the CDN script and `packs/`), so a student's page can use `<script src="/blueprint-sound/blueprint-sound.iife.js">` with no internet (classroom router).
- **WebSocket proxy** at `/simdata` → SimData (`--simdata`). The core uses `ws://<page host>/simdata` automatically on such pages. One proxied connection per client; close both sides cleanly.
- Finds the laptop's LAN IPv4 addresses, prints `http://<ip>:<port>` and a QR code in the terminal, and serves the same QR as a page at `/qr`.
- Checks SimData (`GET /status` on its port) at start and every few seconds; prints plain messages ("SimData is not running: open the SimData app", "Phones can't connect? Your Wi-Fi may block devices: use the classroom router").
- Correct MIME types (html, js, mjs, css, json, wav, mp3, svg, png, webmanifest), `Cache-Control: no-store`, directory index, no directory listing outside the folder, path traversal blocked.
- Works on macOS, Windows and Linux with Node ≥ 20. Ctrl+C stops cleanly.

## Done when
- Tests: serve a temp folder on a free port, fetch files with the right MIME types, block traversal, proxy WebSocket frames from an in-process fake SimData (`SimDataSimulator` + `ws`), `/qr` responds.
- `npm run check` and `npm run build` pass. PR `T08: serve command` with a terminal screenshot or transcript.
