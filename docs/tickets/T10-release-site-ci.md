# T10 · Build pipeline, GitHub Pages site and release checks

## Goal
On Tuesday 15 December, `main` builds into (1) the npm package `blueprint-sound` ready for Martial to publish, and (2) a GitHub Pages site at `https://ecal-dxd.github.io/blueprint-sound/` with the player, the bridge page and the student docs. Every pull request is checked by CI.

## Read first
`CLAUDE.md`, `docs/v1-plan.md`, `docs/adr/0002-*.md` (public code, `@1`, only shareable sounds), the package's `package.json` and `scripts/build.mjs`.

## You own
`.github/**`, a new `site/` folder (landing page source), a new root `scripts/` folder, `packages/blueprint-sound/scripts/**`, the `scripts` and `files` fields of `packages/blueprint-sound/package.json` and the `scripts` field of the root `package.json`, and `docs/release.md`.

## Pipeline
- **Package build** (`npm run build`): keep ESM + CDN script + types; then copy `apps/player/dist/` into `packages/blueprint-sound/dist/player/` (for `serve`, T08) and `packs/drone-starter/` web files into `dist/packs/drone-starter/` (for the Drone Pack default, T04). Root `build` order: package core → apps → copy steps.
- **Release check** (`npm run release:check`): `npm pack --dry-run` in the package; fail if the tarball misses `dist/index.js`, `dist/blueprint-sound.iife.js`, `dist/index.d.ts`, `dist/player/index.html`, `dist/packs/drone-starter/pack.json`, `bin/blueprint-sound.js`; fail if any `pack.json` in the tarball or in `packs/` has a licence other than CC0 or CC-BY (licence check from ADR 0002); print the tarball size (warn above 10 MB).
- **CI** (`.github/workflows/ci.yml`, already started): `npm ci`, `npm run check`, `npm run build`, `npm run release:check` on every pull request and on `main`.
- **Pages** (`.github/workflows/pages.yml`): on `main`, build and deploy `site/` + `player/` + `bridge/` + `docs/` (student docs from T11, rendered to HTML or served as Markdown via a tiny renderer you choose; no heavy static-site framework needed). Pages needs the repository to be public on a free plan: make the workflow ready and note in `docs/release.md` that it starts working on Tuesday when Martial makes the repository public and enables Pages (Settings → Pages → GitHub Actions).
- **Landing page** (`site/index.html`): what this is, buttons to the Player and the Bridge page, the Quickstart, the CDN snippet, the phone note (use `npx blueprint-sound serve` for live data on phones). Same plain, accessible, phone-first style as the apps.

## docs/release.md (for Martial)
Step by step for Tuesday: make the repository public; enable Pages; bump the version to `1.0.0`; `npm login` (with 2FA) and `npm publish` from `packages/blueprint-sound`; add a colleague as co-owner (`npm owner add <user> blueprint-sound`); check the CDN URL `https://cdn.jsdelivr.net/npm/blueprint-sound@1`. Mention that unpublishing is limited after 72 hours, so run `npm run release:check` first.

## Done when
- CI green on your PR; `npm run build && npm run release:check` pass locally; the Pages workflow validated (dry run or `act` if available; otherwise explain).
- PR `T10: build, site and release`.
