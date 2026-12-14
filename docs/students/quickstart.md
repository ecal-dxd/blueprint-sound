# Quickstart

From nothing to sound in about 10 minutes: SimData makes a body, the player turns it into sound. Then you add your phone and a keyboard.

You need:

- A laptop, Mac or Windows.
- Chrome or Edge on the laptop.
- SimData (step 1).
- For your phone: Node.js on the laptop (step 4) and the classroom Wi-Fi router.
- For a keyboard: a USB cable.

If you can, install SimData (step 1) and Node.js (step 4) at home before class.

Words you don't know are in the [Glossary](glossary.md). When something goes wrong, see [Troubleshooting](troubleshooting.md).

## 1. Install and open SimData

SimData is the app that simulates a body: breath, heartbeat, brain waves (EEG) and skin (EDA). Everything in this toolkit listens to it.

### On a Mac

1. Download SimData for Mac (the `.dmg` file) from [SimData's releases page](https://github.com/ecal-mid/datastreamer/releases), or get the file from your teacher.
2. Open the `.dmg` and drag SimData into the Applications folder.
3. SimData is not signed by Apple, so your Mac blocks it the first time. Open Terminal (press Cmd + Space, type Terminal, press Enter), paste this line and press Enter: `xattr -cr /Applications/SimData.app`
4. Open SimData from the Applications folder.
5. If your Mac asks "Do you want the application SimData.app to accept incoming network connections?", click **Allow**.
6. Leave SimData open while you work. Its window shows the body moving.

No Terminal? Try to open SimData once and click **Done**. Then open System Settings, click **Privacy & Security**, scroll down to Security and click **Open Anyway** (it shows for about an hour after you tried). Enter your password. On macOS 14 or older, right-click SimData and choose **Open** instead.

<!-- screenshot: System Settings, Privacy & Security, "Open Anyway" for SimData -->

### On Windows

1. Download SimData for Windows from [SimData's releases page](https://github.com/ecal-mid/datastreamer/releases), or get the file from your teacher.
2. Open it. If Windows says "Windows protected your PC", click **More info**, then **Run anyway**.
3. If Windows Defender Firewall asks, tick **Private networks** and click **Allow**.
4. Leave SimData open while you work.

## 2. Open the player

1. On your laptop, open **Chrome** (or Edge). Safari can't reach SimData from this page: see [Troubleshooting](troubleshooting.md#safari-on-a-laptop-cant-reach-simdata).
2. Go to **https://ecal-dxd.github.io/blueprint-sound/player/**
3. Chrome asks "ecal-dxd.github.io wants to: Access other apps and services on this device". Click **Allow**. This lets the page read SimData on your laptop. (Older versions of Chrome say "Look for and connect to any device on your local network".)

<!-- screenshot: Chrome's "Access other apps and services on this device" prompt on the player -->

## 3. Build your first Scene

A Scene is your set of mappings: each mapping connects one part of the body to one part of the sound. At the top right: the four body states and a circle that opens the menu. At the bottom: your Scene's name and **Save Scene**.

1. Click **New Scene**. This also starts the sound: browsers only play sound after a click or a tap. Made a Scene before? Click **Upload a Scene** instead, or **Continue**.
2. Your Scene starts empty, so you hear nothing yet.
3. The circle at the top right is black: SimData is live. If it stays grey and the player says **Can't reach SimData**, see [Troubleshooting](troubleshooting.md#cant-reach-simdata). No SimData at all? Click **Use the demo body** to use a fake body for now.
4. Click **New mapping**. On the right, the window shows how each part of the body arrives right now. Keep **Signal**, choose **Breath** (a part of the body), then **Warm pad** (a sound). You hear it straight away: the pad gets louder as the lungs fill (**Pause** stops it while you choose). Click **Create**: **Breath → Warm pad** joins your **Scene** and keeps playing. The **Visualizer** on the right draws the breath and what the sound gets. To use your own WAV or MP3 files, click **Add your sounds** in the same window.
5. Under **Suggestions**, click **Add** next to **Heartbeat → Soft thump**. Now a soft thump plays on each heartbeat.
6. A sound when a signal reaches a level: click **New mapping**, choose **Crossing**, then **Calm**. The live view draws a line at the **Level**: drag it up or down, or move the **Level** slider. Choose **Up** (calm rises past it), **Down** (calm falls past it) or **Both**, then **Bell**. Each yellow mark on the live view is a time the bell plays. Click **Create**: it joins your Scene with its level in its name, like **Calm over 55% → Bell**. A [crossing](glossary.md#crossing) fires once each time, even when the signal wobbles around the level.
7. At the top right, press **Baseline**, **Meditation**, **Stress** and **Drowsiness**. The body glides to the new state over 3 seconds, and the background shading changes with it. Stress has a fast heart and short breaths. Meditation is slow and deep.
8. Change a mapping: click its name to open it. Drag the two ends of **Part of the signal** to use only part of it (the sound plays only while the signal is inside that part), raise **Contrast** to make small changes of the signal easier to hear, set its **Smoothing**, or turn on **Flip**. Move **Note** to make the sound higher or lower; for an event, choose which note it plays **Each time**. On a crossing, move its **Level** or change its **Direction**. Under **Also changes**, press **+ Pitch**, **+ Brightness**, **+ Pan** or **+ Space** so the same signal also bends the sound's pitch, opens or muffles it, moves it left to right, or sends it into a room; its **Amount** slider sets how far. (On an event, choose which signal moves it.) To use another part of the body or another sound, remove the mapping and create a new one.
9. Press the speaker on a mapping's line to mute it (it stays in your Scene, silent), or the cross to remove it. To rename it, point at its name and press the pencil (on a phone the pencil is always there).
10. Save your Scene: click **Save Scene** at the bottom right. Your browser downloads a file that ends in `.scene.json`. To get it back, click **New or upload** at the bottom left, then **Upload a Scene**.
11. Hear your Scene in your own page: click **Copy code**, next to **Save Scene**. Choose what you need in the list (a whole page, a page with a canvas for your visuals, or only the code for a page you already have), look at the code, then click **Copy code** and paste it. The code holds your whole Scene, tones you made included. Your own sound files can't go in code: save the Scene's `.zip` and put it next to your page, as the window says. Run the page with `npx blueprint-sound serve` (see [Examples](examples.md#run-an-example)).

The **Body** buttons change SimData for everyone connected to it: your other tabs, your phone and the bridge page.

<!-- screenshot: the player on a laptop, with Breath → Warm pad and Heartbeat → Soft thump in the Scene -->

### Hear a signal get lost

Pause SimData in its own window. The player says **SimData is paused**: the sound fades out over about 2 seconds and the heartbeat stops. Press **Play** in the player and it comes back. Then make a sensor detach in SimData: the brain waves and the skin go quiet, breath and heart keep going. Press **Reattach sensor** in the player to fix it. See [Signal lost](glossary.md#signal-lost).

### Loop a part of a playlist

SimData can play a playlist: recordings one after the other, each for a while (a step), like rest, then stress, then recovery. At the top right, click **Playlist** (on a phone, the list icon) and choose one. Its steps appear above your Scene, as wide as they last, and a thin line shows how far the step playing has gone.

- Tap a step to go there.
- Click **Loop** to hear the step playing again and again while you change your Scene. To loop several steps, drag across them, for example the stress and the recovery after it. Each time, SimData goes back to the first one with the same 3-second fade as between any two steps.
- Click **Loop** again to stop. A body button at the top right leaves the playlist.

The loop runs in the player: it stops when you close the page. Like the body buttons, a playlist changes SimData for everyone connected to it.

### A sound for each step

While a playlist plays, each mapping can play in every step or only in the steps you choose. Open a mapping and, under **Plays in**, keep **Every step** or press the steps it plays in (a yellow dot marks the step playing now). **New mapping** has the same **Plays in** row. Your Scene then lists its mappings under the steps they play in. In the other steps a mapping's sound fades out over about 2 seconds, like a lost signal, and its events stay silent. The Scene file keeps the steps, so your own page plays them the same way.

### Background music

A background is a sound that plays on its own, whatever the body does: music, rain, a drone under everything else. In **New mapping**, choose **Background**, then a sound (one of yours, a built-in tone, or **Create a tone**), its **Volume**, and, while a playlist plays, the steps it plays in. It keeps playing when a signal is lost. In the steps it doesn't play in, it fades out, and fades back in when its step comes.

### The built-in sounds

| Sound | What you hear | Good for |
|---|---|---|
| **Soft tone** | A round, organ-like note that holds. | a signal |
| **Warm pad** | A wide, slowly moving chord tone that holds. | a signal |
| **Airy breath** | Soft noise with a pitch, like wind. | a signal |
| **Pluck** | A short plucked string. | an event |
| **Bell** | A ringing bell. | an event |
| **Soft thump** | A low, soft drum hit. | an event |

A signal holds its sound and sets how loud it is. An event plays its sound once each time it happens.

### Make your own tone

In **New mapping**, under **Sound**, click **Create a tone**. A second window opens, and you hear the tone straight away.

1. Pick a starting point under **Start from**, like **Glow** or **Pluck**.
2. Choose its **Character**: **Soft** (almost a pure note), **Round** (like a flute), **Bright** (like strings), **Buzzy** (like a reed) or **Airy** (noise with a pitch, like wind).
3. Move **Brightness** (dark to bright), **Thickness** (one voice, or many slightly out of tune, spread left and right), **Movement** (a slow pulse) and **Octave**.
4. For an event, choose whether it **Holds** or **Dies away**, and how long it takes to **Fade in** and **Fade out**.
5. Press **With Breath** (or the part of the body you chose) to hear it as the mapping will play it, or **Steady** to hear it on its own.
6. Give it a name and click **Use this tone**. It becomes the mapping's sound, and comes back under **Your tones** for your next mappings.

Your tone is saved in your Scene as a short recipe, so it needs no sound file and plays in your own pages too. To change it later, open its mapping and click **Change this tone**.

**About focus:** focus measures activation, not good concentration. It is highest under Stress and lowest in Drowsiness. So a sound driven by focus is loudest under Stress.

## 4. On your phone

A phone gets live data from a small server on your laptop. You start it with one command.

### Install Node.js (once)

1. Go to [nodejs.org](https://nodejs.org) and download the **LTS** version.
2. Open the file and install it with the default choices.
3. Check it: open Terminal on a Mac (Cmd + Space, type Terminal) or Command Prompt on Windows (Start, type `cmd`). Type `node -v` and press Enter. You should see `v20` or a higher number.

### Start the server

1. Connect your laptop and your phone to the **same Wi-Fi: the classroom router**. Ask your teacher which Wi-Fi it is. It has internet, and it lets phones reach laptops, which school Wi-Fi often doesn't.
2. Make sure SimData is open.
3. In Terminal (on Windows: Command Prompt), type `npx blueprint-sound serve` and press Enter.
4. The first time, it asks "Ok to proceed? (y)". Type `y` and press Enter.
5. If your Mac or Windows asks whether node may accept incoming connections, click **Allow**. On Windows, tick **Private networks**.
6. It shows the address for phones, like `Phones  http://192.168.1.23:8080`, and a QR code.
7. Scan the QR code with your phone's camera and open the link. Or type the Phones address into the phone's browser. It starts with `http://`, not `https://`. The browser may say "Not secure": that is normal on the classroom network.
8. Tap **New Scene** (or **Continue**).
9. Keep the Terminal window open while you work. To stop the server, click in it and press Ctrl + C.

<!-- screenshot: Terminal after npx blueprint-sound serve, with the address and the QR code -->

### iPhone

- No sound? Turn off Silent mode (the switch on the side, or the Action button or Control Centre on newer iPhones) and turn the volume up.
- Keep the screen on while you work: Settings → Display & Brightness → Auto-Lock → Never. Set it back after class.
- If the sound stops after the screen locked or you switched apps, come back and tap the page.

### Android

- No sound? Press a volume button and turn up the **media** volume. Check that Do Not Disturb is off.
- Keep the screen on while you work: Settings → Display → Screen timeout, and choose a long time.

Want your own page on the phone instead of the player? See [Your first sketch](first-sketch.md).

## 5. A keyboard with built-in sounds

The bridge page turns the body into MIDI: notes and controls that a keyboard plays with its own sounds. It works in Chrome or Edge on a laptop only, not in Safari and not on phones.

1. Connect the keyboard to your laptop with a USB cable (the keyboard's "USB to host" port) and turn it on. A keyboard with only round 5-pin MIDI sockets needs a USB-MIDI interface.
2. Make sure SimData is open.
3. In Chrome or Edge, go to **https://ecal-dxd.github.io/blueprint-sound/bridge/**
4. Chrome asks two questions: to access other apps and services on this device (that is SimData), and to use your MIDI devices. Click **Allow** both times.
5. Under **Output**, choose your keyboard.
6. Under **Profile**, choose **Keyboard (GM)**.
7. Listen: a kick drum on each heartbeat, a pad chord that swells with the breath and changes on each breath out, a cymbal on each EDA burst. Each preset picks a different keyboard sound.
8. Notes that won't stop? Press **Panic**.

Keyboards differ. If one part is missing (for example the reverb doesn't change), that keyboard may not support it. If your keyboard has a GM mode, turn it on.

<!-- screenshot: the bridge page with a keyboard chosen as Output and the Keyboard (GM) profile -->

### Music software instead of a keyboard (optional)

- **Mac:** GarageBand and other music apps listen through the IAC Driver. Open Audio MIDI Setup, choose Window → Show MIDI Studio, double-click **IAC Driver** and tick **Device is online**. In the bridge page, choose **IAC Driver Bus 1** as Output.
- **Windows:** Windows has a built-in General MIDI synth. If **Microsoft GS Wavetable Synth** appears under Output, choose it with **Keyboard (GM)**: no install needed. For other music software, install [loopMIDI](https://www.tobias-erichsen.de/software/loopmidi.html) (free), add a port, and choose that port in the bridge page and in your software. On an up-to-date Windows 11, a loopback port of Windows MIDI Services works too.
- In music software, use the **Software (map)** profile. To link one signal to one knob, start your software's MIDI learn, then press **Learn** next to that signal in the bridge page: only that signal is sent, about once a second, until you press it again.

## Next

- [Troubleshooting](troubleshooting.md): the common problems and their fixes.
- [Glossary](glossary.md): every word, with an example from the player.
- [Your first sketch](first-sketch.md): your own page, in week 2.
- [Examples](examples.md): small projects to download and start from.
