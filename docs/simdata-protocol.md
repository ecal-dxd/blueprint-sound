# 01 · Data contract: SimData (ecal-mid/datastreamer) → sound

Research note for the ECAL student sound library. It documents **what the datastreamer actually sends**, how to connect, and what a sound toolkit has to add on top. It does not design the toolkit (that is the atlas).

- Source: https://github.com/ecal-mid/datastreamer, `main` at commit `89f2fe8` (7 Dec 2026), app version **SimData v1.3.0**.
- Source of truth: `server/bioServer.cjs` (engine + WebSocket + OSC). The desktop app (Electron) and `npm start` both run this same server; the web UI only displays what the server sends.
- Verified on a live run of `server/standalone.js` on 11 Dec 2026: a WebSocket client and an OSC listener on UDP 9000 captured 10 s of traffic, plus pause, preset, artifact, playlist and playback commands. Numbers marked *measured* come from that run.

---

## 1. Key facts in one screen

1. **One tick, two outputs.** The server computes one frame every 33.3 ms (*measured* 30.1 Hz, jitter 32–35 ms) and sends it as **JSON over WebSocket** and as **12 OSC messages over UDP**.
2. **WebSocket is the complete stream.** Port **8081**, on all network interfaces, so phones, ESP32 boards and other laptops on the same network can connect to `ws://<laptop-ip>:8081`.
3. **OSC is a subset, localhost only.** It goes to `127.0.0.1:9000` (hard-coded), so only apps on the same computer receive it. It has no `gamma`, `delta`, `rmssd`, `eda.tonic`, `focus_index` or breathing `phase`.
4. **No waveforms, no events.** There is no raw PPG, ECG or EEG signal and no "beat" or "breath" message. The PPG/ECG and EEG traces in the UI are drawn by the UI from BPM and band values. Every value is a 30 Hz summary, and every event (heartbeat, breath turn, EDA burst, state change) must be derived by the client.
5. **WebSocket is two-way and has no password.** Any connected client can change the preset, pause, change the speed or trigger artifacts for everyone. In a classroom, decide who controls the simulator.
6. **`:8080` is not real.** The docs and UI mention a ":8080 fallback", but the server listens on one port only (8081 by default). *Measured:* `ws://127.0.0.1:8080` → `ECONNREFUSED`.

---

## 2. How to connect

| What | Address | Notes |
|---|---|---|
| WebSocket (JSON) | `ws://127.0.0.1:8081`, or `ws://<laptop-ip>:8081` from another device | Same port also serves the web UI (`http://127.0.0.1:8081`). Port set by env `PORT` or `WS_PORT`. Listens on all interfaces (IPv4 + IPv6). On macOS the firewall may ask to allow incoming connections. |
| OSC (UDP) | sent **to** `127.0.0.1:9000` | Receiver must listen on UDP 9000 on the same machine. Destination host is hard-coded to `127.0.0.1`; port can be changed with env `OSC_PORT` (Electron app only). Only one app can bind UDP 9000 at a time. |
| HTTP status | `GET http://127.0.0.1:8081/status` | `{status, wsPort, oscHost, oscPort, oscPacketCount, clientsCount, fps, isPaused, speed}`. CORS `*`. |
| HTTP data | `GET /api/recordings`, `GET /api/recordings/<file>`, `GET /api/recordings/template.csv`, `GET /api/playlists`, `GET /api/samples/<file>`, `POST /api/recordings`, `POST /api/playlists` | Useful to fetch recordings for offline sound rendering. |

Running it: the **desktop app** (DMG/ZIP from GitHub Releases, already in the project's `SimData/` folder; on macOS run `xattr -cr /Applications/SimData.app` once), or from source `npm install && npm start`.

Minimal clients:

```js
// Browser / Node (ws) — complete stream
const ws = new WebSocket('ws://127.0.0.1:8081');
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.biometrics) { /* telemetry frame, 30 Hz */ }
  else if (m.type === 'CONTROL_STATE') { /* pause / speed changed */ }
};
```

```
Max:  [udpreceive 9000] → [route /bio/eeg/alpha /bio/hrv/bpm /bio/respiration ...]
Pd:   [netreceive -u -b 9000] → [oscparse] → [list trim] → [route bio] → [route eeg hrv respiration eda state stage artifact]
SuperCollider:  OSCdef(\alpha, { |msg| msg[1].postln }, '/bio/eeg/alpha', recvPort: 9000);
```

Max's `[route]` matches the whole address, so route on full addresses (or use CNMAT `[OSC-route]`). The bundled Max patch routes on `/bio` first; that was not tested here.

---

## 3. WebSocket protocol (port 8081)

### 3.1 Server → client

Three message kinds. Tell them apart by `type`, or by the presence of `biometrics`.

**a) `SIMDATA_INIT`**: once, right after connecting.

