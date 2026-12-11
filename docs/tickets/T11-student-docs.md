# T11 · Quickstart and glossary for students

## Goal
Students go from nothing to sound in under 10 minutes on Friday 18 December, on a Mac (most of them) or Windows, on their laptop and their phone, without asking the teacher.

## Read first
`CLAUDE.md`, `CONTEXT.md`, `docs/v1-plan.md`, `docs/adr/0003-*.md`, `docs/gm-profile.md`, `docs/simdata-protocol.md` §1–2. Each ticket brief in `docs/tickets/` tells you what the tools will do; write against those briefs and check names again when pull requests land.

## You own
`docs/students/**` (Markdown; T10 publishes it on the site).

## Pages to write
- **`quickstart.md`**: 1) install and open SimData (macOS: the app is unsigned, so the first open needs right-click → Open, or `xattr -cr /Applications/SimData.app`; allow incoming connections when the firewall asks); 2) open the player on GitHub Pages in Chrome and allow the local network prompt; 3) tap to start sound, switch presets, try the four instruments, change a mapping, save a Scene; 4) on your phone: install Node.js (LTS), run `npx blueprint-sound serve`, scan the QR code, phone and laptop on the same Wi-Fi (the classroom router); iPhone: if you hear nothing, check the silent switch and volume, keep the screen on (turn off Auto-Lock while working); 5) a keyboard with built-in sounds: plug it in by USB, open the bridge page in Chrome, choose the keyboard and the Keyboard (GM) profile. Windows notes where steps differ (loopMIDI only for software synths).
- **`glossary.md`**: CONTEXT.md rewritten for students: each word, one or two sentences, an example from the player. Include the `focus` warning and what Signal lost sounds like.
- **`troubleshooting.md`**: the top problems and fixes: no sound (tap to start, silent switch, volume), "Can't reach SimData" (is it running, port 8081, firewall), phone can't connect (same Wi-Fi, school Wi-Fi blocks devices, use the router, http not https), Safari on a laptop can't reach SimData from the GitHub Pages site (use Chrome), MIDI page says no MIDI (Chrome or Edge on a computer), a sensor is detached (use Normalize in SimData).
- **`first-sketch.md`** (short, for week 2): the CDN snippet from the README, explained line by line, and how to run it on a phone with `serve`.

Plain English, short sentences, numbered steps, no jargon that the glossary does not define. Screenshots are welcome later; leave `<!-- screenshot: … -->` markers where they help.

## Done when
- Every command and name matches the briefs (and the code that has landed by then).
- PR `T11: student docs`.
