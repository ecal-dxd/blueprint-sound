# Troubleshooting

Find your problem below and try the fixes in order. Still stuck? Ask a classmate, then your teacher. Words you don't know are in the [Glossary](glossary.md).

## No sound

1. Start from the player's first window: click **New Scene**, **Upload a Scene** or **Continue**. Browsers only play sound after a click or a tap. On a phone that stopped the sound, tap anywhere on the page.
2. Is anything playing in your **Scene**? An empty Scene is silent, and so is a muted mapping: create a mapping, or press the speaker on a muted line.
3. Turn the volume up: on the laptop or phone, and the player's volume slider.
4. iPhone: turn off Silent mode (the switch on the side, or the Action button or Control Centre on newer iPhones).
5. Android: turn up the **media** volume, not the ringtone. Check that Do Not Disturb is off.
6. Look for a message above the **Body** buttons. If it says a signal is lost, the sounds it drives fade out on purpose: see [Signal lost](glossary.md#signal-lost).
7. Check where the sound goes: Bluetooth headphones may still be connected.
8. Reload the page and click **Continue**.

## Can't reach SimData

The player says "Can't reach SimData" and its status says **No SimData**. Or the bridge page can't find SimData.

1. Is SimData open? Open it and wait a few seconds: the page reconnects by itself.
2. Check that SimData runs: on the laptop, open http://127.0.0.1:8081/status in a browser. A line that starts with `{"status"` means SimData is running. If the page doesn't load, quit every copy of SimData and open it once. Only one app can use port 8081.
3. Using Safari? See [the next section](#safari-on-a-laptop-cant-reach-simdata).
4. Did you click **Block** when Chrome asked a question? See [I clicked Block in Chrome](#i-clicked-block-in-chrome).
5. On a phone? See [The phone opens the page but has no data](#the-phone-opens-the-page-but-has-no-data).
6. Still nothing? Click **Use the demo body** to keep working, and ask your teacher. **Use SimData** at the top brings you back once SimData runs.

## Safari on a laptop can't reach SimData

Safari doesn't let a secure page (an address that starts with `https://`, like the player on GitHub Pages) read live data from your laptop. Two fixes:

- Use **Chrome** or **Edge** for the player.
- Or run `npx blueprint-sound serve` (see [Quickstart, step 4](quickstart.md#4-on-your-phone)) and open the **This laptop** address it shows (`http://localhost:8080`). That works in any browser.

## I clicked Block in Chrome

Chrome asks before a page may talk to SimData ("Access other apps and services on this device") and before it may use MIDI devices. If you clicked **Block**:

1. Click the icon just left of the web address in Chrome.
2. Turn on **Apps on device** (older Chrome: **Local network access**), and **MIDI devices** for the bridge page.
3. Reload the page.

If you can't find them: open Chrome's Settings → Privacy and security → Site settings → View permissions and data stored across sites → ecal-dxd.github.io, set them to **Allow**, and reload.

## SimData won't open

- **Mac**, "SimData is damaged and can't be opened" or "Apple could not verify SimData": move SimData to the Applications folder, open Terminal and run `xattr -cr /Applications/SimData.app`. Or use **Open Anyway** in System Settings → Privacy & Security (see [Quickstart, step 1](quickstart.md#1-install-and-open-simdata)).
- **Windows**, "Windows protected your PC": click **More info**, then **Run anyway**.

## The phone can't open the page

The QR code opens nothing, or the page never loads.

1. Put the phone and the laptop on the **same Wi-Fi: the classroom router**. Phones sometimes jump to another Wi-Fi or to mobile data by themselves.
2. School Wi-Fi usually stops devices from reaching each other. Use the classroom router.
3. Check that the address starts with `http://`, not `https://`. Type it in full if needed.
4. Is `serve` still running? Its Terminal window must stay open.
5. `serve` may show more than one Phones address (the lines that start with "or"). Try each one.
6. Turn off any VPN on the laptop and on the phone.
7. **Mac** firewall: open System Settings → Network → Firewall. If it is on, click **Options** and make sure **node** is set to allow incoming connections.
8. **Windows**: the Wi-Fi must be a private network. Open Settings → Network & internet → Wi-Fi → the router's network, and set **Network profile type** to **Private network**. If the firewall asked about Node.js, it must be allowed on **Private networks**.

## The phone opens the page but has no data

The page loads on the phone but says "Can't reach SimData".

1. SimData must be open on the laptop that runs `serve`.
2. Read the Terminal window: `serve` says "SimData is not running: open the SimData app." when it can't find it.
3. Reload the page on the phone.

## The sound stops on the phone

- The screen locked: unlock it and tap the page. Keep the screen on while you work (iPhone: Settings → Display & Brightness → Auto-Lock → Never; Android: Settings → Display → Screen timeout).
- You switched apps or got a call: come back and tap the page.
- Low Power Mode or battery saver can slow the page down. Plug the phone in.

## The serve command fails

- **"command not found: npx"** (Mac) or **"'npx' is not recognized"** (Windows): Node.js is not installed, or your Terminal was open before you installed it. Install the LTS version from [nodejs.org](https://nodejs.org), close the Terminal and open a new one.
- **"npx.ps1 cannot be loaded because running scripts is disabled on this system"** (Windows PowerShell): use Command Prompt instead (Start, type `cmd`), or type `npx.cmd blueprint-sound serve`.
- **"Port 8080 is already in use, so serve uses 8082"**: that's fine. Another `serve` is probably still running, so this one took the next free port. Use the address it shows.
- **"Port 8090 is already in use. Stop the other server, or pick another port"**: you chose a port with `--port` and something else uses it. Stop the other `serve` with Ctrl + C, or pick another number.
- **It stops at "Ok to proceed? (y)"**: type `y` and press Enter.
- **It can't download**: the first run needs internet. Check that your laptop is on a Wi-Fi with internet, such as the classroom router.

## A sensor is detached

The player says "A sensor is detached: EEG and EDA are lost". Calm and focus are lost too, because SimData computes them from EEG. Someone pressed **Detach sensor**, in the player's Advanced view or in SimData. It lasts until someone fixes it: press **Reattach sensor** in the player (**Normalize** in the Advanced view), or **Normalize signals** in SimData.

## Everything is frozen

The meters don't move, the heartbeat stopped and the player says "SimData is paused". Press **Play** in the player (**Play SimData** in the Advanced view), or press play in SimData.

## The preset changed by itself

Everyone connected to your SimData can change it: your phone, another tab, the bridge page, or a classmate who opened your laptop's address. Close the tabs you don't use, and only share your `serve` address when you mean to.

## The bridge page says there is no MIDI

MIDI in a web page only works in **Chrome or Edge on a laptop**. Safari, iPhones and Android phones can't send MIDI from a page. If Chrome asked to use your MIDI devices and you clicked **Block**, see [I clicked Block in Chrome](#i-clicked-block-in-chrome).

## The keyboard is silent or missing

1. Not in the **Output** list: use the keyboard's "USB to host" port, try another cable (some only charge), turn the keyboard on, then reload the page.
2. On Windows, close other music apps: another app may be holding the keyboard.
3. In the list but silent: turn up the keyboard's volume, leave any demo or lesson mode, and check that **Profile** is **Keyboard (GM)**. If SimData is paused or a signal is lost, the bridge stops sending it.
4. Strange sounds: turn on the keyboard's GM mode if it has one. Some keyboards ignore some controls.
5. Notes that won't stop: press **Panic**.

## A Scene file won't load

The player says what is wrong, for example "Mapping 3 reads 'hart', which is not a signal." Open the `.scene.json` file in a text editor and fix the name (the right names are in the [Glossary](glossary.md#the-signals)), or make the Scene again in the player.