```json
{"type":"SIMDATA_INIT","status":"connected","ports":{"ws":8081,"osc":9000},
 "isPaused":false,"speed":1,"mode":"generative","datasetName":"meditation_deep_flow.json"}
```

**b) `CONTROL_STATE`**: an event, sent to all clients when someone pauses or changes speed.

```json
{"type":"CONTROL_STATE","isPaused":false,"speed":2}
```

**c) Telemetry frame**: 30 times per second, no `type` field. *Measured* example (Cognitive Stress preset with a jaw-clench artifact):

```json
{
  "timestamp": 1796975546479,
  "mode": "preset",
  "biometrics": {
    "eeg": { "alpha": 0.15, "beta": 0.949, "theta": 0.2, "smr": 0.25, "gamma": 0.998, "delta": 0.149 },
    "hrv": { "bpm": 96.8, "rmssd": 36.6, "coherence": 0.211 },
    "respiration": { "phase": "inhale", "value": 0.251 },
    "eda": { "tonic": 11.38, "phasic": 1.096 }
  },
  "states": {
    "state_name": "Cognitive Stress / Overload",
    "stage_name": "Preset: Cognitive Stress / Overload",
    "calm_index": 0,
    "focus_index": 0.54,
    "artifact_flag": true
  }
}
```

In playlist mode, a `playlist_state` object is added (*measured*):

```json
"playlist_state": {
  "isActive": true, "playlistId": "stress_recovery_protocol", "playlistName": "Stress & Recovery Protocol",
  "currentStepIndex": 0, "totalSteps": 3, "currentStepName": "Baseline Rest",
  "recordingFile": "meditation_deep_flow.json",
  "stepElapsedSeconds": 1.4, "stepDurationSeconds": 30,
  "playlistElapsedSeconds": 1.4, "totalPlaylistSeconds": 135,
  "isTransitioning": false, "transitionProgress": 0
}
```

Frame size is about 0.4 KB (about 12 KB/s per client), about 0.75 KB with `playlist_state`.

- `timestamp`: server wall-clock time in ms (`Date.now()`) at send time, also in playback (file timestamps are replaced). Use it for jitter and latency, not as a musical clock.
- `mode`: `"generative" | "preset" | "playback" | "playlist"`.
- Rounding: EEG 3 decimals, bpm and rmssd 1, coherence 3, respiration value 3, tonic 2, phasic 3, calm and focus 2 (steps of 0.01, which zipper if mapped straight to pitch). During blink and clench artifacts, EEG values are **not rounded** (for example `0.9492489054879063`).
- `respiration.rawSin` (−1..1) exists inside the engine but is removed before the WebSocket send. It only reaches OSC.

### 3.2 Client → server (control)

Send JSON strings. Unknown or malformed messages are ignored silently.

