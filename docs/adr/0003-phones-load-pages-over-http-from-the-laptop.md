# Phones load the toolkit over plain http from the student's laptop

Phones are in v1. They should be able to do everything a laptop does, mainly inside students' own projects. An iPhone, though, cannot receive live data from SimData when the page comes from a secure address such as our GitHub Pages site: Safari blocks the `ws://` connection to the laptop as mixed content. We decided (11 December 2026) that for live work, phones open a plain `http://` page served by the student's own laptop, using one command (`npx blueprint-sound serve`) that shows a QR code. The GitHub Pages address stays for laptops and for documentation.

## Considered options

- **https with a local certificate (`wss://`)**: every phone would have to install and trust a certificate profile. That is too painful for a class.
- **A cloud relay**: it needs internet, adds latency and sends body data off the room's network.
- **A downloadable app instead of a command**: students would avoid installing Node, but macOS asks each of them to allow an unsigned app, and it takes longer to build.
- **Recordings only on phones in v1**: the phone would get no live data.

## Consequences

- Students need Node.js on their laptop. The quickstart covers it.
- A plain http page is not a secure context, so the web package must work without AudioWorklet and without Screen Wake Lock. Phones need their own workarounds for the iPhone silent switch, screen lock and reconnects.
- Phones and laptops must share a network that lets devices see each other. The dedicated classroom router is planned from day one.
