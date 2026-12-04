# Suzuki Connect Edge+ — Module 1 (App Shell + Shared State + Live Cabin DMS)

**Team NavEdge** (Bhavya Jain & Arjun Kashyap)  
**Event:** Maruti Suzuki Innovation × IIT Bombay E-Summit i-Hack — Grand Finale

Suzuki Connect Edge+ is a proposed plug-and-play MSGA windshield retrofit for mass-market Maruti Suzuki cars (Swift, Baleno, WagonR, Ertiga, Fronx, Grand Vitara, Eeco). It adds proactive, **offline-first** edge-AI safety on top of the existing Suzuki Connect TCU via BLE/OBD tethering (zero extra SIMs, zero second data plan).

---

## Quick Start

```bash
npm install
npm run setup:models
npm run dev
```

Open `http://localhost:5173` in Chrome/Edge and click **START DEMO**.

### Manual Model Fallback (if `npm run setup:models` fails offline)
Download `face_landmarker.task` (float16) from MediaPipe's model storage:
`https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task`
and place it at:
`public/models/face_landmarker.task`

The WASM files are automatically copied from `node_modules/@mediapipe/tasks-vision/wasm` into `public/wasm/` during `npm install` (`postinstall`).

---

## Verification Commands

```bash
npm run typecheck
npm run lint
npm run test
npm run build
```

---

## Presenter Keyboard Shortcuts

| Key | Action |
|---|---|
| `T` | Run 3-tier Test Escalation Ladder (Chime → Voice → Urgent) |
| `V` | Toggle Voice Alerts ON / OFF |
| `M` | Toggle FaceMesh Eye/Mouth Landmarks Overlay |
| `O` | Toggle Rural No-Network / 4G Drop Simulation `[SIMULATED]` |
| `B` | Toggle Demo Backup Mode (Synthetic Driver) |
| `1`–`4` | Switch Tabs (Cabin DMS, Road Vision, V2V Mesh, Companion & Benchmarks) |
| `F` | Toggle Fullscreen |

---

## 3-Minute Grand Finale Demo Script

1. **0:00–0:30 — Start & Architecture Honesty:**
   - Click **START DEMO**. Point out the local WASM + model streaming progress bar and warm-up.
   - Highlight the header pills: `[LIVE AI]` Cabin DMS running in browser, `[SIMULATED]` BLE/OBD Tether (0 extra SIMs), and **PRIVACY: RAM-ONLY (0 FRAMES SAVED)**.
2. **0:30–1:15 — Live AI & False-Alarm Suppression:**
   - Blink normally and perform a quick `< 1 s` shoulder check: show that the **Suppressed False Alarms** counter increments while **zero alerts** fire.
   - Close eyes for `0.8 s → 1.4 s → 2.2 s` to demonstrate the live 3-tier escalating voice-first ladder (**Chime → Voice → Urgent** with full-frame coral border).
3. **1:15–2:00 — Built for India & Rural Offline Resilience:**
   - Toggle **Spectacles / Glare Compensation** and **Night / IR Sim Mode [SIMULATED]** (`Production: 940nm Cabin IR Sensor`).
   - Press `[O]` to drop 4G into **Rural No-Network Mode**: prove FPS and `< 50 ms` target latency remain unchanged while V2V Mesh flips to **Queued / Offline Safe**.
4. **2:00–2:30 — DPDP-Aligned Privacy Proof:**
   - Click **PRIVACY: RAM-ONLY** to show the live `Frames Written to Disk: 0` counter monitored by `PrivacyGuard` and the `Camera → RAM → Landmarks → Alert → Discard` pipeline.
5. **2:30–3:00 — Benchmarks & Module 2/3 Roadmap:**
   - Show the **Session Benchmark Recorder** (ground-truth marking → Accuracy, F1, False Alerts/hr) and briefly click Tabs `2`, `3`, `4` to show the typed integration contracts for Road Vision (TTC + IMU), V2V/V2I Mesh, and the Companion App.

---

## Troubleshooting

- **Webcam denied or unavailable:** The app automatically switches to **Demo Backup Mode** (`SYNTHETIC DRIVER — DEMO BACKUP`). You can also press `[B]` anytime or click **Retry live camera**.
- **No voice heard on Tier 2/3:** Ensure your OS volume is up and `Voice: ON` is enabled in the Sensitivity panel (`[V]`). Note that Tier 1 & Tier 3 Web Audio tones still play even when Voice is muted.
- **Offline reload test:** After loading the app once (so `/sw.js` caches the app shell, WASM, and `face_landmarker.task`), enable Chrome DevTools → Network → **Offline** and reload; the app will boot and run locally.
