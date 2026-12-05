# Implementation Notes & Decisions (`NOTES.md`)

1. **Service Worker (`public/sw.js`):** Implemented a lightweight, zero-dependency hand-written Service Worker instead of `vite-plugin-pwa` so offline precaching of `/wasm/*`, `/models/face_landmarker.task`, and Vite build chunks works predictably with zero extra plugin config overhead.
2. **Night / IR Cabin Sim Mode:** Applied the monochrome/low-light contrast filter (`night-ir-filter`) visually on the `<video>` / `<canvas>` element while keeping MediaPipe inference on the raw video frame so detection accuracy remains unaffected.
3. **PrivacyGuard Enforcement:** Installed at boot in `src/main.tsx`. Wraps `HTMLCanvasElement.prototype.toBlob`, `HTMLCanvasElement.prototype.toDataURL`, and `window.MediaRecorder` to increment `metrics.framesSavedToDisk` on any attempted call and block frame serialization.
4. **MediaPipe Coordinate Mirroring:** The `<video>` element uses `-scale-x-100` for natural mirror-like viewing, while all CV math (`EAR`, `MAR`, `HeadPose`) operates in un-mirrored landmark coordinates; `OverlayCanvas` mirrors drawn points (`1 - pt.x`) and flips the yaw vector sign (`yawSign = -1`) so the visual overlay aligns 1:1 with the mirrored video.

---

## Module 1.1 — Eyeglasses & Robustness Diagnosis & Fixes

### Root Causes Diagnosed
1. **Blinks triggering sleep alerts with eyeglasses:**
   - **OR fusion** (`EAR < thresh || blendshape > 0.55`) caused lens reflections / landmark jitter to hold `eyeClosed = true` even when the blendshape had reopened.
   - **Symmetric 5-frame moving average** in Spectacles mode smeared a 200 ms blink tail past 400 ms, turning normal blinks into Tier 1/2 alerts.
   - **Absolute EAR threshold** without per-eye baseline normalization was sensitive to frame/prescription lens geometry.
   - **Frame-rate dips** counted wall-clock gaps directly into `eyeClosureDurationSec`.
2. **Yawn confirmation too slow:** `1.2 s` hold + `0.5` jawOpen trigger missed shorter natural yawns; `2.0 s` talking window blocked yawns that started right after speaking.
3. **Yawn eye-squint false microsleep:** Natural eye narrowing during a yawn triggered eye-closure escalation.

### What Changed
- Added toggleable **Live Diagnostics Panel** (`[D]` hotkey, off by default) with raw/smoothed EAR, blendshapes, openness ratio, fusion mode selector (`AND`/`OR`/`BLENDSHAPE_ONLY`/`EAR_ONLY`), glare/hand flags, and 10 s openness vs threshold trace.
- Replaced long moving average with **Median-of-3** (Spectacles mode) + **Asymmetric EMA** (`alphaReopen = 0.75`, `alphaClose = 0.40`), relative openness (`EAR / personal baseline`), `AND` default fusion, `>40%` EAR-jump blendshape fallback, hysteresis (`>= 2` frames close, immediate reopen at `threshold + 0.08`), and **150 ms frame-gap safety**.
- Added **Guided Eye Calibration** (3 s open -> 3 blinks -> 2 s closed), **Guided Mouth Calibration** (2 s neutral -> 2 s wide yawn), and RAM-only eye-region **glare check**.
- Lowered yawn confirmation to `0.8 s`, `jawOpen` trigger to `0.35`, talking window to `1.5 s`, and added **1.0 s post-yawn eye-closure freeze** (`Eye closure during yawn` suppression).
- Added local **MediaPipe HandLandmarker** (every 2nd frame, separate latency) for **hand-over-mouth** (`YAWN_PROBABLE` vs `MOUTH_COVERED` vs `COUGH`), **phone call / phone use**, and **adjusting glasses** (`< 2 s` suppressed), plus **optional YAMNet cough awareness** (OFF by default, RAM-only).

---

## Module 1.2 — Hand/Occlusion, Distraction & Phone-Call Fixes

