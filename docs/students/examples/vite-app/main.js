// Run it:
//   npm install      once, to download Vite and the toolkit
//   npm run dev      then open the "Local" address in Chrome, or the
//                    "Network" address on your phone (same Wi-Fi)
// Save a file and the page reloads by itself. Ctrl + C stops it.
// npm run build puts a finished copy in dist/: serve it to phones with
// npx blueprint-sound serve dist

import { connect, startAudio, play } from 'blueprint-sound';

const $ = (id) => document.getElementById(id);

// SimData on this laptop, or through the laptop for a phone.
// No SimData? Write connect({ demo: true }) to use a fake body.
const bio = connect();

bio.onFrame((frame) => {
  $('state').textContent = frame.state;
  $('calm').textContent = `${Math.round(bio.n('calm') * 100)}%`;
});

$('start').onclick = async () => {
  $('start').disabled = true;
  try {
    const audio = await startAudio({ bio }); // first, right inside the click
    await play('mood-pad', bio, audio);
    $('start').hidden = true;
  } catch (error) {
    $('error').textContent = error.message;
    $('start').disabled = false;
  }
};
