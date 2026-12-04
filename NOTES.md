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