| `type` | Payload | Effect |
|---|---|---|
| `SET_PRESET` | `{"preset": "baseline" \| "meditation" \| "stress" \| "drowsiness"}` | Switches to preset mode and glides toward the preset over 3 s. |
| `SET_OVERRIDES` | `{"overrides": {"enabled": {"bpm": true, ...}, "values": {"bpm": 90, ...}}}` | Locks parameters: `bpm` (UI 45–130), `respRate` (Hz, 0.05–0.40), `coherence`, `alpha`, `beta`, `theta`, `smr`, `gamma`, `delta` (0–1), `tonicEda` (µS, 1–20). Release with `enabled: {key: false}`. |
| `TRIGGER_ARTIFACT` | `{"artifact": "blink" \| "clench" \| "detach" \| "none"}` | Blink 200 ms, clench 1.5 s, detach **until `none`** (see §7). |
| `SET_PAUSED` / `TOGGLE_PLAY` | `{"paused": true}` / — | Broadcasts `CONTROL_STATE`. |
| `SET_SPEED` | `{"speed": 0.1–10}` | Broadcasts `CONTROL_STATE`. Physiology runs faster; the frame rate stays 30 Hz. |
| `SET_MODE` | `{"mode": "generative" \| "preset" \| "playback" \| "playlist"}` | |
| `SET_DATASET` | `{"name": "file.json" \| "file.csv", "content"?: string}` | Loads a recording (from the recordings folder or inline). |
| `SET_PLAYLIST` | `{"playlist": {id, name, loop, transitionType: "smooth" \| "cut", transitionDuration, steps: [{id, name, recordingFile, durationSeconds}]}}` | Starts a scenario. |
| `PLAYLIST_NEXT` / `PLAYLIST_PREV` / `PLAYLIST_SEEK` | — / — / `{"stepIndex": n}` | |
| `PLAYBACK_FRAME` | `{"frame": <telemetry frame>}` | Re-broadcasts one frame to the other clients and to OSC. Used by the UI scrubber. It is **not** a clean live-input path: the next tick overwrites it, unless the stream is paused. |

---

## 4. OSC protocol (UDP → 127.0.0.1:9000)

OSC 1.0, big-endian, 4-byte padded. **12 separate datagrams per tick, not bundled** (an unused bundle encoder exists in `server/oscEncoder.cjs`). That is 360 packets/s. All 12 addresses are sent on every tick, even when nothing changed (strings included). *Measured:* each address arrived 301 times in 10 s.

| Address | Type tag | Value | Source in the JSON frame |
|---|---|---|---|
| `/bio/eeg/alpha` | `,f` | 0–1 | `biometrics.eeg.alpha` |
| `/bio/eeg/beta` | `,f` | 0–1 | `biometrics.eeg.beta` |
| `/bio/eeg/theta` | `,f` | 0–1 | `biometrics.eeg.theta` |
| `/bio/eeg/smr` | `,f` | 0–1 | `biometrics.eeg.smr` |
| `/bio/hrv/bpm` | `,f` | BPM | `biometrics.hrv.bpm` |
| `/bio/hrv/coherence` | `,f` | 0–1 | `biometrics.hrv.coherence` |
| `/bio/respiration` | `,f` | **−1..1** (sine) | `rawSin`, or `value*2−1` in playback |
| `/bio/eda/phasic` | `,f` | µS | `biometrics.eda.phasic` |
| `/bio/state/calm` | `,f` | 0–1 | `states.calm_index` |
| `/bio/state/name` | `,s` | string | `states.state_name` |
| `/bio/stage/name` | `,s` | string | `states.stage_name` |
| `/bio/artifact` | `,i` | 0 or 1 | `states.artifact_flag` |

**Not on OSC:** `eeg.gamma`, `eeg.delta`, `hrv.rmssd`, `eda.tonic`, `states.focus_index`, `respiration.phase`, `mode`, `timestamp`, `playlist_state`, pause/speed state. Inside OSC, breathing phase can be recovered from the sign of the slope of `/bio/respiration`.

---

## 5. Signal reference

"Engine range" is what the generator can output (clamps). "Typical" is what the presets and the bundled recordings produce. Drift amplitudes come from the Perlin noise generator, which spans about ±0.94. Time scales are the noise lattice period: how long one "wiggle" takes.

