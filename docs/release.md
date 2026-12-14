# Releasing v1 (Tuesday 15 December 2026)

For Martial. The repository is public and the site is live at **https://ecal-dxd.github.io/blueprint-sound/** (both since 11 December). Version **1.0.0** of `blueprint-sound` went to npm from your account on 14 December, 1.1.0 the same day; the steps below are the first release, kept for reference, and [Fixes and new features during the semester](#fixes-and-new-features-during-the-semester-1x) covers the next ones. Allow about 20 minutes, and follow the steps in order: a published npm version can't really be taken back (see [If something goes wrong](#if-something-goes-wrong)).

## Before you start

- Every ticket's pull request is merged into `main`, and CI is green on `main`.
- On your Mac: Node.js 22 or 24, and npm.
- An npm account with two-factor authentication (2FA) on. Your colleague needs an npm account too.
- Owner rights on the `ecal-dxd` GitHub organisation.

## 0. Check `main` on your Mac

```sh
git switch main && git pull
npm ci
npm run check
npm run build
npm run release:check
npm run build:site -- --strict
```

- `npm run release:check` must end with **Release check passed** and show no `Pending` line (a pending line means the serve command or the starter pack has not landed). Read the size line: the tarball should be about 5 MB, well under 10 MB.
- `npm run build:site -- --strict` must pass: no broken link in the landing page or the student docs.
- To look at the site before it goes live: `npm run preview:site`, then open the address it prints.

## 1. Tidy the public repository

The repository has been public since 11 December, so everyone can see the code, every branch, all commits, pull requests with their comments, and Actions logs.

- Delete branches that are merged (GitHub → **Branches**).
- Make sure nothing secret or personal is in the repository. A quick search on `main`:

  ```sh
  git grep -nIiE 'api[_-]?key|password|secret|token' -- . ':!package-lock.json'
  ```

## 2. Check the site

GitHub Pages has been on since 11 December (Settings → Pages → Source: GitHub Actions), and every push to `main` redeploys the site, independently of npm. Open https://ecal-dxd.github.io/blueprint-sound/ and check the landing page, the Player, the Bridge page and the docs, on a laptop and on a phone (live data on phones needs `serve`, see the landing page). If the last deploy failed, **Actions → Pages → Run workflow** on `main`.

## 3. Tag the version

`main` already says **1.0.0** (`packages/blueprint-sound/package.json`) and `packages/blueprint-sound/CHANGELOG.md` lists what it contains. Tag the commit you publish:

```sh
git tag v1.0.0
git push origin v1.0.0
```

## 4. Publish to npm

```sh
npm login                         # sign in in the browser, with 2FA
cd packages/blueprint-sound
npm publish --dry-run             # runs the release check and lists the files; uploads nothing
npm publish                       # asks for 2FA, then uploads
```

`npm publish` runs the release check again by itself and stops if anything is wrong, for example a version still at 0.x, a missing README, a missing player or type declarations that point to missing files. Then check https://www.npmjs.com/package/blueprint-sound.

## 5. Add your colleague as co-owner

```sh
npm owner add <their-npm-username> blueprint-sound
npm owner ls blueprint-sound
```

With two owners, npm no longer lets anyone unpublish after 72 hours: you deprecate instead (below).

## 6. Check the CDN and `npx`

- https://cdn.jsdelivr.net/npm/blueprint-sound@1 shows a minified script. A brand-new package can take a few minutes to appear.
- https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/packs/drone-starter/pack.json shows the starter pack.
- In a new, empty folder: `npx blueprint-sound@1 serve` starts and prints a QR code.

## If something goes wrong

- **npm, within 72 hours of the first publish:** `npm unpublish blueprint-sound@1.0.0` works as long as no other package depends on it. A version number can never be reused, and after unpublishing every version you must wait 24 hours before publishing again.
- **npm, after 72 hours or with two owners:** `npm deprecate blueprint-sound@1.0.0 "Please use 1.0.1"`, then publish a fix. ([npm's unpublish policy](https://docs.npmjs.com/policies/unpublish/))
- **Pages:** fix on `main` and the site redeploys; to take the site down, **Settings → Pages → Unpublish site**.

That is why `npm run release:check` comes first.

## Fixes and new features during the semester (1.x)

Students load major version `@1`: they get fixes automatically, so 1.x must never break their code (ADR 0002). A breaking change waits for 2.0.0, after the semester.

1. Merge the fix into `main` with CI green.
2. `npm version patch -w blueprint-sound --no-git-tag-version` (`minor` for new features), add a line to `packages/blueprint-sound/CHANGELOG.md`, commit, tag (`v1.0.1`), push.
3. `npm run build && npm run release:check`, then `npm publish` from `packages/blueprint-sound`.
   `npm login --auth-type=web` and `npm publish --auth-type=web` print links to open in the browser (sign in, then confirm with 2FA) instead of asking for a code in the terminal. After a publish, npm lists a `0.0.0-stage` placeholder and the new version appears a few minutes later: wait and check https://www.npmjs.com/package/blueprint-sound, don't publish again.
4. jsDelivr caches `@1` for up to 7 days, URL by URL. To update it now, purge these at https://www.jsdelivr.com/tools/purge (one per line). Without it, a file new in this version (like the Tone.js add-on in 1.1.0) stays missing on `@1`:
   ```
   https://cdn.jsdelivr.net/npm/blueprint-sound@1
   https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/tonejs.iife.js
   https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/tonejs.js
   https://cdn.jsdelivr.net/npm/blueprint-sound@1/dist/index.js
   ```
5. A student who still gets the old `serve` command can run `npx blueprint-sound@latest serve`.

Later, publishing could move to GitHub Actions with npm trusted publishing (no tokens on laptops, signed provenance). Not needed for v1.

## What the checks do

| Command | Where | What |
|---|---|---|
| `npm run build` | root | Package (ESM, CDN script, types, Node code of `serve`), then the player and the bridge page, then copies the player into `dist/player/` and the starter pack's web files into `dist/packs/drone-starter/`. |
| `npm run release:check` | root or package | Runs `npm pack --dry-run` and fails if the tarball misses a required file, if a type declaration imports a file that is not in the tarball, if a pack names a file that is missing, if a sound file sits outside a pack, or if any pack (shipped or in `packs/`) has a licence other than CC0 or CC-BY. Prints the size and warns above 10 MB. |
| `npm run release:check -- --allow-pending` | CI | Same, but files whose ticket has not landed yet are warnings. |
| `npm run build:site` | root | Builds `site/dist/`: landing page, `player/`, `bridge/`, and `docs/students/*.md` as HTML in `docs/`, then checks every link. `--strict` turns broken links into errors. |
| `prepublishOnly` | package | `npm publish` runs the release check with `--publish`: version 1.0.0 or more and a README are required too. |

CI (`.github/workflows/ci.yml`) runs check, build and the release check on every pull request and on `main`, with Node 22 and 24. The Pages workflow (`.github/workflows/pages.yml`) builds the site on every pull request (a dry run) and on `main`, and deploys it from `main`.