### Root Causes Diagnosed (via Alert Decision Trace)
1. **Covering eyes with hand treated as NO_FACE / paused timers:** `3.0 s` hand-grace hid `NO_FACE` and `eyeClosed` dropped when face landmarks disappeared. Fixed with dedicated `eyesOccluded` timer (`CHIME >= 1.2 s`, `VOICE >= 2.5 s`, `URGENT >= 4.0 s`), brief eye rub (`1.0–2.0 s`) fatigue tracking, and capping `NO_FACE` hand grace to `1.5 s`.
2. **Distraction slow & reset on extreme turn:** `25°` yaw / `1.5 s`–`2.5 s` timers + `3`-frame entry + immediate reset when FaceLandmarker lost the turned face. Lowered to `20°` yaw / `15°` pitch, `1.0 s` / `2.0 s` / `3.5 s` (scaled by `Relaxed`/`Balanced`/`Strict`), `2`-frame entry, contour-landmark yaw fallback (`1`, `234`, `454`), and `6.0 s` distraction continuation when face is lost while turned.
3. **Phone-on-ear missed when face occluded:** Phone-ear detection previously required live face landmarks and `1.5 s` hold. Added `lastKnownFaceBox` (up to `1.5 s` old) + frame-side fallback, lowered timers (`CHIME >= 1.0 s`, `VOICE >= 2.5 s`), and restricted `Adjusting glasses` suppression strictly to eye-region overlap (`< 2.0 s`).
4. **Hand-yawn slow & Chrome speechSynthesis silent drops:** Lowered HandLandmarker confidence (`0.38`), added adaptive every-frame execution (`FPS >= 24`), `300 ms` temporal hold, `>= 25%` box overlap + fingertips/palm/wrist check, mouth landmark disturbance detection, and faster `0.5 s` (precursor) / `1.0 s` (clue) hand-yawn confirmation. Hardened `speechEngine` with `cancel()` + `60 ms` delay, `resume()`, global utterance ref, and `800 ms` `onstart` watchdog falling back to `playVoiceFallbackChime`.

---

## Module 1.3 — Performance (FPS), Lenient Distraction & Yawn Speed

### Performance & Suppression Diagnosis
1. **7–11 FPS bottleneck:** 720p webcam capture + running `HandLandmarker` on 0.38 confidence alongside `FaceLandmarker` + `150 ms` frame-gap discarding caused timers to undercount and FPS to dip. Switched webcam capture to `640×480` (`useCamera.ts`), added adaptive `HandLandmarker` stride (every frame when `totalFrameMs < 30 ms`, else every 2nd/3rd frame + immediate trigger on mouth/eye instability), moved glare check to every 10th frame (`16×8`), skipped hidden-tab drawing, and added a live **Performance Breakdown** profiler in Diagnostics (`[D]`).
2. **Time-based timers:** Replaced frame-count debounces (`2–3` frames) in `EyeClosureHysteresis`, `MouthOcclusionTracker`, `EyesOcclusionTracker`, and `DmsStateMachine` with millisecond durations (`65–80 ms`) and raised `FRAME_GAP_SAFETY_MS` from `150 ms` to `400 ms` (gaps `150–400 ms` continue state; `> 400 ms` discarded).
3. **"Adjusting glasses" over-firing (42x in 6 min):** Unconfirmed low-confidence hand false positives near glasses triggered suppression repeatedly. Fixed by requiring a **confirmed moving hand** (`handScore >= 0.60`, `HandMotionTracker`, `5 s` cooldown) and never suppressing closure that continues after the hand leaves.
4. **Lenient Driver-Realistic Distraction:** Split into **Side/Back Look** (`|yaw| > 25°`: `4.0 s / 6.0 s / 9.0 s`) and **Down Look** (`pitch > 18°`: `2.0 s / 3.5 s / 6.0 s`), scaled by `Relaxed (×1.5)` / `Balanced (×1.0)` / `Strict (×0.7)` and `[SIMULATED]` `vehicle: { speedKmh, parkingMode }` (`< 8 km/h` or Parking `×2.5`, `>= 80 km/h` side `×0.8`).
5. **Faster Hand-Yawn:** `0.4 s` with `jawOpen` precursor (`> 0.25` or rising in `1.0 s` buffer), `0.8 s` with eye-narrowing/pitch-back clue.

---

## Module 1.4 — Dual-Mode UI (`/` vs `/admin`), Live Sync, Pose Trainer & Addendum