| Signal | WS path | OSC | Unit | Engine range | Typical (presets / recordings) | Speed of change | Kind | Moved by |
|---|---|---|---|---|---|---|---|---|
| Breath curve | `biometrics.respiration.value` | `/bio/respiration` (−1..1) | 0 = lungs empty, 1 = full | 0–1 | full 0–1 swing every breath | one cycle every 3.3–12.5 s (preset rate ±0.075 Hz drift) | continuous, periodic | respRate per preset, override, recordings |
| Breath phase | `biometrics.respiration.phase` | — | `"inhale"` / `"exhale"` | 2 states | flips twice per breath | every 1.7–6 s | **event source** | same |
| Heart rate | `biometrics.hrv.bpm` | `/bio/hrv/bpm` | BPM | 40–160 (override 45–130) | presets 54–98, ± RSA swing; recordings 50–125 | RSA swing ±(2 + 5·coherence) BPM at breath rate, plus ±1.4 BPM drift over ~5 s; 3 s glide on preset change | continuous (no beat event) | every preset, override, recordings |
| HRV (RMSSD) | `biometrics.hrv.rmssd` | — | ms | 15–120 | generative: exactly `25 + 55·coherence` (25–80); recordings 5–85 | follows coherence | continuous, slow | coherence |
| Coherence | `biometrics.hrv.coherence` | `/bio/hrv/coherence` | index | 0–1 | presets 0.20–0.85; recordings 0.02–0.95 | ±0.047 drift over ~20 s | continuous, slow | presets, override, recordings |
| EEG delta (0.5–4 Hz) | `biometrics.eeg.delta` | — | rel. power | 0.01–1 (0 on detach) | 0.15–0.65 | ±0.056 drift over ~4 s; spikes +0.85 on blink | continuous | drowsiness ↑, blink |
| EEG theta (4–8 Hz) | `biometrics.eeg.theta` | `/bio/eeg/theta` | rel. power | 0.01–1 | 0.20–0.90 | ±0.075 over ~4 s; blink +0.68 | continuous | drowsiness ↑, meditation ↑ |
| EEG alpha (8–12 Hz) | `biometrics.eeg.alpha` | `/bio/eeg/alpha` | rel. power | 0.01–1 | 0.09–0.90 | ±0.085 over ~4 s; blink +0.43 | continuous | meditation ↑, stress ↓ |
| EEG SMR (12–15 Hz) | `biometrics.eeg.smr` | `/bio/eeg/smr` | rel. power | 0.01–1 | 0.14–0.72 | ±0.066 over ~4 s | continuous | meditation ↑ |
| EEG beta (15–30 Hz) | `biometrics.eeg.beta` | `/bio/eeg/beta` | rel. power | 0.01–1 | 0.08–0.98 | ±0.075 over ~4 s; clench → 0.9–1.0 random every frame | continuous | stress ↑, clench |
| EEG gamma (30–50 Hz) | `biometrics.eeg.gamma` | — | rel. power | 0.01–1 | 0.04–0.99 | ±0.047 over ~4 s; clench → 0.95–1.0 | continuous | stress ↑, clench |
| EDA tonic | `biometrics.eda.tonic` | — | µS | 1–20 (0 on detach) | presets 2.1–11.5; recordings 1.5–13.5 | ±0.38 µS drift over ~33 s; 3 s glide on preset change | continuous, very slow | stress ↑, drowsiness ↓ |
| EDA phasic (SCR) | `biometrics.eda.phasic` | `/bio/eda/phasic` | µS | 0 to about 2.3 | 0 at rest; bursts 0.8–2.3 (clench 1.8) | burst: 1.2 s rise, then decay with τ = 2 s (half-life 1.4 s), back to 0 after ~13–15 s | **event-like** (burst on a flat line) | stress, clench; rare in other presets |
| Calm index | `states.calm_index` | `/bio/state/calm` | index | 0–1 | presets ≈ 0.17 (stress) to 0.85 (meditation) | follows EEG | continuous, derived | alpha, coherence, beta, phasic |
| Focus index | `states.focus_index` | — | index | 0–1 | presets ≈ 0.20 (drowsiness) to 0.54 (stress) | follows EEG | continuous, derived | smr, beta, coherence, theta |
| State label | `states.state_name` | `/bio/state/name` | string | open text | see §6 | changes at preset, rule threshold, file label | **event (on change)** | everything |
| Stage label | `states.stage_name` | `/bio/stage/name` | string | open text | see §6 | at mode or playlist step change | **event (on change)** | mode, playlist |
| Artifact | `states.artifact_flag` | `/bio/artifact` (int) | bool | — | false; true during blink, clench, detach | edges | **event (edges)** | artifacts, recordings |
| Playlist progress | `playlist_state.*` | — | s, index, 0–1 | — | — | step changes, 3 s crossfade | event + ramp | playlists |

### 5.1 How each signal is generated (generative and preset modes)

