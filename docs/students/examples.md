# Examples

Small projects to copy and start from. Each one is a folder with a web page that already works. Download it, run it, then make it your own. They work on your laptop and on your phone.

## Run an example

1. Download its `.zip` below and unzip it. You get a folder, for example `hello-sound`.
2. Open SimData.
3. In Terminal (on Windows: Command Prompt), type `npx blueprint-sound serve ` with a space at the end. Drag the folder onto the window: its path appears. Press Enter.
4. Open the **This laptop** address it shows in Chrome. On your phone, scan the QR code. Laptop and phone must be on the same Wi-Fi (the classroom router).

Open the folder in your code editor (for example VS Code). Change a file, save it and reload the page. Keep the Terminal window open: Ctrl + C stops `serve`. You need [Node.js](quickstart.md#install-nodejs-once) for `serve`, as in [your first sketch](first-sketch.md).

No SimData at hand? Add `?simdata=demo:` to the address, for example `http://localhost:8080/?simdata=demo:`. The page then plays a fake body. The **Try it** links below do the same.

Every example uses the look of the player: a white page and grey tiles, in its own `style.css`. Change it or delete it.

## Hello sound

One button, one instrument, and the body's state and heart rate on the page. Start here.

[Download hello-sound.zip](examples/hello-sound.zip) · [Try it](examples/hello-sound/?simdata=demo:)

Change first: change `'mood-pad'` to `'heart-breath'`, `'band-choir'` or `'drone-pack'`.

## Phone

A page made for a phone: **Tap to start sound** over the whole screen, a circle that breathes and turns yellow on every heartbeat. If a call or another app stops the sound, the button comes back.

[Download phone.zip](examples/phone.zip) · [Try it](examples/phone/?simdata=demo:)

Change first: draw something else with `bio.n('breath')`, from 0 (breathed out) to 1 (in).

## My Scene

Plays a Scene you saved in the [player](https://ecal-dxd.github.io/blueprint-sound/player/), with a Pause button and a volume slider. It lists what the Scene does, like "calm → pad".

[Download my-scene.zip](examples/my-scene.zip) · [Try it](examples/my-scene/?simdata=demo:)

Change first: press **Save Scene** in the player, put the file in the folder and write its name in `MY_SCENE`. A `.zip` works too, when your Scene has its own sounds.

No file at all: **Copy code**, next to **Save Scene** in the player, gives you a whole page with your Scene written in it, ready to paste.

## Crossing

A bell when calm rises past 60%, a pluck when it falls back. The page shows calm as a bar with the level as a line, and flashes yellow on each [crossing](glossary.md#crossing). The crossing runs your own code, so it can change anything on the page, with or without sound.

[Download crossing.zip](examples/crossing.zip) · [Try it](examples/crossing/?simdata=demo:)

Change first: change `SIGNAL` and `LEVEL` at the top. In SimData, switch between Meditation and Stress to cross the level.

## Own sounds

Two sound files in a `sounds/` folder. Rain loops all the time, louder as you breathe in and clearer as you get calm. A drop plays on every heartbeat, on a different note each time.

[Download own-sounds.zip](examples/own-sounds.zip) · [Try it](examples/own-sounds/?simdata=demo:)

Change first: put your own WAV or MP3 in `sounds/` and change the file names in `FILES` and `SCENE`. Only use sounds you made or whose licence lets you share them.

## p5.js sketch

A [p5.js](https://p5js.org/) sketch that draws the body and plays Heart & Breath: a circle that breathes, a yellow pulse on each heartbeat, and a ring when calm crosses 60%. The code is in `sketch.js`.

[Download p5-sketch.zip](examples/p5-sketch.zip) · [Try it](examples/p5-sketch/?simdata=demo:)

Change first: in `draw()`, use another signal: `bio.n('focus')`, `bio.n('alpha')` or `bio.n('eda.phasic')`. `focus` measures activation, not good concentration.

## Vite app

The same kind of page as a project with npm and [Vite](https://vite.dev/), for when your code grows into several files or uses other npm packages. You write `import { connect } from 'blueprint-sound'`.

[Download vite-app.zip](examples/vite-app.zip)

This one runs with npm instead of `serve`. In Terminal, go into the folder (type `cd `, drag the folder, press Enter), then:

```sh
npm install
npm run dev
```

Open the **Local** address in Chrome, or the **Network** address on your phone. Save a file and the page reloads by itself. The phone gets SimData's live data through your laptop, as with `serve`.

## Several Scenes

Two Scenes playing together, a pad for calm and a drone for tension, each with its own volume and Mute. With **Follow the body's state** on, the sound crossfades by itself when SimData's state changes. The guide is [Several Scenes in your app](scenes-in-your-app.md).

[Download several-scenes.zip](examples/several-scenes.zip) · [Try it](examples/several-scenes/?simdata=demo:)

## Tone.js

Synths and effects from [Tone.js](https://tonejs.github.io/), moved by the body: a kick on every heartbeat, wind that breathes, a pad that opens up with calm and pulses with focus, bells when calm crosses 70% or falls under 30%, and a beat whose tempo is the heart rate (muted at first). (`focus` measures activation, not good concentration: it is highest under Stress.) The guide is [Tone.js in your sketch](tonejs.md).

[Download tonejs.zip](examples/tonejs.zip) · [Try it](examples/tonejs/?simdata=demo:)

Change first: in `calmPadAndBells`, change the pad's notes `['D3', 'A3', 'E4']` or the bell's `note`; in `heartTempo`, change the bass line `['D2', 'D2', 'A1', 'E2']`. Phones can't run a few Tone.js effects, such as `Freeverb`: keep `Tone.Reverb` (list in the [guide](tonejs.md#8-on-a-phone)).

## No internet?

The examples load the toolkit from the internet. On a Wi-Fi without internet, open `index.html` and change

```html
<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script>
```

to

```html
<script src="/blueprint-sound/blueprint-sound.iife.js"></script>
```

`serve` has its own copy at that address, so this works with no internet, but only through `serve`. The p5.js example loads p5.js from the internet too: save [p5.min.js](https://cdn.jsdelivr.net/npm/p5@2/lib/p5.min.js) in the folder and change its line to `<script src="p5.min.js"></script>`. The Vite app needs the internet only for `npm install`. The Tone.js example needs Tone.js too: see [No internet?](tonejs.md#no-internet) in its guide.