1. **Dual-Route Architecture:** `/` (`driver` mode) presents a clean OEM cockpit (state + Safety Score, clean detection chips, visual Attention Gauge without ms/s debug numbers, and Cabin Audio Awareness ON by default). `/admin` or `#/admin` (`admin` mode) exposes the full engineering console, Diagnostics (`[D]`), Performance profiler, Benchmark Recorder, and Pose Training Studio.
2. **Zero-Backend Live Sync (`src/state/syncChannel.ts`):** Uses `BroadcastChannel('navedge_live_sync')` + `localStorage` (`navedge_shared_config_v1` & `navedge_pose_profile_v1`) so any threshold, sensitivity, vehicle speed/parking mode, or trained pose profile updated in `/admin` syncs to `/` instantaneously without a page reload.
3. **Modular 10-Frame Pose Training Studio (`src/components/admin/PoseTrainingStudio.tsx` & `src/vision/poseProfile.ts`):** Captures 10 valid frames of pure numerical feature vectors per sub-pose (independent `With Glasses` and `Without Glasses` eyes branches, mouth/yawn, and phone/posture), computes median + IQR centroids, and applies thresholds via simple arithmetic (`< 0.05 ms` overhead, zero images saved).
4. **Addendum Fixes:** Side/back look timers set to `8.0 s / 10.0 s / 13.0 s` (down look `2.5 s / 4.0 s / 6.5 s`), and removed Tier 2 cap on Phone on Ear (`1.5 s / 3.0 s / 6.0 s URGENT`) and Phone Use (`1.5 s / 3.0 s / 5.5 s URGENT`).

---

## Module 1.5 — Screen-Recording Diagnosis & Downward Look / Phone-Use / Phone-on-Ear Fixes

### Findings from `Screen Recording 2026-12-04 224903.mp4`
1. **Looking down at lap/phone (`00:10–00:31`):** `18°` pitch-down was too strict and ignored `eyeLookDown` blendshapes; when extreme downward tilt caused `FaceLandmarker` to drop the face (`00:18`), the state flipped to `NO_FACE` instead of continuing the downward-look timer.
2. **Phone-in-hand in chest/chin area (`00:34–00:41`):** `HandLandmarker` tracked the hand clearly in front of the chest (`y = 0.50–0.85`), but `Phone Use` missed it because it required `y > 0.62` and steep `pitch > 18°`.
3. **Phone-on-ear (`00:49–01:15`):** Brief 1–2 frame hand-tracking flickers hard-reset `handNearEarStartMs = null`, delaying `CHIME` to ~13 s and `VOICE` to ~22 s.

### What Changed
- **Downward Look (`4.0 s / 6.0 s / 8.0 s`):** Lowered `downPitch` to `11°`, fused `eyeLookDownAvg >= 0.42` (with `pitch >= 5°`), and added `faceLostWhileLookingDown` continuation up to `10.0 s` (`lastKnownPitch >= 10°` or `lastKnownEyeLookDown >= 0.38`) without flipping to `NO_FACE`.
- **Phone-in-Hand (`3.0 s / 5.0 s / 7.5 s`):** Expanded phone zone to any hand below eye level (`y > 0.42` / `eyeMaxY`) combined with `pitch >= 7°` or `eyeLookDown >= 0.35`.
- **Phone-on-Ear (`2.0 s / 4.0 s / 6.5 s`) & Leaky-Bucket Timers:** Increased `HandTemporalHold` to `750 ms` when `FPS < 20` (`450 ms` otherwise), expanded ear-cheek boxes (`0.65` padding + downward jaw extension), and replaced hard resets on `Phone on Ear`, `Phone Use`, and `Downward Look` with a **leaky-bucket timer** (`-0.6×dt` decay during `< 1.0 s` drops, hard reset only after `> 1.0 s`).

