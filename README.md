# Suzuki Connect Edge+ — Team NavEdge (IIT Bombay i-Hack Finale)

An **offline-first, privacy-preserving Edge-AI driving safety & V2V/V2I mesh cockpit** built for Maruti Suzuki vehicles. All vision and audio inference runs **100% locally in volatile RAM** (`PrivacyGuard: 0 frames / 0s audio saved to disk`).

---

## Core Modules & Tabs

1. **Tab 1 — Cabin DMS (`[LIVE AI]`):**
   - MediaPipe `FaceLandmarker` + `HandLandmarker` + `YAMNet` (optional cough detector) running in-browser with GPU→CPU fallback.
   - Detects drowsiness (EAR + blink blendshape fusion), yawns (including hand-over-mouth occlusion), phone-on-ear, phone-in-hand, downward look (including face-lost continuation), and side/rear distraction with shoulder-check & glasses-adjustment false-alarm suppression.
   - Supports `Drive`, `Reverse` (suppresses side/rear checks), and `Park` (standby) gears.
2. **Tab 2 — Road Vision (`[LIVE AI / SIM]`):**
   - Local MediaPipe `EfficientDet-Lite0` INT8 (`[LIVE AI]`) on uploaded MP4/WebM dashcam video or external USB camera, plus a 60 FPS 2.5D Indian Arterial Road Simulator (`[SIMULATED SCENE]`).
   - Computes Time-To-Collision (`TTC`), ego-corridor overlap, and IMU Ego-Motion & Cut-In filtering.
   - Interactive hold-to-brake (`[B]`) and hold-to-accelerate (`[W]`) physics across all scenarios.
3. **Tab 3 — V2V / V2I Collective Hazard Mesh (`[SIMULATED / PROPOSED]`):**
   - 500 m 2-lane highway corridor with 2D top-down Maruti fleet vehicles, animated V2V signal arcs, 3-step visual story strip, and B2G adaptive city traffic signal (`30s NORMAL` → `50s ADAPTIVE GREEN`).
   - Multi-car corroboration anti-spoofing (1-car ping stays `UNVERIFIED`, 2nd independent car within `150 m` / `60 s` promotes to `VERIFIED`) + offline MQTT queue & reconnect flush.
4. **Tab 4 — Companion & Benchmarks (`[EVIDENCE]`):**
   - Driver companion phone mockup with Reward-Only Safety Score (`+0` penalty for defensive braking), Maruti Suzuki Insurance Bonus Tiers (`Standard`, `Silver 5%`, `Gold 12%`), and live 500 m hazard banner.
   - Judge Evidence Dashboard showing real measured Cabin DMS latency (`--` until measured), separate Road Detector latency, Accuracy/F1, False Alerts/Hour, Filtered False Alarms, and JSON export.

---

## Routes: Driver View (`/`) vs Admin Testing Lab (`/admin`)

- **`/` (Main Driver View):** Clean OEM automotive cockpit with compact scenario selectors, `Park / Reverse / Drive` gear bar, speed slider (`←` / `→`), and `Admin Lab` link.
- **`/admin` (Testing Lab & Calibration Studio):** Full diagnostics, live sparklines, Personal Pose Training Studio, Benchmark Recorder, Backup Simulator, Pre-Flight System Check, Bundled Models & Licences card, V2V spoof injector, and raw MQTT log. Settings sync live between `/admin` and `/`.

---

## Setup & Running for the Finale

```bash
npm install
npm run setup:models   # Downloads local models to public/models/ (100% offline-capable)
npm run typecheck
npm run lint
npm run test
```

### Production / Finale Mode (Recommended for Demo & Offline SW)
For the finale, always run the production build and preview server so the Service Worker (`public/sw.js`) caches models, WASM, and hashed assets:
```bash
npm run build && npm run preview
```
Open `http://localhost:4173/` (Driver View) and `http://localhost:4173/admin` (Admin Lab).

### Development Mode
```bash
npm run dev
```
*(In dev mode, the Service Worker is intentionally disabled and any stale registrations are unregistered on load so HMR never serves stale files.)*

---

## Pre-Flight Check & Offline Test

- **Pre-Flight System Check:** Available on the Start Gate and in `/admin`. Verifies Camera permission, `face_landmarker.task`, `hand_landmarker.task`, WebAudio unlock, OS Speech voices, Service Worker status, Display FPS `>= 15` over 3 s, and optional Microphone.
- **Offline Reload Test:**
  1. Run `npm run build && npm run preview` and load `http://localhost:4173/` once.
  2. Verify `/admin` header shows **Offline ready**.
  3. In Chrome DevTools → **Network** → **Offline**, reload the page — the cockpit, models, and simulator boot and run locally.

---

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `1` – `4` | Switch between Cabin DMS, Road Vision, V2V Mesh, Companion tabs |
| `B` | Hold-to-Brake on **Tab 2 (Road Vision)**; Toggle Backup Mode on **Tab 1 (Cabin DMS)** |
| `W` | Hold-to-Accelerate on **Tab 2 (Road Vision)** |
| `P` / `R` / `D` | Park / Reverse / Drive gear (or Diagnostics on `/admin`) |
| `←` / `→` | Decrease / Increase vehicle speed (`5 km/h` steps) |
| `T` | Run 3-tier Audio/Voice Alert Test Ladder |
| `V` | Toggle Voice Alerts On/Off |
| `M` | Toggle Face/Hand Landmarks overlay |
| `O` | Toggle Offline Simulation (tests V2V queue & reconnect flush) |
| `F` | Toggle Fullscreen |

---

## 3-Minute Grand Finale Demo Script

1. **0:00–0:45 — Cabin DMS (`/`):** Click **START DEMO** (after Pre-Flight passes), show clean Driver Cockpit, test Eye Closure / Yawn / Phone-on-Ear, and point out `PrivacyGuard: 0 frames saved`.
2. **0:45–1:45 — Road Vision (`Tab 2`):** Trigger **Two-Wheeler Sudden Cut-In**, hold `[B]` early to stop safely (`+0` penalty), then show **Safe Parallel Pass** (`IMU Filter ON` suppresses adjacent traffic).
3. **1:45–2:30 — V2V / V2I Mesh (`Tab 3`):** Show the 3-step story strip, **Spoofed Ping Test** (Step 2 flashes red `BLOCKED: 1-Car Spoofed Ping`), **Stalled Truck (2-Car Verified)**, and **Traffic Queue (B2G Adaptive Signal → 50s GREEN)**.
4. **2:30–3:00 — Companion & Evidence (`Tab 4`):** Show Reward-Only Safety Score, Gold/Silver insurance tiers, measured vs simulated latency separation, and click **Export Judge Evidence Summary (JSON)**.

---

## Troubleshooting

- **Camera blocked or unavailable:** Switch to **Demo Backup Mode** (`[B]` on Tab 1) or use the **Retry live camera** button once permissions are granted.
- **No spoken voice alerts:** Some headless/VM OS setups lack TTS voices; `AlertEngine` automatically falls back to a distinct WebAudio chime.
- **Models missing:** Run `npm run setup:models` with network access to download all 4 Apache-2.0 models into `public/models/`.

### E2E Smoke Test (No Camera Required)
```bash
npm run build
npm run test:e2e
```
Runs `e2e/smoke.spec.ts` against the production preview (`http://localhost:4173/admin`), enables Demo Backup Mode, triggers backup scenarios, switches across all 4 tabs, and asserts zero console errors.
