import type { AlertLevel, DistractionSensitivity, DriverState } from '../types/edge';
import {
  COOLDOWN_MS,
  DISTRACTION_LIMITS_DEG,
  ESCALATION_RESET_NORMAL_MS,
  EYES_COVERED_THRESHOLDS_SEC,
  FRAME_GAP_SAFETY_MS,
  HYSTERESIS_DOWNGRADE_MS,
  HAND_THRESHOLDS,
  NO_FACE_THRESHOLDS_SEC,
  PERCLOS_THRESHOLDS,
  SUPPRESSION_LIMITS_SEC,
  YAWN_THRESHOLDS,
  getScaledDistractionTimings,
  getScaledEyeClosureTiers,
} from './thresholds';
import type { SuppressionCause } from './suppression';

export interface DmsFrameInput {
  timestampMs: number;
  faceDetected: boolean;
  eyeClosed: boolean;
  opennessRatio?: number;
  yawDeg: number;
  pitchDeg: number;
  perclosPercent: number;
  jawOpen?: number;
  mar?: number;
  yawnDetecting?: boolean;
  yawnTriggered: boolean;
  yawnRejectedAsTalking: boolean;
  microsleepHoldSec: number;
  distractionSensitivity?: DistractionSensitivity;
  speedKmh?: number;
  parkingMode?: boolean;
  eyesOccluded?: boolean;
  mouthOccluded?: boolean;
  handNearFace?: boolean;
  handNearEar?: boolean;
  handNearEye?: boolean;
  handScore?: number;
  handMoving?: boolean;
  eyeOverlapRatio?: number;
  handInLowerFrame?: boolean;
  coughActive?: boolean;
}

export interface DmsAlertDecision {
  level: AlertLevel;
  message: string;
  source: string;
  eventToAlertLatencyMs: number;
  category: 'DROWSINESS' | 'DISTRACTION' | 'YAWN' | 'NO_FACE';
}

export interface DmsInfoEvent {
  title: string;
  detail: string;
}

export interface DmsSuppressionDecision {
  cause: SuppressionCause;
  title: string;
  detail: string;
}

export interface DetectorTraceRow {
  name: string;
  value: string;
  timerSec: number;
  nextThresholdSec: number | null;
  statusReason: string;
}

export interface AlertDecisionTrace {
  detectors: DetectorTraceRow[];
  recentDecisions: string[];
  faceFound: boolean;
  timeSinceLastFaceSec: number;
  lastKnownYawDeg: number;
  lastKnownPitchDeg: number;
  lastFrameGapMs: number | null;
  lastAdjustingGlassesDebug: string;
}

export type MouthOcclusionClass = 'NONE' | 'MOUTH_COVERED' | 'YAWN_PROBABLE' | 'COUGH';

export interface DmsStateOutput {
  driverState: DriverState;
  eyeClosureDurationSec: number;
  eyesCoveredDurationSec: number;
  distractionDurationSec: number;
  phoneCallDurationSec: number;
  noFaceDurationSec: number;
  recentYawnsCount: number;
  eyeRubsCount: number;
  lookingAwayFaceLost: boolean;
  lowSpeedRelaxed: boolean;
  mouthOcclusionClass: MouthOcclusionClass;
  eyeClosureFrozenByYawn: boolean;
  alertToFire: DmsAlertDecision | null;
  infoEvents: DmsInfoEvent[];
  shouldClearAlert: boolean;
  suppressions: DmsSuppressionDecision[];
  trace: AlertDecisionTrace;
}

const STATE_SEVERITY_RANK: Record<DriverState, number> = {
  NO_FACE: 0,
  ALERT: 1,
  FATIGUED: 2,
  DROWSY: 3,
  DISTRACTED: 3,
};

const TIER_RANK: Record<AlertLevel, number> = {
  CHIME: 1,
  VOICE: 2,
  URGENT: 3,
};

interface PreOcclusionSample {
  t: number;
  jawOpen: number;
  mar: number;
  opennessRatio: number;
  pitchDeg: number;
}

/**
 * Deterministic, pure, time-based state machine for Cabin DMS (Module 1.3).
 */
export class DmsStateMachine {
  private currentState: DriverState = 'NO_FACE';
  private downgradeCandidate: DriverState | null = null;
  private downgradeSinceMs: number | null = null;
  private lastTimestampMs: number | null = null;

  private lastFaceSeenMs: number | null = null;
  private noFaceStartMs: number | null = null;
  private noFaceChimeFired = false;

  // Last known pose for face-lost-while-turned distraction continuation
  private lastKnownYaw = 0;
  private prevLastKnownYaw = 0;
  private lastKnownPitch = 0;
  private faceLostDistractionStartMs: number | null = null;
  private lookingAwayLogged = false;

  // Eye closure tracking
  private prevEyeClosed = false;
  private eyeClosedStartMs: number | null = null;
  private yawnFreezeUntilMs = -Infinity;
  private eyeClosureDuringYawnLogged = false;

  // Eyes covered tracking
  private eyesCoveredStartMs: number | null = null;
  private eyeRubTimestamps: number[] = [];

  // Time-based distraction entry/exit debounces (65 ms)
  private yawOutCandidateStartMs: number | null = null;
  private yawOutActiveStartMs: number | null = null;
  private pitchDownCandidateStartMs: number | null = null;
  private pitchDownActiveStartMs: number | null = null;

  // Yawn & Mouth occlusion
  private yawnTimestamps: number[] = [];
  private preOcclusionBuffer: PreOcclusionSample[] = [];
  private mouthOccludedStartMs: number | null = null;
  private probableYawnFired = false;
  private currentYawnOpenSec = 0;

