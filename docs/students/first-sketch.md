# Your first sketch

Your own web page that plays SimData, on your laptop and on your phone. This is for week 2. You need SimData and Node.js, as in the [Quickstart](quickstart.md).

## 1. Make the page

1. Make a folder called `my-sketch`.
2. In a code editor (for example VS Code), make a file called `index.html` in that folder.
3. Paste this and save:

```html
<!doctype html>
<meta name="viewport" content="width=device-width, initial-scale=1">
<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script>
<button id="start">Start sound</button>
<script>
  const bio = BlueprintSound.connect();          // SimData on this laptop, or the laptop that served this page
  bio.on('heartbeat', (beat) => console.log('beat', beat.bpm));
  document.getElementById('start').onclick = async () => {
    const audio = await BlueprintSound.startAudio({ bio });
    await BlueprintSound.play('mood-pad', bio, audio);
  };
</script>
```

## 2. Run it

1. Open SimData.
2. In Terminal (on Windows: Command Prompt), type `npx blueprint-sound serve ` with a space at the end. Drag your `my-sketch` folder onto the window: its path appears. Press Enter.
3. On your laptop, open the **This laptop** address it shows (usually `http://localhost:8080`) in Chrome. On your phone, scan the QR code. Laptop and phone must be on the classroom router.
4. Click **Start sound**. You hear Mood Pad.
5. On the laptop, open the console (Cmd + Option + J on a Mac, Ctrl + Shift + J on Windows): you see `beat 72` on every heartbeat.

When you change `index.html`, save it and reload the page. Keep the Terminal window open. Ctrl + C stops `serve`.

Why `serve`? It gives your page an `http://` address on the Wi-Fi, so your phone can open it and get SimData's live data through your laptop.

## 3. Line by line

- `<!doctype html>` and `<meta name="viewport" …>`: this is a web page, and it fits a phone's screen.
- `<script src="https://cdn.jsdelivr.net/npm/blueprint-sound@1"></script>`: loads the toolkit from a CDN and gives you `BlueprintSound`. `@1` means version 1: you get fixes by themselves, and nothing that breaks your sketch during the semester.
- `<button id="start">Start sound</button>`: a button. Browsers only start sound after a click or a tap.
- `const bio = BlueprintSound.connect();`: connects to SimData. On your laptop it finds SimData by itself. On your phone, it goes through the laptop that served the page. `bio` holds every [signal](glossary.md#the-signals) and [event](glossary.md#the-events). No SimData? Write `BlueprintSound.connect({ demo: true })` to use the fake body.
- `bio.on('heartbeat', (beat) => console.log('beat', beat.bpm));`: runs on every heartbeat and writes the heart rate in the console. Other events work the same way: `bio.on('breath.out', (breath) => console.log('rate', breath.rate));` writes the breaths per minute on every breath out.
- `document.getElementById('start').onclick = async () => {`: what happens when someone clicks the button.
- `const audio = await BlueprintSound.startAudio({ bio });`: starts sound. Passing `bio` puts events on the audio clock, so beats land on time. `await` waits until the sound is ready.
- `await BlueprintSound.play('mood-pad', bio, audio);`: plays Mood Pad with its own Scene. Try `'heart-breath'`, `'band-choir'` or `'drone-pack'`.
- `};`: the end of the click.

## 4. Play your own Scene

Save a Scene in the player and copy the `.scene.json` file into `my-sketch`. Then replace the `play` line with these three (use your file's name):

```js
    const response = await fetch('my-scene.scene.json');
    const scene = BlueprintSound.parseScene(await response.json());
    await BlueprintSound.play(scene.instrument, bio, audio, scene);
```

If the file has a mistake, `parseScene` says which one.

Several Scenes at once, with volume, pause and crossfades that follow the body's state: see [Several Scenes in your app](scenes-in-your-app.md).

Synths and effects from Tone.js, moved by signals and played by events: see [Tone.js in your sketch](tonejs.md).

## 5. Read a signal yourself

`bio.n('breath')` gives the breath from 0 to 1, and `bio.value('bpm')` the heart rate in beats per minute. Add this before `</script>` to make the page breathe:

```js
  function draw() {
    const light = 15 + bio.n('breath') * 60;
    document.body.style.background = `hsl(200 50% ${light}%)`;
    requestAnimationFrame(draw);
  }
  draw();
```

## 6. When a signal crosses a level

A [crossing](glossary.md#crossing) is an event you make yourself: pick a signal and a level from 0 to 1. Add this before `</script>`:

```js
  bio.onCross('calm', 0.7, (e) => console.log('calmer', e.value));
```

It writes "calmer" each time calm rises past 0.7. For the other way, write `{ level: 0.7, direction: 'down' }` instead of `0.7`, and `direction: 'both'` for either way: `e.direction` then says `'up'` or `'down'`. Nothing happens for where the signal starts, only when it crosses. The signal has to go a little past the level (`margin`, 0.02 by default), so a signal that wobbles around 0.7 counts once.

The level is from 0 to 1, like `bio.n()`. For a heart rate of 90 beats per minute, write `BlueprintSound.normalise('bpm', 90)`.

To play a sound on it, put the crossing in your Scene's `"events"`, with the sound it plays in `"to"`:

```json
{ "from": "calm", "level": 0.7, "direction": "up", "to": "bell" }
```

## More to start from

[Examples](examples.md) has small projects like this one, ready to download: a phone page, your own sounds, a crossing, a p5.js sketch, a Scene from the player and a Vite app.

## No internet?

The page loads the toolkit from the internet. On a Wi-Fi without internet, change the first `<script>` line to:

```html
<script src="/blueprint-sound/blueprint-sound.iife.js"></script>
```

`serve` has its own copy at that address, so this works with no internet, but only through `serve`.