### Findings from `Screen Recording 2026-12-04 231240.mp4` & Fixes
1. **Hard-squeeze eye closure (`00:13–00:19`):** `DEFAULT_OPENNESS_RATIO_THRESHOLD` (`0.60`) + `AND` blendshape `0.45` was too strict for gentle eye closures behind glasses. Raised default openness threshold to `0.68`, lowered blendshape agreement to `0.35`, and allowed decisive geometric (`< threshold - 0.14`) or blendshape (`> 0.62`) closure.
2. **Confirmed yawns silent (`01:08–01:19`):** A recent distraction `VOICE` cooldown (`10 s`) swallowed the 1-frame `yawnTriggered` pulse. Added an independent `5.0 s` yawn cooldown (`lastYawnAlertMs`) so confirmed yawns always speak immediately.
3. **Hand-over-mouth triggering `Phone Use` (`00:24–00:55`, `01:25–01:29`):** Wrist/palm landmarks extending to the chin triggered `handInPhoneZone` during mouth-occlusion flickers. Restricted `handInPhoneZone` to hands whose palm/wrist and fingertips are below `mouthBottomY + 0.04`, and blocked `phoneUse` during `mouthOccluded` + `1.2 s` grace.

### Module 1.6 — Driver UI Polish, Reversing (`[R]`) & Speed Control (`←`/`→`)
- **Minimal Driver Header (`/`):** Removed engineering status pills from `/` top header while keeping Brand, `Admin Lab ↗`, `CLOCK`, `SESSION`, `driverState`, and the 4 navigation tabs.
- **Reversing (`[R]`) & Low-Speed (`< 25 km/h`):** Added `DriverVehicleBar.tsx` on `/` with `←`/`→` speed control (`0–120 km/h`) and `[R]` Reverse Gear toggle. Reversing ignores all side/back look alerts; `< 25 km/h` chimes once per side look without escalating to `VOICE`/`URGENT`.
- **Side/Back Look & Hand-Yawn Tuning:** Increased side/back look timers to `10.0 s / 13.0 s / 16.0 s`, and tuned hand-yawn precursors (`jawOpen > 0.20`, `mar > 0.35`, `0.7 s` clue confirm).


## Module 2 — Road Vision (TTC + IMU Ego-Motion Filter)
- **PoC vs Production Model:** Browser PoC runs MediaPipe `ObjectDetector` (`efficientdet_lite0.tflite` INT8, bundled locally at `/models/efficientdet_lite0.tflite` and precached in `public/sw.js`) with GPU→CPU fallback `[LIVE AI]`; production NPU targets `YOLOX-nano` (Apache-2.0, INT8) `[PROPOSED]`.
- **Three Input Sources:**
  1. Built-in 60 FPS Indian Arterial Road Simulator `[SIMULATED SCENE]` with 5 instant stress-test scenarios (`Sudden Two-Wheeler Cut-In`, `Stalled Truck Ahead`, `Pedestrian Jaywalk`, `Safe Parallel Pass`, `Defensive Brake`).
  2. Upload Dashcam Video (`.mp4` / `.webm`) running live `ObjectDetector` + TTC `[LIVE AI]`.
  3. External USB / Webcam Road Camera `[LIVE AI]`.
- **IMU Ego-Motion & Lane-Corridor Filter (`src/engine/imuFilter.ts`):** Suppresses false alarms during ego turns (`|yawRate| > 12°/s`) and safe parallel passes (`< 25%` ego-corridor overlap), and rewards defensive braking (`ax < -5 m/s²`, `+0` safety score penalty).
- **Road-to-Mesh Auto-Publish:** When a stalled obstacle reaches `TTC <= 2.2 s` in the ego corridor, `RoadVisionTab` emits `road:stalled-vehicle` on `eventBus` (`src/state/eventBus.ts`) for Module 3 V2V broadcast.

## Module 3 — V2V/V2I Mesh & Companion / Benchmarks
- **Multi-Car Corroboration Anti-Spoofing (`src/engine/meshEngine.ts`):** A single-car hazard ping stays `UNVERIFIED (1/2)` and is blocked from fleet-wide broadcast; a 2nd independent anonymized vehicle token within `150 m` and `60 s` promotes it to `VERIFIED (500 m Broadcast)`.
- **Offline Queue & Reconnect Flush:** When `isOnline` is `false`, V2V hazard pings are queued locally (`QUEUED_OFFLINE`) and automatically flushed on network restoration (`FLUSHED`).
- **B2G Adaptive City Signal (`[SIMULATED]`):** Automatically switches between `NORMAL_30S` and `ADAPTIVE_50S` green extension when `>= 4` verified vehicles approach within `500 m`.
- **Companion App & Slide 13 Benchmarks (`src/components/companion/CompanionTab.tsx`):** Reward-only Safety Score (`Standard` / `Silver 5%` / `Gold 12%`), live 500 m V2V hazard banner, BLE/OBD tether badge, hardware latency/RAM/flash benchmarks, and JSON evidence export.