- **Respiration:** `phase += (respRate + drift) · dt · 2π`, `value = (sin(phase) + 1) / 2`. `phase` is `"inhale"` while the sine rises, so the flip happens exactly at full and empty lungs. Drift is up to ±0.075 Hz, so the slow presets (drowsiness at 0.08 Hz) can almost hold their breath for a moment.
- **Heart rate (RSA coupling):** `bpm = baseBpm + sin(resp) · (4 + 10·coherence)/2 + noise`. BPM rises on inhale and falls on exhale, more strongly when coherence is high. The breathing is therefore already audible inside the BPM.
- **Coherence:** preset or override value ± small drift. It is an *input* of the simulation, not computed from the heart rate.
- **EEG bands:** six independent values, each = preset target + Perlin drift. They are relative powers, not a spectrum that sums to 1.
- **EDA tonic:** preset target + very slow drift. **Phasic:** every second, chance = `phasicFreq` (baseline 0.05, meditation 0.01, stress 0.40, drowsiness 0.005) to start a burst, **but only once the previous burst has fully decayed**. Even in Stress, natural bursts are therefore at least ~15 s apart. Clench forces a burst at any time.
- **Calm** = `0.45·alpha + 0.30·coherence + 0.25·(1 − beta) − 0.1·phasic`, clamp 0–1 (clench −0.4).
- **Focus** = `0.35·smr + 0.35·beta + 0.15·coherence + 0.15·(1 − theta)`, clamp 0–1. Focus is **highest in Stress** (≈0.54) and low in Drowsiness (≈0.20). It reads as "activation" more than "good focus".
- The `calmIndex`/`focusIndex` fields in the preset definitions are **ignored**: calm and focus are always recomputed with the formulas above.

In **playback/playlist** modes, all values come from the recording file (30 Hz frames, 900 frames = 30 s each). Missing CSV columns get fixed defaults, and playlist steps crossfade with a 3 s smoothstep (strings switch at the halfway point).

### 5.2 Sound ideas per signal (brief, for the atlas)

| Signal | Natural sound role |
|---|---|
| Breath value | Swell: amplitude, filter cutoff, reverb send, pitch glide (the existing unused `BioSonification.ts` glides 180→270 Hz), granular density. The most "audible" and the easiest beginner mapping. |
| Breath phase flip | Event: chime at the top/bottom of the breath, chord change per breath, pacer tone, sample trigger. |
| BPM | Clock: tempo of a sequencer, heartbeat "lub-dub" (derived beat), LFO rate. RSA makes the tempo breathe naturally. |
| RMSSD | Humanise: timing jitter, swing, randomness amount. Redundant with coherence in generative mode. |
| Coherence | Consonance: detune vs pure intervals, harmonic vs inharmonic partials, reverb clarity. The classic biofeedback "reward". |
| EEG 6 bands | A 6-fader mixer: one voice or stem per band, or additive partial weights (delta = sub, theta = low drone, alpha = mid pad, SMR/beta = upper mids, gamma = air/noise). Alpha → reward tone (classic neurofeedback). Beta/gamma → brightness, roughness. |
| EDA tonic | Macro "arousal" or tension: master filter, noise floor, slow pitch drift, density. Changes over tens of seconds, so it suits form and arrangement. |
| EDA phasic | Transient: percussive hit, riser or glitch on burst onset; burst envelope → swell. A rare and dramatic event. |
| Calm / Focus | Scene macros: crossfade between a tense and a calm scene, mode (major/minor), tempo, note density. |
| State / stage label | Form: switch scene, key, sample bank or section on change; `transitionProgress` → crossfade. |
| Artifact | "Sensor problem", not emotion: duck, freeze the last good values, or play a neutral glitch. Never sonify it as stress. |

---

## 6. Presets and labels

Preset targets (server `PRESETS`). A preset change glides over 3 s.