  // Hand phone & glasses adjustment
  private handNearEarStartMs: number | null = null;
  private confirmedGlassesHandStartMs: number | null = null;
  private lastAdjustingGlassesSuppressedMs = -Infinity;
  private lastAdjustingGlassesDebug = 'None';
  private phoneUseStartMs: number | null = null;

  private lastAlertTime: Record<AlertLevel, number> = {
    CHIME: -Infinity,
    VOICE: -Infinity,
    URGENT: -Infinity,
  };
  private activeTier: AlertLevel | null = null;
  private normalSinceMs: number | null = null;
  private recentDecisions: string[] = [];
  private lastFrameGapMs: number | null = null;

  private pushTraceDecision(msg: string, timestampMs: number): void {
    const sec = (timestampMs / 1000).toFixed(1);
    this.recentDecisions.unshift(`[${sec}s] ${msg}`);
    if (this.recentDecisions.length > 15) {
      this.recentDecisions.pop();
    }
  }

  update(input: DmsFrameInput): DmsStateOutput {
    const { timestampMs, faceDetected } = input;
    const dtMs = this.lastTimestampMs !== null ? Math.max(0, timestampMs - this.lastTimestampMs) : 33;
    this.lastTimestampMs = timestampMs;

    const gapDiscarded = dtMs > FRAME_GAP_SAFETY_MS;
    if (gapDiscarded) {
      this.lastFrameGapMs = Math.round(dtMs);
      const shift = dtMs - 33;
      if (this.eyeClosedStartMs !== null) this.eyeClosedStartMs += shift;
      if (this.eyesCoveredStartMs !== null) this.eyesCoveredStartMs += shift;
      if (this.yawOutActiveStartMs !== null) this.yawOutActiveStartMs += shift;
      if (this.pitchDownActiveStartMs !== null) this.pitchDownActiveStartMs += shift;
      if (this.faceLostDistractionStartMs !== null) this.faceLostDistractionStartMs += shift;
      if (this.handNearEarStartMs !== null) this.handNearEarStartMs += shift;
      if (this.phoneUseStartMs !== null) this.phoneUseStartMs += shift;
      if (this.mouthOccludedStartMs !== null) this.mouthOccludedStartMs += shift;
    }

    const suppressions: DmsSuppressionDecision[] = [];
    const infoEvents: DmsInfoEvent[] = [];

    // Prune yawns (> 10 min) and eye rubs (> 5 min)
    const yawnCutoff = timestampMs - YAWN_THRESHOLDS.fatiguedCountWindowMs;
    while (this.yawnTimestamps.length > 0 && this.yawnTimestamps[0]! < yawnCutoff) {
      this.yawnTimestamps.shift();
    }
    const rubCutoff = timestampMs - EYES_COVERED_THRESHOLDS_SEC.rubWindowMs;
    while (this.eyeRubTimestamps.length > 0 && this.eyeRubTimestamps[0]! < rubCutoff) {
      this.eyeRubTimestamps.shift();
    }

    // Maintain 1.0s rolling numeric buffer before mouth occlusion
    if (!input.mouthOccluded) {
      this.preOcclusionBuffer.push({
        t: timestampMs,
        jawOpen: input.jawOpen ?? 0,
        mar: input.mar ?? 0,
        opennessRatio: input.opennessRatio ?? 1,
        pitchDeg: input.pitchDeg,
      });
      const bufCut = timestampMs - HAND_THRESHOLDS.preOcclusionLookbackMs;
      while (this.preOcclusionBuffer.length > 0 && this.preOcclusionBuffer[0]!.t < bufCut) {
        this.preOcclusionBuffer.shift();
      }
    }

    if (input.yawnRejectedAsTalking) {
      suppressions.push({
        cause: 'talkingFilter',
        title: 'Talking oscillation filtered',
        detail: 'Rapid mouth open/close in last 1.5 s — suppressed yawn alert',
      });
      this.pushTraceDecision('BLOCKED: suppressed (talking oscillation)', timestampMs);
    }

    if (input.yawnTriggered) {
      this.yawnTimestamps.push(timestampMs);
    }

    if (input.yawnDetecting || input.yawnTriggered) {
      this.yawnFreezeUntilMs = Math.max(
        this.yawnFreezeUntilMs,
        timestampMs + YAWN_THRESHOLDS.eyeFreezeAfterYawnSec * 1000,
      );
    }

    if (faceDetected) {
      this.lastFaceSeenMs = timestampMs;
      this.prevLastKnownYaw = this.lastKnownYaw;
      this.lastKnownYaw = input.yawDeg;
      this.lastKnownPitch = input.pitchDeg;
      this.faceLostDistractionStartMs = null;
      this.lookingAwayLogged = false;
      this.noFaceStartMs = null;
      this.noFaceChimeFired = false;
    }

    const timeSinceLastFaceSec =
      this.lastFaceSeenMs !== null ? Math.max(0, (timestampMs - this.lastFaceSeenMs) / 1000) : 0;

    // 1. Eyes covered timer
    let eyesCoveredDurationSec = 0;
    if (input.eyesOccluded) {
      if (this.eyesCoveredStartMs === null) {
        this.eyesCoveredStartMs = timestampMs;
      }
      eyesCoveredDurationSec = Math.max(0, (timestampMs - this.eyesCoveredStartMs) / 1000);
    } else if (this.eyesCoveredStartMs !== null) {
      const rubSec = Math.max(0, (timestampMs - this.eyesCoveredStartMs) / 1000);
      this.eyesCoveredStartMs = null;
      if (
        rubSec >= EYES_COVERED_THRESHOLDS_SEC.briefRubMin &&
        rubSec <= EYES_COVERED_THRESHOLDS_SEC.briefRubMax
      ) {
        this.eyeRubTimestamps.push(timestampMs);
        infoEvents.push({
          title: 'Brief eye rub',
          detail: `Eyes covered for ${rubSec.toFixed(1)} s (${this.eyeRubTimestamps.length} rubs / 5 min)`,
        });
        this.pushTraceDecision(`INFO: Brief eye rub (${rubSec.toFixed(1)}s)`, timestampMs);
      }
    }

    // 2. Phone-call posture timer
    let phoneCallDurationSec = 0;
    if (input.handNearEar) {
      if (this.handNearEarStartMs === null) {
        this.handNearEarStartMs = timestampMs;
      }
      phoneCallDurationSec = Math.max(0, (timestampMs - this.handNearEarStartMs) / 1000);
    } else if (this.handNearEarStartMs !== null) {
      const dur = Math.max(0, (timestampMs - this.handNearEarStartMs) / 1000);
      this.handNearEarStartMs = null;
      if (dur < HAND_THRESHOLDS.briefHandNearFaceMaxSec) {
        suppressions.push({
          cause: 'adjustingGlasses',
          title: 'Brief ear/hair touch filtered',
          detail: `Hand near ear/cheek ${dur.toFixed(2)} s (< 1.0 s)`,
        });
        this.pushTraceDecision('BLOCKED: suppressed (brief ear touch < 1.0s)', timestampMs);
      }
    }

    // 3. Confirmed-hand "Adjusting glasses" suppression (handScore >= 0.6, overlapping eye, moving, 5s cooldown)
    const handScore = input.handScore ?? 1;
    const handMoving = input.handMoving ?? true;
    const confirmedGlassesHand =
      Boolean(input.handNearEye) &&
      handScore >= HAND_THRESHOLDS.adjustingGlassesMinHandScore &&
      handMoving;

    if (confirmedGlassesHand) {
      if (this.confirmedGlassesHandStartMs === null) {
        this.confirmedGlassesHandStartMs = timestampMs;
      }
    } else if (this.confirmedGlassesHandStartMs !== null) {
      const eyeHandSec = Math.max(0, (timestampMs - this.confirmedGlassesHandStartMs) / 1000);
      this.confirmedGlassesHandStartMs = null;
      const cooldownOk =
        timestampMs - this.lastAdjustingGlassesSuppressedMs >=
        HAND_THRESHOLDS.adjustingGlassesCooldownMs;

      if (eyeHandSec < HAND_THRESHOLDS.adjustingGlassesMaxSec && cooldownOk && !input.eyeClosed) {
        this.lastAdjustingGlassesSuppressedMs = timestampMs;
        this.lastAdjustingGlassesDebug = `handScore=${handScore.toFixed(2)}, overlap=${Math.round((input.eyeOverlapRatio ?? 0) * 100)}%, dur=${eyeHandSec.toFixed(2)}s, face=${faceDetected}`;
        suppressions.push({
          cause: 'adjustingGlasses',
          title: 'Adjusting glasses filtered',
          detail: `Confirmed hand (${this.lastAdjustingGlassesDebug})`,
        });
        this.pushTraceDecision('BLOCKED: suppressed (adjusting glasses)', timestampMs);
      }
    }

    // 4. Eye closure timer (never suppressed if closure continues after hand leaves)
    if (faceDetected) {
      if (input.eyeClosed) {
        if (!this.prevEyeClosed) {
          this.eyeClosedStartMs = timestampMs;
          this.eyeClosureDuringYawnLogged = false;
        }
        this.prevEyeClosed = true;
      } else if (!input.eyesOccluded) {
        if (this.prevEyeClosed && this.eyeClosedStartMs !== null) {
          const closedSec = Math.max(0, (timestampMs - this.eyeClosedStartMs) / 1000);
          if (closedSec <= SUPPRESSION_LIMITS_SEC.naturalBlinkMax) {
            suppressions.push({
              cause: 'naturalBlink',
              title: 'Natural blink filtered',
              detail: `Eye closure ${(closedSec * 1000).toFixed(0)} ms (<= 400 ms)`,
            });
          }
        }
        this.prevEyeClosed = false;
        this.eyeClosedStartMs = null;
        this.eyeClosureDuringYawnLogged = false;
      }
    } else if (!input.eyesOccluded && !input.handNearFace) {
      this.prevEyeClosed = false;
      this.eyeClosedStartMs = null;
    }

    const eyeClosureDurationSec =
      this.prevEyeClosed && this.eyeClosedStartMs !== null
        ? Math.max(0, (timestampMs - this.eyeClosedStartMs) / 1000)
        : 0;

    // 5. Eye closure freeze during yawn & 1.0s post-yawn
    const eyeClosureFrozenByYawn = timestampMs <= this.yawnFreezeUntilMs;
    if (eyeClosureFrozenByYawn && eyeClosureDurationSec >= 0.6 && !this.eyeClosureDuringYawnLogged) {
      this.eyeClosureDuringYawnLogged = true;
      suppressions.push({
        cause: 'eyeClosureDuringYawn',
        title: 'Eye closure during yawn',
        detail: 'Froze microsleep escalation during active/recent yawn (1.0 s grace)',
      });
      this.pushTraceDecision('BLOCKED: suppressed (eye closure during yawn)', timestampMs);
    }

    // 6. Lenient Time-Based Distraction Policy (SIDE/BACK vs DOWN LOOK)
    const distTimings = getScaledDistractionTimings(
      input.distractionSensitivity ?? 'Balanced',
      input.speedKmh ?? 45,
      input.parkingMode ?? false,
    );
    const lowSpeedRelaxed = distTimings.isLowSpeed;

    let lookingAwayFaceLost = false;
    let sideDurationSec = 0;
    let downDurationSec = 0;

    if (faceDetected) {
      const yawOut = Math.abs(input.yawDeg) > DISTRACTION_LIMITS_DEG.sideAbsYaw;
      if (yawOut) {
        if (this.yawOutCandidateStartMs === null) {
          this.yawOutCandidateStartMs = timestampMs;
        }
        if (
          this.yawOutActiveStartMs === null &&
          timestampMs - this.yawOutCandidateStartMs >= HAND_THRESHOLDS.distractionDebounceMs
        ) {
          this.yawOutActiveStartMs = this.yawOutCandidateStartMs;
        }
      } else {
        if (this.yawOutActiveStartMs !== null) {
          const yawSec = Math.max(0, (timestampMs - this.yawOutActiveStartMs) / 1000);
          if (yawSec < distTimings.side.tier1Chime) {
            suppressions.push({
              cause: 'shoulderCheck',
              title: 'Mirror/blind-spot check (< threshold)',
              detail: `Side/back look ${yawSec.toFixed(2)} s (< ${distTimings.side.tier1Chime} s)`,
            });
            this.pushTraceDecision(
              `BLOCKED: suppressed (mirror/blind-spot ${yawSec.toFixed(1)}s)`,
              timestampMs,
            );
          }
        }
        this.yawOutCandidateStartMs = null;
        this.yawOutActiveStartMs = null;
      }

      const pitchDown = input.pitchDeg > DISTRACTION_LIMITS_DEG.downPitch;
      if (pitchDown) {
        if (this.pitchDownCandidateStartMs === null) {
          this.pitchDownCandidateStartMs = timestampMs;
        }
        if (
          this.pitchDownActiveStartMs === null &&
          timestampMs - this.pitchDownCandidateStartMs >= HAND_THRESHOLDS.distractionDebounceMs
        ) {
          this.pitchDownActiveStartMs = this.pitchDownCandidateStartMs;
        }
      } else {
        if (this.pitchDownActiveStartMs !== null) {
          const pitchSec = Math.max(0, (timestampMs - this.pitchDownActiveStartMs) / 1000);
          if (pitchSec < distTimings.down.tier1Chime) {
            suppressions.push({
              cause: 'briefLookDown',
              title: 'Brief cluster glance filtered',
              detail: `Down look ${pitchSec.toFixed(2)} s (< ${distTimings.down.tier1Chime} s)`,
            });
            this.pushTraceDecision(
              `BLOCKED: suppressed (brief down look ${pitchSec.toFixed(1)}s)`,
              timestampMs,
            );
          }
        }
        this.pitchDownCandidateStartMs = null;
        this.pitchDownActiveStartMs = null;
      }

      sideDurationSec =
        this.yawOutActiveStartMs !== null
          ? Math.max(0, (timestampMs - this.yawOutActiveStartMs) / 1000)
          : 0;
      downDurationSec =
        this.pitchDownActiveStartMs !== null
          ? Math.max(0, (timestampMs - this.pitchDownActiveStartMs) / 1000)
          : 0;
    } else {
      const wasTurned = Math.abs(this.lastKnownYaw) > DISTRACTION_LIMITS_DEG.sideAbsYaw;
      const wasPitchDown = this.lastKnownPitch > DISTRACTION_LIMITS_DEG.downPitch;
      const wasTurningExtreme =
        Math.abs(this.lastKnownYaw) > 18 &&
        Math.abs(this.lastKnownYaw) > Math.abs(this.prevLastKnownYaw);

      if (wasTurned || wasPitchDown || wasTurningExtreme) {
        if (this.faceLostDistractionStartMs === null) {
          const existing = this.yawOutActiveStartMs ?? this.pitchDownActiveStartMs;
          this.faceLostDistractionStartMs = existing ?? timestampMs;
        }
        const elapsed = Math.max(0, (timestampMs - this.faceLostDistractionStartMs) / 1000);
        if (elapsed <= 10.0) {
          lookingAwayFaceLost = true;
          if (wasPitchDown && !wasTurned) downDurationSec = elapsed;
          else sideDurationSec = elapsed;

          if (!this.lookingAwayLogged && elapsed >= distTimings.side.tier1Chime) {
            this.lookingAwayLogged = true;
            infoEvents.push({
              title: 'Looking far away (face lost while turned)',
              detail: `Last known yaw ${this.lastKnownYaw.toFixed(0)}°, pitch ${this.lastKnownPitch.toFixed(0)}°`,
            });
          }
        }
      }
    }

    const distractionDurationSec = Math.max(sideDurationSec, downDurationSec);

    // 7. Phone use (hand in lower frame + pitch-down)
    let phoneUseSec = 0;
    const pitchDownEffective = faceDetected
      ? input.pitchDeg > DISTRACTION_LIMITS_DEG.downPitch
      : this.lastKnownPitch > DISTRACTION_LIMITS_DEG.downPitch && lookingAwayFaceLost;
    if (pitchDownEffective && input.handInLowerFrame) {
      if (this.phoneUseStartMs === null) {
        this.phoneUseStartMs = timestampMs;
      }
      phoneUseSec = Math.max(0, (timestampMs - this.phoneUseStartMs) / 1000);
    } else {
      this.phoneUseStartMs = null;
    }

    // 8. Mouth occlusion (Hand over mouth) & Faster Hand-Yawn (0.4s precursor / 0.8s clue)
    let mouthOcclusionClass: MouthOcclusionClass = 'NONE';
    let probableYawnTriggered = false;
    let handYawnSec = 0;
    let handYawnNextThresh: number | null = null;

    if (input.mouthOccluded) {
      if (this.mouthOccludedStartMs === null) {
        this.mouthOccludedStartMs = timestampMs;
        this.probableYawnFired = false;
      }
      handYawnSec = Math.max(0, (timestampMs - this.mouthOccludedStartMs) / 1000);

      if (input.coughActive) {
        mouthOcclusionClass = 'COUGH';
      } else {
        const hadPreYawnJaw = this.preOcclusionBuffer.some(
          (h) => h.jawOpen > HAND_THRESHOLDS.probableYawnJawPrecursor,
        );
        const jawRising =
          this.preOcclusionBuffer.length >= 2 &&
          this.preOcclusionBuffer[this.preOcclusionBuffer.length - 1]!.jawOpen -
            this.preOcclusionBuffer[0]!.jawOpen >
            0.06;
        const hasPrecursor = hadPreYawnJaw || jawRising;

        const openness = input.opennessRatio ?? 1;
        const eyesNarrowing = openness >= 0.5 && openness <= 0.82;
        const headPitchedBack = input.pitchDeg < -4;
        const hasClue = eyesNarrowing || headPitchedBack;

        if (hasPrecursor) {
          mouthOcclusionClass = 'YAWN_PROBABLE';
          handYawnNextThresh = HAND_THRESHOLDS.probableYawnPrecursorConfirmSec;
          if (
            handYawnSec >= HAND_THRESHOLDS.probableYawnPrecursorConfirmSec &&
            !this.probableYawnFired
          ) {
            this.probableYawnFired = true;
            probableYawnTriggered = true;
            this.yawnTimestamps.push(timestampMs);
          }
        } else if (hasClue) {
          mouthOcclusionClass = 'YAWN_PROBABLE';
          handYawnNextThresh = HAND_THRESHOLDS.probableYawnClueConfirmSec;
          if (
            handYawnSec >= HAND_THRESHOLDS.probableYawnClueConfirmSec &&
            !this.probableYawnFired
          ) {
            this.probableYawnFired = true;
            probableYawnTriggered = true;
            this.yawnTimestamps.push(timestampMs);
          }
        } else {
          mouthOcclusionClass = 'MOUTH_COVERED';
        }
      }
    } else {
      this.mouthOccludedStartMs = null;
      this.probableYawnFired = false;
    }

    if (input.yawnDetecting) {
      this.currentYawnOpenSec += dtMs / 1000;
    } else {
      this.currentYawnOpenSec = 0;
    }

    // 9. Handle NO_FACE
    let noFaceSec = 0;
    const shouldTreatAsNoFace = !faceDetected && !input.eyesOccluded && !lookingAwayFaceLost;
    if (shouldTreatAsNoFace) {
      if (this.noFaceStartMs === null) {
        this.noFaceStartMs = timestampMs;
      }
      noFaceSec = Math.max(0, (timestampMs - this.noFaceStartMs) / 1000);
    } else {
      this.noFaceStartMs = null;
      this.noFaceChimeFired = false;
    }

    const noFaceThreshold = input.handNearFace
      ? Math.min(NO_FACE_THRESHOLDS_SEC.bannerAfter, HAND_THRESHOLDS.noFaceGraceSec)
      : NO_FACE_THRESHOLDS_SEC.bannerAfter;

    // 10. Determine candidate alert tier
    const eyeTiers = getScaledEyeClosureTiers(input.microsleepHoldSec);
    const effectiveEyeClosedSec = eyeClosureFrozenByYawn ? 0 : eyeClosureDurationSec;
    const parkingSilencesChime = Boolean(input.parkingMode);

    // Side/back urgent cap: never > Tier 2 in low-speed/parking;
    // when face lost while turned, cap at Tier 2 unless |lastKnownYaw| > 45° for >= tier3Urgent
    const sideUrgentAllowed =
      !lowSpeedRelaxed &&
      (!lookingAwayFaceLost || Math.abs(this.lastKnownYaw) > DISTRACTION_LIMITS_DEG.extremeLostYaw);

    let candidateAlert: DmsAlertDecision | null = null;

    if (eyesCoveredDurationSec >= EYES_COVERED_THRESHOLDS_SEC.tier3Urgent) {
      candidateAlert = {
        level: 'URGENT',
        message: 'Eyes covered — uncover eyes immediately!',
        source: `Eyes covered ${eyesCoveredDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs:
          (eyesCoveredDurationSec - EYES_COVERED_THRESHOLDS_SEC.tier3Urgent) * 1000,
        category: 'DROWSINESS',
      };
    } else if (effectiveEyeClosedSec >= eyeTiers.tier3Urgent) {
      candidateAlert = {
        level: 'URGENT',
        message: 'Wake up! Pull over safely immediately',
        source: `Microsleep ${eyeClosureDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs: (eyeClosureDurationSec - eyeTiers.tier3Urgent) * 1000,
        category: 'DROWSINESS',
      };
    } else if (downDurationSec >= distTimings.down.tier3Urgent && !lowSpeedRelaxed) {
      candidateAlert = {
        level: 'URGENT',
        message: 'Wake up! Eyes on the road immediately',
        source: `Down look ${downDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs: (downDurationSec - distTimings.down.tier3Urgent) * 1000,
        category: 'DISTRACTION',
      };
    } else if (sideUrgentAllowed && sideDurationSec >= distTimings.side.tier3Urgent) {
      candidateAlert = {
        level: 'URGENT',
        message: 'Wake up! Eyes on the road immediately',
        source: lookingAwayFaceLost
          ? `Looking far away (face lost) ${sideDurationSec.toFixed(1)} s`
          : `Side/back look ${sideDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs: (sideDurationSec - distTimings.side.tier3Urgent) * 1000,
        category: 'DISTRACTION',
      };
    } else if (eyesCoveredDurationSec >= EYES_COVERED_THRESHOLDS_SEC.tier2Voice) {
      candidateAlert = {
        level: 'VOICE',
        message: 'Keep your eyes uncovered and on the road',
        source: `Eyes covered ${eyesCoveredDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs:
          (eyesCoveredDurationSec - EYES_COVERED_THRESHOLDS_SEC.tier2Voice) * 1000,
        category: 'DROWSINESS',
      };
    } else if (effectiveEyeClosedSec >= eyeTiers.tier2Voice) {
      candidateAlert = {
        level: 'VOICE',
        message: 'Fatigue detected, consider a short break',
        source: `Eye closure ${eyeClosureDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs: (eyeClosureDurationSec - eyeTiers.tier2Voice) * 1000,
        category: 'DROWSINESS',
      };
    } else if (phoneCallDurationSec >= HAND_THRESHOLDS.phoneCallVoiceSec) {
      candidateAlert = {
        level: 'VOICE',
        message: 'Please avoid holding the phone while driving',
        source: `Phone call posture ${phoneCallDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs:
          (phoneCallDurationSec - HAND_THRESHOLDS.phoneCallVoiceSec) * 1000,
        category: 'DISTRACTION',
      };
    } else if (
      phoneUseSec >= distTimings.down.tier2Voice ||
      downDurationSec >= distTimings.down.tier2Voice
    ) {
      candidateAlert = {
        level: 'VOICE',
        message: 'Eyes on the road',
        source:
          phoneUseSec >= distTimings.down.tier2Voice
            ? `Phone use (hand + look-down) ${phoneUseSec.toFixed(1)} s`
            : `Down look ${downDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs:
          (Math.max(phoneUseSec, downDurationSec) - distTimings.down.tier2Voice) * 1000,
        category: 'DISTRACTION',
      };
    } else if (sideDurationSec >= distTimings.side.tier2Voice) {
      candidateAlert = {
        level: 'VOICE',
        message: 'Eyes on the road',
        source: lookingAwayFaceLost
          ? `Looking far away (face lost while turned) ${sideDurationSec.toFixed(1)} s`
          : `Side/back look ${sideDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs: (sideDurationSec - distTimings.side.tier2Voice) * 1000,
        category: 'DISTRACTION',
      };
    } else if (input.yawnTriggered) {
      candidateAlert = {
        level: 'VOICE',
        message: 'Fatigue detected, consider a short break',
        source: `Sustained yawn (>= ${YAWN_THRESHOLDS.minDurationSec} s)`,
        eventToAlertLatencyMs: 0,
        category: 'YAWN',
      };
    } else if (probableYawnTriggered) {
      candidateAlert = {
        level: 'VOICE',
        message: 'Fatigue detected, consider a short break',
        source: 'Probable yawn (hand over mouth) — Confidence: LOW/MEDIUM',
        eventToAlertLatencyMs: 0,
        category: 'YAWN',
      };
    } else if (eyesCoveredDurationSec >= EYES_COVERED_THRESHOLDS_SEC.tier1Chime) {
      candidateAlert = {
        level: 'CHIME',
        message: 'Eyes covered',
        source: `Eyes covered ${eyesCoveredDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs:
          (eyesCoveredDurationSec - EYES_COVERED_THRESHOLDS_SEC.tier1Chime) * 1000,
        category: 'DROWSINESS',
      };
    } else if (effectiveEyeClosedSec >= eyeTiers.tier1Chime) {
      candidateAlert = {
        level: 'CHIME',
        message: 'Extended eye closure detected',
        source: `Eye closure ${eyeClosureDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs: (eyeClosureDurationSec - eyeTiers.tier1Chime) * 1000,
        category: 'DROWSINESS',
      };
    } else if (phoneCallDurationSec >= HAND_THRESHOLDS.phoneCallHoldSec) {
      candidateAlert = {
        level: 'CHIME',
        message: 'Phone call posture',
        source: `Hand near ear/cheek ${phoneCallDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs: (phoneCallDurationSec - HAND_THRESHOLDS.phoneCallHoldSec) * 1000,
        category: 'DISTRACTION',
      };
    } else if (
      !parkingSilencesChime &&
      (phoneUseSec >= distTimings.down.tier1Chime || downDurationSec >= distTimings.down.tier1Chime)
    ) {
      candidateAlert = {
        level: 'CHIME',
        message: 'Downward glance / phone look',
        source:
          phoneUseSec >= distTimings.down.tier1Chime
            ? `Phone use (hand + look-down) ${phoneUseSec.toFixed(1)} s`
            : `Down look ${downDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs:
          (Math.max(phoneUseSec, downDurationSec) - distTimings.down.tier1Chime) * 1000,
        category: 'DISTRACTION',
      };
    } else if (!parkingSilencesChime && sideDurationSec >= distTimings.side.tier1Chime) {
      candidateAlert = {
        level: 'CHIME',
        message: 'Extended side/back look',
        source: lookingAwayFaceLost
          ? `Looking far away (face lost while turned) ${sideDurationSec.toFixed(1)} s`
          : `Side/back look ${sideDurationSec.toFixed(1)} s`,
        eventToAlertLatencyMs: (sideDurationSec - distTimings.side.tier1Chime) * 1000,
        category: 'DISTRACTION',
      };
    } else if (
      shouldTreatAsNoFace &&
      !input.handNearFace &&
      noFaceSec >= NO_FACE_THRESHOLDS_SEC.chimeAfter &&
      !this.noFaceChimeFired
    ) {
      this.noFaceChimeFired = true;
      candidateAlert = {
        level: 'CHIME',
        message: 'Driver not detected — check cabin camera',
        source: `No face for ${noFaceSec.toFixed(1)} s`,
        eventToAlertLatencyMs: Math.max(1, (noFaceSec - NO_FACE_THRESHOLDS_SEC.chimeAfter) * 1000),
        category: 'NO_FACE',
      };
    }

    // 11. Cooldown & Escalation
    let alertToFire: DmsAlertDecision | null = null;
    let shouldClearAlert = false;
    let blockedCooldownSec: number | null = null;

    if (candidateAlert) {
      this.normalSinceMs = null;
      const lvl = candidateAlert.level;
      const elapsedSinceSame = timestampMs - this.lastAlertTime[lvl];
      const higherThanActive =
        this.activeTier !== null && TIER_RANK[lvl] > TIER_RANK[this.activeTier];

      if (higherThanActive || elapsedSinceSame >= COOLDOWN_MS[lvl]) {
        this.lastAlertTime[lvl] = timestampMs;
        this.activeTier = lvl;
        alertToFire = candidateAlert;
        this.pushTraceDecision(`FIRED: ${lvl} (${candidateAlert.message})`, timestampMs);
      } else {
        blockedCooldownSec = (COOLDOWN_MS[lvl] - elapsedSinceSame) / 1000;
      }
    } else {
      if (this.normalSinceMs === null) {
        this.normalSinceMs = timestampMs;
      } else if (timestampMs - this.normalSinceMs >= ESCALATION_RESET_NORMAL_MS) {
        if (this.activeTier !== null) {
          shouldClearAlert = true;
        }
        this.activeTier = null;
      }
    }

    // 12. DriverState with hysteresis
    let rawTargetState: DriverState = 'ALERT';

    if (shouldTreatAsNoFace && noFaceSec >= noFaceThreshold) {
      rawTargetState = 'NO_FACE';
      this.currentState = 'NO_FACE';
    } else {
      const distractionActive =
        sideDurationSec >= distTimings.side.tier1Chime ||
        downDurationSec >= distTimings.down.tier1Chime ||
        phoneCallDurationSec >= HAND_THRESHOLDS.phoneCallHoldSec;
      const drowsyActive =
        input.perclosPercent > PERCLOS_THRESHOLDS.drowsyPercent ||
        effectiveEyeClosedSec >= eyeTiers.tier2Voice ||
        eyesCoveredDurationSec >= EYES_COVERED_THRESHOLDS_SEC.tier2Voice;
      const fatiguedActive =
        input.perclosPercent >= PERCLOS_THRESHOLDS.fatiguedPercent ||
        this.yawnTimestamps.length >= YAWN_THRESHOLDS.fatiguedMinCount ||
        this.eyeRubTimestamps.length >= EYES_COVERED_THRESHOLDS_SEC.rubFatiguedCount ||
        effectiveEyeClosedSec >= eyeTiers.tier1Chime ||
        eyesCoveredDurationSec >= EYES_COVERED_THRESHOLDS_SEC.tier1Chime;

      if (distractionActive) rawTargetState = 'DISTRACTED';
      else if (drowsyActive) rawTargetState = 'DROWSY';
      else if (fatiguedActive) rawTargetState = 'FATIGUED';
      else rawTargetState = 'ALERT';

      if (this.currentState === 'NO_FACE') {
        this.currentState = rawTargetState;
        this.downgradeCandidate = null;
        this.downgradeSinceMs = null;
      } else if (STATE_SEVERITY_RANK[rawTargetState] >= STATE_SEVERITY_RANK[this.currentState]) {
        this.currentState = rawTargetState;
        this.downgradeCandidate = null;
        this.downgradeSinceMs = null;
      } else {
        if (this.downgradeCandidate !== rawTargetState) {
          this.downgradeCandidate = rawTargetState;
          this.downgradeSinceMs = timestampMs;
        } else if (
          this.downgradeSinceMs !== null &&
          timestampMs - this.downgradeSinceMs >= HYSTERESIS_DOWNGRADE_MS
        ) {
          this.currentState = rawTargetState;
          this.downgradeCandidate = null;
          this.downgradeSinceMs = null;
        }
      }
    }

    // 13. Build Alert Decision Trace
    const nextThreshold = (val: number, tiers: number[]) =>
      tiers.find((t) => val < t) ?? tiers[tiers.length - 1] ?? null;

    const statusFor = (
      active: boolean,
      timer: number,
      nextT: number | null,
      overrideBlock?: string,
    ): string => {
      if (overrideBlock) return overrideBlock;
      if (alertToFire && timer >= (nextT ?? 0) && active) return `FIRED: ${alertToFire.level}`;
      if (blockedCooldownSec !== null && active) {
        return `BLOCKED: cooldown ${blockedCooldownSec.toFixed(1)} s`;
      }
      if (active && nextT !== null) return `Waiting: ${timer.toFixed(1)}/${nextT.toFixed(1)} s`;
      return 'Idle';
    };

    const trace: AlertDecisionTrace = {
      detectors: [
        {
          name: 'Eye closure',
          value: `closed=${String(input.eyeClosed)}`,
          timerSec: eyeClosureDurationSec,
          nextThresholdSec: nextThreshold(eyeClosureDurationSec, [
            eyeTiers.tier1Chime,
            eyeTiers.tier2Voice,
            eyeTiers.tier3Urgent,
          ]),
          statusReason: statusFor(
            input.eyeClosed,
            eyeClosureDurationSec,
            nextThreshold(eyeClosureDurationSec, [
              eyeTiers.tier1Chime,
              eyeTiers.tier2Voice,
              eyeTiers.tier3Urgent,
            ]),
            eyeClosureFrozenByYawn ? 'BLOCKED: frozen (yawn grace)' : undefined,
          ),
        },
        {
          name: 'Eyes covered',
          value: `occluded=${String(Boolean(input.eyesOccluded))}`,
          timerSec: eyesCoveredDurationSec,
          nextThresholdSec: nextThreshold(eyesCoveredDurationSec, [
            EYES_COVERED_THRESHOLDS_SEC.tier1Chime,
            EYES_COVERED_THRESHOLDS_SEC.tier2Voice,
            EYES_COVERED_THRESHOLDS_SEC.tier3Urgent,
          ]),
          statusReason: statusFor(
            Boolean(input.eyesOccluded),
            eyesCoveredDurationSec,
            nextThreshold(eyesCoveredDurationSec, [
              EYES_COVERED_THRESHOLDS_SEC.tier1Chime,
              EYES_COVERED_THRESHOLDS_SEC.tier2Voice,
              EYES_COVERED_THRESHOLDS_SEC.tier3Urgent,
            ]),
          ),
        },
        {
          name: 'Yawn',
          value: `jaw=${(input.jawOpen ?? 0).toFixed(2)}`,
          timerSec: this.currentYawnOpenSec,
          nextThresholdSec: YAWN_THRESHOLDS.minDurationSec,
          statusReason: statusFor(
            Boolean(input.yawnDetecting || input.yawnTriggered),
            this.currentYawnOpenSec,
            YAWN_THRESHOLDS.minDurationSec,
          ),
        },
        {
          name: 'Hand-yawn',
          value: mouthOcclusionClass,
          timerSec: handYawnSec,
          nextThresholdSec: handYawnNextThresh,
          statusReason:
            mouthOcclusionClass === 'COUGH'
              ? 'BLOCKED: classified as COUGH'
              : mouthOcclusionClass === 'MOUTH_COVERED'
                ? 'Info: Mouth covered (no clue)'
                : statusFor(Boolean(input.mouthOccluded), handYawnSec, handYawnNextThresh),
        },
        {
          name: 'Distraction',
          value: `side=${sideDurationSec.toFixed(1)}s down=${downDurationSec.toFixed(1)}s`,
          timerSec: distractionDurationSec,
          nextThresholdSec:
            downDurationSec >= sideDurationSec
              ? nextThreshold(downDurationSec, [
                  distTimings.down.tier1Chime,
                  distTimings.down.tier2Voice,
                  distTimings.down.tier3Urgent,
                ])
              : nextThreshold(sideDurationSec, [
                  distTimings.side.tier1Chime,
                  distTimings.side.tier2Voice,
                  distTimings.side.tier3Urgent,
                ]),
          statusReason: statusFor(
            distractionDurationSec > 0,
            distractionDurationSec,
            downDurationSec >= sideDurationSec
              ? distTimings.down.tier1Chime
              : distTimings.side.tier1Chime,
          ),
        },
        {
          name: 'Phone call',
          value: `ear=${String(Boolean(input.handNearEar))}`,
          timerSec: phoneCallDurationSec,
          nextThresholdSec: nextThreshold(phoneCallDurationSec, [
            HAND_THRESHOLDS.phoneCallHoldSec,
            HAND_THRESHOLDS.phoneCallVoiceSec,
          ]),
          statusReason: statusFor(
            Boolean(input.handNearEar),
            phoneCallDurationSec,
            nextThreshold(phoneCallDurationSec, [
              HAND_THRESHOLDS.phoneCallHoldSec,
              HAND_THRESHOLDS.phoneCallVoiceSec,
            ]),
          ),
        },
        {
          name: 'Phone use',
          value: `lowHand=${String(Boolean(input.handInLowerFrame))}`,
          timerSec: phoneUseSec,
          nextThresholdSec: nextThreshold(phoneUseSec, [
            distTimings.down.tier1Chime,
            distTimings.down.tier2Voice,
          ]),
          statusReason: statusFor(
            phoneUseSec > 0,
            phoneUseSec,
            nextThreshold(phoneUseSec, [distTimings.down.tier1Chime, distTimings.down.tier2Voice]),
          ),
        },
      ],
      recentDecisions: [...this.recentDecisions],
      faceFound: faceDetected,
      timeSinceLastFaceSec,
      lastKnownYawDeg: this.lastKnownYaw,
      lastKnownPitchDeg: this.lastKnownPitch,
      lastFrameGapMs: this.lastFrameGapMs,
      lastAdjustingGlassesDebug: this.lastAdjustingGlassesDebug,
    };

    return {
      driverState: this.currentState,
      eyeClosureDurationSec,
      eyesCoveredDurationSec,
      distractionDurationSec,
      phoneCallDurationSec,
      noFaceDurationSec: noFaceSec,
      recentYawnsCount: this.yawnTimestamps.length,
      eyeRubsCount: this.eyeRubTimestamps.length,
      lookingAwayFaceLost,
      lowSpeedRelaxed,
      mouthOcclusionClass,
      eyeClosureFrozenByYawn,
      alertToFire,
      infoEvents,
      shouldClearAlert,
      suppressions,
      trace,
    };
  }

  reset(): void {
    this.currentState = 'NO_FACE';
    this.downgradeCandidate = null;
    this.downgradeSinceMs = null;
    this.lastTimestampMs = null;
    this.lastFaceSeenMs = null;
    this.noFaceStartMs = null;
    this.noFaceChimeFired = false;
    this.lastKnownYaw = 0;
    this.prevLastKnownYaw = 0;
    this.lastKnownPitch = 0;
    this.faceLostDistractionStartMs = null;
    this.lookingAwayLogged = false;
    this.prevEyeClosed = false;
    this.eyeClosedStartMs = null;
    this.eyesCoveredStartMs = null;
    this.eyeRubTimestamps = [];
    this.yawnTimestamps = [];
    this.preOcclusionBuffer = [];
    this.yawnFreezeUntilMs = -Infinity;
    this.yawOutCandidateStartMs = null;
    this.yawOutActiveStartMs = null;
    this.pitchDownCandidateStartMs = null;
    this.pitchDownActiveStartMs = null;
    this.mouthOccludedStartMs = null;
    this.probableYawnFired = false;
    this.handNearEarStartMs = null;
    this.confirmedGlassesHandStartMs = null;
    this.lastAdjustingGlassesSuppressedMs = -Infinity;
    this.lastAdjustingGlassesDebug = 'None';
    this.phoneUseStartMs = null;
    this.lastAlertTime = { CHIME: -Infinity, VOICE: -Infinity, URGENT: -Infinity };
    this.activeTier = null;
    this.normalSinceMs = null;
    this.recentDecisions = [];
    this.lastFrameGapMs = null;
  }
}