## Module 2.2 + 3.1 — Interactive `[B]` Brake Physics, Speed Bar & Visual V2V Mesh
- **Interactive `[B]` Brake & Early Warning (`RoadVisionTab.tsx`, `roadRenderer.ts`):**
  - Added sleek vertical **Side Speed & Deceleration Bar** (no numeric text on the bar) that drains smoothly to `0` on brake and pulses red on collision.
  - Triggers early hazard prompt (`"⚠ HAZARD CUT-IN — PRESS [B] TO BRAKE NOW!"`) at `18–24 m` (`TTC ~2.2–2.8 s`) with global `[B]` keybinding and clickable `Brake [B]` button.
  - Smoothly decelerates to `0 km/h` over `~1.2 s` with strictly `0` road/streetlight scroll when stopped (`9.5–12 m` safe gap, `+0` score penalty), or triggers `COLLISION / NEAR-MISS` (`-10` score penalty) if missed (`< 3.5 m`).
- **Visual 2D Highway & Story Strip (`MeshTab.tsx`):**
  - Spacious `880×440` (`min-h-[380px]`) 2-lane highway corridor with 2D top-down car silhouettes (`Ego`, `Tour`, `Eeco`, `Baleno`), staggered non-overlapping pill badges, animated V2V signal arcs, 3-step visual story strip (`1. Lead Car Detects` → `2. 2nd Car Confirms / BLOCKED: 1-Car Spoofed Ping` → `3. Your Car Warned 500m Ahead`), and glowing B2G traffic light graphic (`30s NORMAL` / `50s ADAPTIVE GREEN`).

## Phase 1 — Reliability & Honesty
- **Service Worker (`src/main.tsx`, `public/sw.js`, `vite.config.ts`):** Registers `/sw.js` only in `import.meta.env.PROD`; unregisters stale registrations in dev. Never caches `/src`, `/@vite`, `/node_modules`, or HMR; cache-first only for `/models/`, `/wasm/`, and `/assets/`; navigation is network-first; build-time `__BUILD_VERSION__` cache name injected by Vite on `vite build`. Added `Offline ready` badge in `/admin` header.
- **Benchmark Honesty (`CompanionTab.tsx`, `EdgeContext.tsx`):** `Demo-Device Latency` displays only measured cabin FaceLandmarker latency (`-- / --` when unmeasured, never falling back to road latency). Road detector latency is in a separate `[LIVE AI]` / `[SIMULATED SCENE]` row. Added `False Alerts / Hour`, separate `Filtered False Alarms` card, `localStorage` persistence (`suzuki_edge_benchmark_v1`), and `"note": "measured on demo device"` in Judge Evidence JSON.
- **Honest Labels & Error Resilience (`Header.tsx`, `TabBar.tsx`, `StartGate.tsx`, `TabErrorBoundary.tsx`, `useCamera.ts`, `App.tsx`):** Replaced `MODULE n` / `Module 1 Live PoC` dev labels with honest tags; Header shows `Camera idle` before camera starts; wrapped each tab in `TabErrorBoundary`; added global `unhandledrejection` logging; auto-switches to Demo Backup Mode if live camera track ends unexpectedly.
- **Pre-Flight Check & Model/Licence Card (`PreFlightCheck.tsx`, `ModelLicenseCard.tsx`):** Added 8-item Pre-Flight System Check on StartGate & `/admin`, and Bundled Models & Licences card in `/admin` (all 4 bundled models verified Apache-2.0 with exact sizes).
- **Cleanup:** Deleted `src/components/placeholders/`, added `tsconfig.tsbuildinfo` to `.gitignore`, extracted `useBackupScenario.ts` to eliminate the `BackupSimulator.tsx` fast-refresh lint warning, and rewrote `README.md`.