| | Baseline / Neutral | Deep Meditation / Flow | Cognitive Stress / Overload | Drowsiness / Hypnagogia |
|---|---|---|---|---|
| `SET_PRESET` key | `baseline` | `meditation` | `stress` | `drowsiness` |
| BPM | 70 (≈ 65–75 with RSA) | 60 (≈ 54–66) | 98 (≈ 95–101) | 54 (≈ 50–58) |
| Breathing | 0.16 Hz = 9.6/min (6.3 s) | 0.10 Hz = 6/min (10 s) | 0.30 Hz = 18/min (3.3 s) | 0.08 Hz = 4.8/min (12.5 s) |
| Coherence | 0.50 | 0.85 | 0.20 | 0.45 |
| RMSSD (derived) | ≈ 52 ms | ≈ 72 ms | ≈ 36 ms | ≈ 50 ms |
| δ / θ / α / SMR / β / γ | .25 / .30 / .50 / .40 / .35 / .15 | .40 / .60 / .85 / .70 / .15 / .08 | .15 / .20 / .15 / .25 / .85 / .65 | .65 / .80 / .30 / .20 / .10 / .05 |
| EDA tonic | 5.0 µS | 3.2 µS | 11.5 µS | 2.1 µS |
| Phasic chance | 0.05 /s | 0.01 /s | 0.40 /s | 0.005 /s |
| Calm (computed) | ≈ 0.54 | ≈ 0.85 | ≈ 0.17 | ≈ 0.50 |
| Focus (computed) | ≈ 0.44 | ≈ 0.49 | ≈ 0.54 | ≈ 0.20 |

**`state_name` is open text, not an enum.** Possible values:
- Generative mode, first matching rule: `Cognitive Stress / Overload` (β>0.60 and coh<0.40), `Deep Meditation / Flow` (α>0.65 and coh>0.65), `Drowsiness / Hypnagogia` (θ>0.60 and β<0.25), `Cardiorespiratory Coherence` (coh>0.75), `Active Focus / Processing` (β>0.50), else `Baseline / Neutral`.
- Preset mode: the preset name.
- Playback/playlist: the label in the file if present (bundled files use `Acute Stress Trigger`, `Baseline Rest`, `Stress Recovery`, `Sensor Detached / Noise`, `Stabilizing Signal`), else the playlist step name, else a guess from the file name (also `Muse EEG Session`, `WESAD Biometric Session`).

**`stage_name` formats:** `Generative Live`, `Preset: <name>`, `Playback: <file>`, `Stage <i>/<n>: <step name>`.

Bundled material: 6 recordings of 30 s (`meditation_deep_flow`, `cognitive_stress_overload`, `acute_stress_trigger`, `sensor_artifact_dropout` as JSON; `respiratory_coherence_training`, `drowsiness_hypnagogia` as CSV) and 4 playlists (`stress_recovery_protocol`, `focus_to_fatigue`, `adaptive_rapid_test`, `ux_stress_and_artifact_test`). Muse and WESAD CSVs can be imported. The 17-column CSV (`timestamp,bpm,rmssd,respiration_phase,respiration_value,coherence,alpha,beta,theta,smr,gamma,delta,tonic_eda,phasic_eda,calm_index,focus_index,artifact`) is a convenient format for offline sound rendering.

---

## 7. Behaviours that matter for sound

- **Pause does not stop the stream.** While paused, the server keeps sending the *same* frame at 30 Hz with a fresh timestamp (*measured*: 30 identical frames/s). WebSocket clients get a `CONTROL_STATE` event; OSC clients get no signal at all. A synth sees frozen values (drones hold, a derived heartbeat keeps ticking at the last BPM).
- **Speed (×2, ×4)** speeds up breathing, drift and playback, but frames still arrive at 30 Hz. At ×4 the stress preset breathes at 1.2 Hz, so each breath has only ~25 frames.
- **Sensor detach lasts until it is cleared.** EEG bands and EDA drop to exactly 0 and `artifact_flag` stays true until someone sends `TRIGGER_ARTIFACT none` ("Normalize signals" in the UI). *Measured:* still active after 6 s. BPM, breathing and coherence keep flowing. Mappings must survive zeros: tonic 0 is below its normal clamp of 1 µS, and log scales break on 0.
- **Blink** (200 ms) adds a bump to delta/theta/alpha. **Clench** (1.5 s) pins beta/gamma near 1 with frame-to-frame noise, removes 0.4 from calm and fires an EDA burst. In sound these look like real events; only `artifact_flag` tells them apart from physiology.
- **Quantisation and rate.** 30 Hz control data with 2–3 decimals will zipper and step if sent straight to audio parameters. Smooth and upsample (Web Audio `setTargetAtTime`, Max `line~`/`slide~`, SC `Lag`/`VarLag`), and schedule events with a small lookahead. Network jitter is ±2 ms locally.
- **One controller.** Every connected client can send control messages, and changes apply to everyone (including OSC listeners).

