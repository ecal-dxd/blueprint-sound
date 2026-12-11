# Releasing v1 (Tuesday 15 December 2026)

For Martial. On Tuesday the repository goes public, the site goes live at **https://ecal-dxd.github.io/blueprint-sound/**, and version **1.0.0** of `blueprint-sound` goes to npm from your account. Allow about 30 minutes, and follow the steps in order: a published npm version can't really be taken back (see [If something goes wrong](#if-something-goes-wrong)).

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

- `npm run release:check` must end with **Release check passed** and show no `Pending` line (a pending line means the serve command or the starter pack has not landed). Read the size line: the tarball should be well under 10 MB. A warning about exact copies means the starter pack ships twice (once inside the player); that is allowed.
- `npm run build:site -- --strict` must pass: no broken link in the landing page or the student docs.
- To look at the site before it goes live: `npm run preview:site`, then open the address it prints.

## 1. Make the repository public

Everything on GitHub becomes visible: the code, every branch, all commits, pull requests with their comments, and Actions logs. First:

- Delete branches that are merged (GitHub → **Branches**).
- Make sure nothing secret or personal is in the repository. A quick search on `main`:

  ```sh
  git grep -nIiE 'api[_-]?key|password|secret|token' -- . ':!package-lock.json'
  ```

Then: **Settings → General → Danger Zone → Change repository visibility → Make public**.

## 2. Turn on GitHub Pages

1. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
2. **Actions → Pages → Run workflow** on `main`. Making the repository public does not start it by itself. Until now the workflow built the site on every push to `main` but skipped deploying, because the repository was private.
3. After two minutes or so, open https://ecal-dxd.github.io/blueprint-sound/ and check the landing page, the Player, the Bridge page and the docs. Open the Player on a phone too (live data on phones needs `serve`, see the landing page).

From now on, every push to `main` updates the site, independently of npm.

## 3. Set the version to 1.0.0

```sh
npm version 1.0.0 -w blueprint-sound     # updates package.json and package-lock.json
git commit -am "Release blueprint-sound 1.0.0"
git tag v1.0.0
git push origin main --tags
```

If `main` is protected, push the commit on a branch, merge its pull request, then tag the merge commit.

## 4. Publish to npm

```sh
npm login                         # sign in in the browser, with 2FA
cd packages/blueprint-sound
npm publish --dry-run             # runs the release check and lists the files; uploads nothing
npm publish                       # asks for 2FA, then uploads
```

`npm publish` runs the release check again by itself and stops if anything is wrong, for example a version still at 0.x, a missing README or a missing player. Then check https://www.npmjs.com/package/blueprint-sound.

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

## Fixes during the semester (1.0.x)

Students load major version `@1`: they get fixes automatically, so 1.x must never break their code (ADR 0002). A breaking change waits for 2.0.0, after the semester.

1. Merge the fix into `main` with CI green.
2. `npm version patch -w blueprint-sound`, commit, tag (`v1.0.1`), push.
3. `npm run build && npm run release:check`, then `npm publish` from `packages/blueprint-sound`.
4. jsDelivr caches `@1` for up to 7 days. To update it now, purge `https://cdn.jsdelivr.net/npm/blueprint-sound@1` at https://www.jsdelivr.com/tools/purge.
5. A student who still gets the old `serve` command can run `npx blueprint-sound@latest serve`.

Later, publishing could move to GitHub Actions with npm trusted publishing (no tokens on laptops, signed provenance). Not needed for v1.

## What the checks do

| Command | Where | What |
|---|---|---|
| `npm run build` | root | Package (ESM, CDN script, types, Node code of `serve`), then the player and the bridge page, then copies the player into `dist/player/` and the starter pack's web files into `dist/packs/drone-starter/`. |
| `npm run release:check` | root or package | Runs `npm pack --dry-run` and fails if the tarball misses a required file, if a pack names a file that is missing, if a sound file sits outside a pack, or if any pack (shipped or in `packs/`) has a licence other than CC0 or CC-BY. Prints the size and warns above 10 MB. |
| `npm run release:check -- --allow-pending` | CI | Same, but files whose ticket has not landed yet are warnings. |
| `npm run build:site` | root | Builds `site/dist/`: landing page, `player/`, `bridge/`, and `docs/students/*.md` as HTML in `docs/`, then checks every link. `--strict` turns broken links into errors. |
| `prepublishOnly` | package | `npm publish` runs the release check with `--publish`: version 1.0.0 or more and a README are required too. |

CI (`.github/workflows/ci.yml`) runs check, build and the release check on every pull request and on `main`, with Node 22 and 24. The Pages workflow (`.github/workflows/pages.yml`) builds the site on every pull request (a dry run) and on `main`, and deploys it from `main` once the repository is public.