## Phase 2 — UI Polish
- **Road Vision (`roadRenderer.ts`, `RoadVisionTab.tsx`):** Added `placeNonOverlappingLabel` for collision-free, canvas-clamped detection labels; added semi-circular SVG **TTC Risk Gauge**, **IMU Ego-Motion Strip** with scrolling `ax` mini-chart, **Filter Decisions** feed, **Alerts Fired vs Suppressed** counters, and visible 5-scenario buttons under the video on both `/` and `/admin`.
- **V2V Mesh (`MeshTab.tsx`):** Auto-plays the 3-step hazard corroboration story once on first visit with a **Replay Story** button; added labelled `250 m` and `500 m` range rings.
- **Companion (`CompanionTab.tsx`):** Balanced layout with `max-w-md` phone mockup and added **"How the score works"** reward-only note.
- **Global (`index.css`, `Header.tsx`):** Added `180–200 ms` transitions, `focus-visible` keyboard outlines, and a **Projector** mode toggle in the header for larger text and higher contrast.

## Phase 3 — Deck-Aligned Feature Gaps
- **SENSE Engine (`src/engine/senseEngine.ts`, `senseEngine.test.ts`):** Pure evaluators for overspeed (`CHIME` > +10% >= 4s, `VOICE` > +20% >= 4s, never `URGENT`), harsh vs defensive braking (`ax < -5 m/s²`), and unsignalled lane drift (`>= 1.5s` `CHIME`, suppressed by turn signal or IMU yaw turn `> 8°/s`).
- **Road Vision (`RoadVisionTab.tsx`):** Added `LANE_DRIFT` scenario, `Indicator: ON/OFF` toggle, and `[SIMULATED OBD/IMU]` overspeed & harsh-braking classification.
- **Mesh & B2G (`MeshTab.tsx`):** Added hazard-type selector (`Stalled Vehicle`, `Waterlogging`, `Roadblock / Dug-up Lane`, `Queue Bottleneck`) with distinct colors/voice alerts and an anonymized corridor queue-density heatmap (`[SIMULATED / PROPOSED]`).
- **Fleet View (`CompanionTab.tsx`):** Added `[SIMULATED]` Commercial Fleet Safety View with 7 Tour/Eeco/Super Carry/Swift vehicles where the ego vehicle is fed live from session metrics.

## Phase 4 — Demo-Winning Upgrades
- **Guided Demo / Judge Mode (`GuidedDemoOverlay.tsx`, `Header.tsx`, `StartGate.tsx`):** Added 5-step scripted tour with automatic tab switching and non-blocking captions, one-click **Judge Scenarios** drawer, and `?` / `F1` Keyboard Cheat Sheet overlay.
- **Unified Trip Timeline & Report (`CompanionTab.tsx`, `index.css`):** Added time-ordered module/severity timeline and **End Trip Report** with summary metrics, tips, and `@media print` PDF/Print styling.
- **Hindi Voice Option (`speech.ts`, `EdgeContext.tsx`, `Header.tsx`):** Added `Voice: EN / HI` toggle (`hi-IN` voice + Hindi alert translations when available on OS, automatic fallback to English).
- **Performance (`vite.config.ts`, `App.tsx`):** Lazy-loaded `RoadVisionTab`, `MeshTab`, and `CompanionTab` with `React.lazy` + `Suspense` skeletons and split `react-vendor`, `mediapipe-vendor`, and `lucide-vendor` via `manualChunks`.
- **Pitch Cheat-Sheet (`PitchCheatSheet.tsx`):** Added slide-to-live mapping card in `/admin`.
- **Playwright E2E (`playwright.config.ts`, `e2e/smoke.spec.ts`):** Added `npm run test:e2e` camera-free smoke test against `vite preview`.

## Road Vision — Realistic Collision, Braking & Driving Coach Fix
- **Root Causes Fixed:**
  1. Removed artificial `minSafeStopFloor = 9.0` and `brakeInitiatedEarlyRef` that previously prevented collisions after an early brake tap.
  2. Replaced binary fixed-rate braking with progressive deceleration (`2.0 → 7.0 m/s²` over `1.2 s`), `+2.8 m/s²` acceleration, and `-0.4 m/s²` mild drag (`src/engine/roadPhysics.ts`).
  3. Replaced flat `-10` penalty and `[W]`-clearable collision with severity tiers (`Minor -8`, `Moderate -15`, `Severe -25`, `Near-miss -3`, `Safe +0`), latched `COLLISION` phase, `0.4 s` speed ramp-to-0, `-12 m/s²` IMU spike, and scooter tip-over reaction.
  4. Replaced `min(1, 8/distance)` rendering clamp with shared `mapGapToPerspective(gapM, horizonY, h)` (`src/components/road/roadRenderer.ts`) so `9 m` is clearly farther than `3 m` and `0 m` reaches the bumper line.
