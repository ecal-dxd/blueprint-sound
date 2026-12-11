// Scaffold placeholder: shows that the fake SimData stream reaches this page.
// The app's ticket replaces this file.
import { FakeSimDataSocket, type SimDataFrame } from 'blueprint-sound';

const out = document.getElementById('out')!;
const ws = new FakeSimDataSocket('demo:baseline');
ws.onmessage = (e) => {
  const m = JSON.parse(e.data!) as SimDataFrame;
  if (!m.biometrics) return;
  const { hrv, respiration } = m.biometrics;
  out.textContent = `${m.states.state_name}\nbpm ${hrv.bpm}  breath ${respiration.value} (${respiration.phase})`;
};