---

## 8. Gaps the toolkit has to fill

1. **Beat clock.** No heartbeat event and no PPG/ECG waveform is streamed. Derive beats with a phase accumulator: `phase += bpm/60 · dt`, fire on wrap. RSA then makes the beat speed up on inhale for free. `BioSonification.ts` expects an ECG sample, but no ECG is streamed.
2. **Breath events.** WebSocket: fire on `respiration.phase` change (top = inhale→exhale, bottom = exhale→inhale). OSC: detect a slope sign change on `/bio/respiration`. Both are also useful as breath-rate estimators (time between turns).
3. **EDA burst detection.** Onset when `phasic` starts rising above a small threshold (e.g. 0.05 µS); peak when the slope turns negative; amplitude = peak value.
4. **Change detection** for `state_name`, `stage_name`, `artifact_flag` and `playlist_state.currentStepIndex`. OSC resends the strings 30 times per second, so Max/Pd users need `[change]` or `[zl change]`-style filtering.
5. **Normalisation.** Map everything to 0–1 with agreed ranges, for example BPM 45–130, RMSSD 15–120 ms, tonic 1–15 µS, phasic 0–2.5 µS, breath 0–1, the rest already 0–1. Add smoothing and optional "relative to own baseline" scaling (EEG values are not comparable across bands).
6. **LAN OSC relay.** OSC only goes to 127.0.0.1. Phones, ESP32 boards, Raspberry Pis and other laptops need either the WebSocket directly or a small WS→OSC relay that (a) sends to other hosts or broadcast, (b) fans out to several ports so Max, TouchDesigner and Pd can listen at once, and (c) adds the missing addresses (`/bio/eeg/gamma`, `/bio/eeg/delta`, `/bio/hrv/rmssd`, `/bio/eda/tonic`, `/bio/state/focus`, `/bio/respiration/phase`) plus derived events (`/bio/beat`, `/bio/breath/turn`, `/bio/eda/burst`, `/bio/state/changed`), ideally bundled per tick.
7. **Pause and stale-data handling.** Expose "paused" and "no data for N ms" so sound can fade or hold deliberately.
8. **Artifact policy.** A shared helper to hold the last good values or duck during `artifact_flag`, so student work does not treat artifacts as emotion.
9. **Classroom control.** Decide on one machine as the controller, or one SimData per student. A relay could also drop control messages from student clients.

---

## 9. Documentation mismatches in the repo (avoid copying them into student material)

- `examples/web-client/README.md` documents a **different schema** (`signals.ppg`, `signals.ecg`, `metrics.heart_rate_bpm`, `metrics.stress_score`, `states.artifact_type`…) that the server does **not** send. Its own `index.html` uses the real `biometrics/states` schema. The "Vibe coding" prompts in that README will generate broken code.
- The `:8080` fallback port is mentioned in the README, the UI, the server comment and the examples, but nothing listens on it.
- `types.ts` describes `respiration.value` as "−1.0 to 1.0 (or normalized)". On WebSocket it is always **0–1**; only OSC carries −1..1.
- The README's Figma table gives `bio_bpm` as 45–130 BPM. That is the override slider range; the engine clamp is 40–160.
- `examples/max-msp/README.md` refers to `simbio_receiver.maxpat`; the file is `simdata_receiver.maxpat`. It also shows BPM as 45–120.
- `src/engine/BioSonification.ts` (Web Audio heartbeat thump + breathing drone) exists but is not used anywhere in the UI.

---

*Files read:* `README.md`, `RELEASE_NOTES.md`, `server/bioServer.cjs`, `server/oscEncoder.cjs`, `server/standalone.js`, `electron/main.cjs`, `src/engine/{types,BioEngine,BioSonification,metricInfo,converters}.ts`, `src/App.tsx`, `src/components/{Oscilloscope,PuppeteerTab}.tsx`, `examples/{web-client,max-msp,touchdesigner}/*`, `assets/recordings/*` (value ranges computed over all frames), `assets/playlists/*`.