- **Added Features:**
  - **Driving Coach Strip** (`CLEAR`, `PREPARE`, `START_BRAKING`, `BRAKE_HARD`, `EASE_OFF`, `OK_TO_GO`, `COLLISION`), Gap / Safe-Gap marker on the speed bar, **Episode Result Card**, `[L]` simulated lane change after safe stop, and **"Stop Judge Scenarios / Return to Normal"** button in `GuidedDemoOverlay.tsx`.
  - **Tests:** Added 9 pure physics unit tests in `src/engine/__tests__/roadPhysics.test.ts`.

## Low-Light / Dusk + Eyeglasses Robustness Upgrade (Parts 1–8)
- **Part 1 (`src/vision/imageQuality.ts`):** Every ~200 ms computes luminance, percentile contrast (`P90-P10`), dark/bright clipping, noise estimate, `lightLevel` (`BRIGHT`/`DIM`/`DARK`/`BACKLIT`), `qualityScore`, per-region `eyeRegionQuality`/`mouthRegionQuality`, and `LandmarkStabilityTracker` in volatile RAM (`64×48` frame + face/eye/mouth patches, never exported). Surfaces permanent `"Vision quality: Good / Fair / Poor · <reason>"` chip on Driver & Admin camera views.
- **Part 2 (`src/hooks/useCamera.ts`, `src/vision/lowLightEnhance.ts`):** Inspects `track.getCapabilities()` for continuous exposure, exposureCompensation, whiteBalanceMode, and FPS floor (`24` normal, `15` in `DARK`). Adaptive offscreen GPU Canvas2D enhancement with `>= 2 s` hysteresis (`Auto / Off / Force` A/B toggle in Diagnostics) + `[DEMO AID]` **Screen fill-light** border toggle.
- **Part 3 (`src/engine/degradationLadder.ts`, `src/engine/stateMachine.ts`):** Confidence-gated degradation ladder (`FULL`, `REDUCED_EYES`, `REDUCED_MOUTH`, `LIMITED`, `UNAVAILABLE`) with `1.2 s` hysteresis. In `REDUCED_EYES`/Poor quality: requires BOTH EAR and blendshape agreement for `1.3×` hold, blocks `URGENT` from eye closure alone, and fires one gentle advisory chime + `"Driver monitoring limited (low light) — IR camera recommended [PROPOSED]"` after `>= 10 s` Poor quality (3-min cooldown).
- **Part 4 (`src/vision/conditionProfiles.ts`):** Stores per-condition calibration (`BRIGHT|DIM|DARK × NONE|CLEAR_GLASSES|SUNGLASSES`) with nearest-profile fallback and slow 60 s running-median baseline adaptation clamped to `±15%` and frozen during drowsiness/yawn.
- **Part 5 (`src/vision/lightingStress.ts`, `DiagnosticsPanel.tsx`):** Software Lighting Stress Test `[SIMULATED]` (`Normal`, `Dusk`, `Dark`, `Very dark`, `Backlit`, `Streetlight flicker`, `Lens glare` + eyewear glare overlay) with seeded PRNG noise and side-by-side Enhancement ON vs OFF metrics.
- **Part 6 (`src/engine/robustnessMatrix.ts`, `RobustnessMatrixPanel.tsx`, `CompanionTab.tsx`):** Guided Robustness Matrix runner in `/admin` with pass rate, false alerts, median time-to-alert, face-found %, FPS, auto-generated weakest condition / known limits, CSV/JSON export, and Judge Evidence JSON integration.
- **Part 7 (`WhyIrCard.tsx`, `PitchCheatSheet.tsx`):** Added `Why Production Uses 940 nm Cabin IR [PROPOSED — validate in pilot]` card and updated Pitch Cheat-Sheet to reference measured Robustness Matrix results.
- **Part 8 (`src/vision/__tests__/darkRobustness.test.ts`):** Added unit tests for image quality, monotonic enhancement + hysteresis, degradation ladder + `URGENT` block, condition profile fallback + `±15%` adaptive clamp, matrix aggregation, and seeded stress-test reproducibility.
