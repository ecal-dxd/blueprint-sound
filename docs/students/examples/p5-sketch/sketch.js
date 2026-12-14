// A p5.js sketch that draws the body and plays it.
// p5.js reference: https://p5js.org/reference/

const { connect, tapToStart, play } = BlueprintSound;

// SimData on this laptop, or through the laptop that served the page.
// No SimData? Write connect({ demo: true }) to use a fake body.
const bio = connect();

// Sound: a "Tap to start sound" button covers the page until the first
// click or tap, because browsers only start sound after one.
tapToStart({ bio }).then((audio) => play('heart-breath', bio, audio));

// 1 on each heartbeat, then back to 0 in draw().
let beat = 0;
bio.on('heartbeat', () => {
  beat = 1;
});

// A ring that spreads out each time calm crosses 0.6, up or down: a visual
// on a crossing, with no sound of its own. 0 = no ring.
let ring = 0;
bio.onCross('calm', { level: 0.6, direction: 'both' }, () => {
  ring = 1;
});

function setup() {
  createCanvas(windowWidth, windowHeight);
  noStroke();
  textAlign(CENTER);
  textSize(14);
}

function draw() {
  background(255);

  // Signals from 0 to 1, smoothed. Try 'alpha', 'eda.phasic' or 'focus'
  // (focus measures activation, not good concentration: it is highest under Stress).
  const breath = bio.n('breath'); // 0 breathed out, 1 breathed in
  const calm = bio.n('calm');

  // A grey circle that breathes.
  const size = min(width, height) * (0.35 + 0.4 * breath);
  fill(242, 243, 246);
  circle(width / 2, height / 2, size);

  // A yellow circle inside on each heartbeat: bigger when calm.
  fill(255, 227, 110, beat * 255);
  circle(width / 2, height / 2, size * (0.2 + 0.5 * calm));
  beat = max(0, beat - deltaTime / 400); // fades out in 0.4 seconds

  // The crossing ring: grows and fades over 1.5 seconds.
  if (ring > 0) {
    noFill();
    stroke(24, 29, 37, ring * 255);
    strokeWeight(2);
    circle(width / 2, height / 2, size + (1 - ring) * min(width, height) * 0.6);
    noStroke();
    ring = max(0, ring - deltaTime / 1500);
  }

  // The state and two values, at the bottom.
  const state = bio.frame ? bio.frame.state : 'Waiting for SimData…';
  fill(96, 110, 128);
  text(`${state}   calm ${nf(calm, 1, 2)}   breath ${nf(breath, 1, 2)}`, width / 2, height - 32);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
}
