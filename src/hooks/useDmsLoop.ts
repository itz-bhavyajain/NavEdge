import { useCallback, useEffect, useRef, useState } from 'react';
import type { FaceLandmarker, HandLandmarker } from '@mediapipe/tasks-vision';
import { useEdge } from '../state/EdgeContext';
import { eventBus } from '../state/eventBus';
import {
  computeSingleEyeEar,
  evaluateEyeClosureFusion,
  EyeClosureHysteresis,
} from '../vision/ear';
import { computeMar, YawnDetector } from '../vision/mar';
import { applyNeutralPose, getReliableHeadPose, type HeadPose } from '../vision/headPose';
import { PerclosWindow } from '../vision/perclos';
import { BlinkTracker } from '../vision/blink';
import { AsymmetricSmoother, MedianOf3Filter, MovingAverageFilter } from '../vision/filters';
import { sampleVideoEyeGlare } from '../vision/glare';
import {
  analyzeHandFaceSpatial,
  EyesOcclusionTracker,
  HandMotionTracker,
  HandTemporalHold,
  isFaceOffCenterOrCropped,
  MouthDisturbanceTracker,
  MouthOcclusionTracker,
  type Box,
} from '../vision/handAnalysis';
import { LEFT_EYE_EAR_INDICES, RIGHT_EYE_EAR_INDICES, type Point2D } from '../vision/landmarkIndices';
import {
  DmsStateMachine,
  type AlertDecisionTrace,
  type MouthOcclusionClass,
} from '../engine/stateMachine';
import { SuppressionLogger } from '../engine/suppression';
import { getAlertRecoveryDelta, getScoreDeltaForAlert } from '../engine/safetyScore';
import { YAWN_THRESHOLDS, HAND_THRESHOLDS } from '../engine/thresholds';
import { AlertEngine } from '../audio/AlertEngine';
import { speechEngine, type VoicePlaybackStatus } from '../audio/speech';
import { drawDmsOverlay } from '../components/dms/OverlayCanvas';
import type { DriverState } from '../types/edge';
import {
  applyPersonalPoseProfile,
  createEmptyPoseProfile,
  matchesTrainedHandYawn,
  matchesTrainedPhoneOnEar,
  type AppliedPoseThresholds,
  type PersonalPoseProfile,
  type PoseFeatureVector,
} from '../vision/poseProfile';
import {
  createDefaultVisionQuality,
  LandmarkStabilityTracker,
  sampleFrameAndRegionQuality,
  type VisionQualityReport,
} from '../vision/imageQuality';
import {
  computeEnhancementParams,
  EnhancementHysteresis,
  renderEnhancedOffscreenFrame,
} from '../vision/lowLightEnhance';
import { renderStressDegradedFrame } from '../vision/lightingStress';
import { DegradationLadder, type MonitoringLevel } from '../engine/degradationLadder';
import {
  AdaptiveEarBaseline,
  deriveEyewearType,
  loadConditionProfiles,
  makeConditionKey,
  saveConditionProfiles,
  selectConditionProfile,
  type ConditionKey,
  type ConditionProfileStore,
} from '../vision/conditionProfiles';

export interface PerformanceProfile {
  faceMs: number;
  handMs: number;
  audioMs: number;
  overlayMs: number;
  glareMs: number;
  enhanceMs: number;
  reactSyncMs: number;
  totalFrameMs: number;
  realFps: number;
  bottleneckVerdict: string;
}

export interface LiveTelemetrySnapshot {
  leftEar: number;
  rightEar: number;
  rawLeftEar: number;
  rawRightEar: number;
  avgEar: number;
  opennessRatio: number;
  eyeBlinkLeft: number;
  eyeBlinkRight: number;
  blinkBlendshape: number;
  glareDetected: boolean;
  sunglassesDetected: boolean;
  landmarksUnreliable: boolean;
  mar: number;
  jawOpen: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  perclosPercent: number;
  eyeClosureSec: number;
  eyesCoveredSec: number;
  distractionSec: number;
  downwardLookSec: number;
  phoneCallSec: number;
  phoneUseSec: number;
  blinksPerMin: number;
  totalBlinks: number;
  eyeRubsCount: number;
  latencyMs: number;
  handLatencyMs: number;
  fps: number;
  lowFpsWarning: boolean;
  faceDetected: boolean;
  faceOffCenter: boolean;
  handDetected: boolean;
  handNearFace: boolean;
  eyesOccluded: boolean;
  mouthOccluded: boolean;
  lookingAwayFaceLost: boolean;
  lowSpeedRelaxed: boolean;
  mouthOcclusionClass: MouthOcclusionClass;
  eyeClosed: boolean;
  isYawning: boolean;
  yawnDetecting: boolean;
  yawnProgress: number;
  yawnOpenSec: number;
  eyeClosureFrozenByYawn: boolean;
  voiceStatus: VoicePlaybackStatus;
  voiceDetail: string;
  voiceStartLatencyMs: number | null;
  perf: PerformanceProfile;
  trace: AlertDecisionTrace;
  visionQuality: VisionQualityReport;
  monitoringLevel: MonitoringLevel;
  enhancementActive: boolean;
  activeConditionKey: ConditionKey;
  needsConditionCalibration: boolean;
  adaptiveEarBaseline: number;
  poorQualityBanner: string | null;
  stressStats: {
    faceFoundRate: number;
    meanEarNoise: number;
    blendshapeAgreement: number;
    avgLatencyMs: number;
  };
}

export interface BackupSignalInput {
  active: boolean;
  faceDetected: boolean;
  avgEar: number;
  blinkBlendshape: number;
  mar: number;
  jawOpen: number;
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
  eyesOccluded?: boolean;
  mouthOccluded?: boolean;
  handDetected?: boolean;
  handNearEar?: boolean;
  coughActive?: boolean;
}

export interface SparklineSample {
  t: number;
  ear: number;
  yaw: number;
  perclos: number;
  opennessRatio: number;
}

export type EyeWizardStep = 'idle' | 'open' | 'blink' | 'closed';
export type MouthWizardStep = 'idle' | 'neutral' | 'yawn';

const EMPTY_TRACE: AlertDecisionTrace = {
  detectors: [],
  recentDecisions: [],
  faceFound: false,
  timeSinceLastFaceSec: 0,
  lastKnownYawDeg: 0,
  lastKnownPitchDeg: 0,
  lastFrameGapMs: null,
  lastAdjustingGlassesDebug: 'None',
};

const EMPTY_PERF: PerformanceProfile = {
  faceMs: 0,
  handMs: 0,
  audioMs: 0,
  overlayMs: 0,
  glareMs: 0,
  enhanceMs: 0,
  reactSyncMs: 0,
  totalFrameMs: 0,
  realFps: 0,
  bottleneckVerdict: 'Idle',
};

const INITIAL_TELEMETRY: LiveTelemetrySnapshot = {
  leftEar: 0,
  rightEar: 0,
  rawLeftEar: 0,
  rawRightEar: 0,
  avgEar: 0,
  opennessRatio: 1,
  eyeBlinkLeft: 0,
  eyeBlinkRight: 0,
  blinkBlendshape: 0,
  glareDetected: false,
  sunglassesDetected: false,
  landmarksUnreliable: false,
  mar: 0,
  jawOpen: 0,
  yawDeg: 0,
  pitchDeg: 0,
  rollDeg: 0,
  perclosPercent: 0,
  eyeClosureSec: 0,
  eyesCoveredSec: 0,
  distractionSec: 0,
  downwardLookSec: 0,
  phoneCallSec: 0,
  phoneUseSec: 0,
  blinksPerMin: 0,
  totalBlinks: 0,
  eyeRubsCount: 0,
  latencyMs: 0,
  handLatencyMs: 0,
  fps: 0,
  lowFpsWarning: false,
  faceDetected: false,
  faceOffCenter: false,
  handDetected: false,
  handNearFace: false,
  eyesOccluded: false,
  mouthOccluded: false,
  lookingAwayFaceLost: false,
  lowSpeedRelaxed: false,
  mouthOcclusionClass: 'NONE',
  eyeClosed: false,
  isYawning: false,
  yawnDetecting: false,
  yawnProgress: 0,
  yawnOpenSec: 0,
  eyeClosureFrozenByYawn: false,
  voiceStatus: 'IDLE',
  voiceDetail: 'Ready',
  voiceStartLatencyMs: null,
  perf: EMPTY_PERF,
  trace: EMPTY_TRACE,
  visionQuality: createDefaultVisionQuality(),
  monitoringLevel: 'FULL',
  enhancementActive: false,
  activeConditionKey: 'BRIGHT__NONE',
  needsConditionCalibration: false,
  adaptiveEarBaseline: 0.28,
  poorQualityBanner: null,
  stressStats: {
    faceFoundRate: 100,
    meanEarNoise: 0,
    blendshapeAgreement: 100,
    avgLatencyMs: 0,
  },
};

interface UseDmsLoopParams {
  started: boolean;
  videoRef: React.RefObject<HTMLVideoElement>;
  overlayCanvasRef: React.RefObject<HTMLCanvasElement>;
  landmarkerRef: React.RefObject<FaceLandmarker>;
  handLandmarkerRef: React.RefObject<HandLandmarker>;
  backupSignalRef: React.RefObject<BackupSignalInput>;
  coughActiveNow: boolean;
  audioLatencyMs: number;
  poseProfile?: PersonalPoseProfile;
  onDarkModeChange?: (isDark: boolean) => void;
  onBenchmarkSample?: (sample: {
    timestampMs: number;
    ear: number;
    mar: number;
    yaw: number;
    pitch: number;
    latencyMs: number;
    driverState: DriverState;
  }) => void;
}

function median(arr: number[]): number {
  if (arr.length === 0) return 0;
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

export function useDmsLoop({
  started,
  videoRef,
  overlayCanvasRef,
  landmarkerRef,
  handLandmarkerRef,
  backupSignalRef,
  coughActiveNow,
  audioLatencyMs,
  poseProfile,
  onDarkModeChange,
  onBenchmarkSample,
}: UseDmsLoopParams) {
  const { state, dispatch } = useEdge();
  const settingsRef = useRef(state.settings);
  settingsRef.current = state.settings;
  const vehicleRef = useRef(state.vehicle);
  vehicleRef.current = state.vehicle;
  const poseProfileRef = useRef(poseProfile);
  poseProfileRef.current = poseProfile;
  const appliedPoseRef = useRef<AppliedPoseThresholds>(
    applyPersonalPoseProfile(poseProfile ?? createEmptyPoseProfile()),
  );
  const coughActiveRef = useRef(coughActiveNow);
  coughActiveRef.current = coughActiveNow;
  const audioLatencyRef = useRef(audioLatencyMs);
  audioLatencyRef.current = audioLatencyMs;

  const [hud, setHud] = useState<LiveTelemetrySnapshot>(INITIAL_TELEMETRY);
  const sparklineRef = useRef<SparklineSample[]>([]);
  const latestFeatureRef = useRef<{ faceDetected: boolean; vector: PoseFeatureVector }>({
    faceDetected: false,
    vector: {
      earL: 0,
      earR: 0,
      earAvg: 0,
      blinkL: 0,
      blinkR: 0,
      mar: 0,
      jawOpen: 0,
      yaw: 0,
      pitch: 0,
      handDetected: 0,
      handMouthOverlap: 0,
      handEarOverlap: 0,
      handEyeOverlap: 0,
    },
  });

  const [eyeWizardStep, setEyeWizardStep] = useState<EyeWizardStep>('idle');
  const [eyeCalWarning, setEyeCalWarning] = useState<string | null>(null);
  const eyeWizardStepRef = useRef<EyeWizardStep>('idle');
  const eyeWizardEndRef = useRef(0);
  const eyeOpenLRef = useRef<number[]>([]);
  const eyeOpenRRef = useRef<number[]>([]);
  const eyeClosedLRef = useRef<number[]>([]);
  const eyeClosedRRef = useRef<number[]>([]);
  const wizardBlinkCountRef = useRef(0);

  const [mouthWizardStep, setMouthWizardStep] = useState<MouthWizardStep>('idle');
  const mouthWizardStepRef = useRef<MouthWizardStep>('idle');
  const mouthWizardEndRef = useRef(0);
  const mouthNeutralMarRef = useRef<number[]>([]);
  const mouthWideMarRef = useRef<number[]>([]);

  const [poseCalibrating, setPoseCalibrating] = useState(false);
  const poseCalSamplesRef = useRef<HeadPose[]>([]);
  const poseCalEndRef = useRef<number>(0);
  const neutralPoseRef = useRef<HeadPose>({ yaw: 0, pitch: 0, roll: 0 });

  useEffect(() => {
    if (!poseProfile) return;
    const applied = applyPersonalPoseProfile(poseProfile);
    appliedPoseRef.current = applied;
    if (poseProfile.posture.neutralPose) {
      neutralPoseRef.current = {
        yaw: applied.neutralYaw,
        pitch: applied.neutralPitch,
        roll: 0,
      };
    }
  }, [poseProfile]);

  // Engine & filter instances
  const smRef = useRef(new DmsStateMachine());
  const perclosRef = useRef(new PerclosWindow(30_000));
  const blinkRef = useRef(new BlinkTracker(80, 400));
  const yawnRef = useRef(
    new YawnDetector(YAWN_THRESHOLDS.minDurationSec * 1000, YAWN_THRESHOLDS.talkingWindowMs),
  );
  const suppLoggerRef = useRef(new SuppressionLogger());
  const earMedianRef = useRef(new MedianOf3Filter());
  const earAsymRef = useRef(new AsymmetricSmoother());
  const eyeHystRef = useRef(new EyeClosureHysteresis());
  const marSmoothRef = useRef(new MovingAverageFilter());
  const jawSmoothRef = useRef(new MovingAverageFilter());
  const handHoldRef = useRef(new HandTemporalHold());
  const handMotionRef = useRef(new HandMotionTracker());
  const mouthDisturbRef = useRef(new MouthDisturbanceTracker());
  const mouthOccRef = useRef(new MouthOcclusionTracker());
  const eyesOccRef = useRef(new EyesOcclusionTracker());
  const prevRawEarRef = useRef<number | null>(null);
  const lastHandLatencyMsRef = useRef(0);
  const lastGlareMsRef = useRef(0);
  const lastGlareDetectedRef = useRef(false);
  const lastLowLightRef = useRef(false);
  const lastSunglassesDetectedRef = useRef(false);
  const lastReactSyncMsRef = useRef(0);
  const lastFaceBoxRef = useRef<{ box: Box; seenMs: number } | null>(null);
  const lowFpsLoggedRef = useRef(false);

  const startGuidedEyeCalibration = useCallback(() => {
    setEyeCalWarning(null);
    eyeOpenLRef.current = [];
    eyeOpenRRef.current = [];
    eyeClosedLRef.current = [];
    eyeClosedRRef.current = [];
    wizardBlinkCountRef.current = 0;
    eyeWizardStepRef.current = 'open';
    eyeWizardEndRef.current = performance.now() + 3000;
    setEyeWizardStep('open');
  }, []);

  const startGuidedMouthCalibration = useCallback(() => {
    mouthNeutralMarRef.current = [];
    mouthWideMarRef.current = [];
    mouthWizardStepRef.current = 'neutral';
    mouthWizardEndRef.current = performance.now() + 2000;
    setMouthWizardStep('neutral');
  }, []);

  const startPoseCalibration = useCallback(() => {
    poseCalSamplesRef.current = [];
    poseCalEndRef.current = performance.now() + 3000;
    setPoseCalibrating(true);
  }, []);

  const onDarkModeChangeRef = useRef(onDarkModeChange);
  onDarkModeChangeRef.current = onDarkModeChange;
  const stabilityRef = useRef(new LandmarkStabilityTracker());
  const enhanceHystRef = useRef(new EnhancementHysteresis(2000));
  const degradationRef = useRef(new DegradationLadder(1200));
  const adaptiveBaseRef = useRef(new AdaptiveEarBaseline(state.settings.leftEarBaseline));
  const conditionStoreRef = useRef<ConditionProfileStore>(loadConditionProfiles());
  const activeConditionKeyRef = useRef<ConditionKey>('BRIGHT__NONE');
  const needsCondCalRef = useRef<boolean>(false);
  const visionQualityRef = useRef<VisionQualityReport>(createDefaultVisionQuality());
  const lastQualityMsRef = useRef<number>(-Infinity);
  const lastEnhanceMsRef = useRef<number>(0);
  const lastLandmarksRef = useRef<Point2D[]>([]);
  const faceLostStartMsRef = useRef<number | null>(null);
  const poorBannerRef = useRef<string | null>(null);
  const stressFaceWindowRef = useRef<number[]>([]);
  const stressAgreeWindowRef = useRef<number[]>([]);
  const stressEarJitterRef = useRef<number[]>([]);
  const prevRawEarForStressRef = useRef<number | null>(null);
  const onBenchmarkSampleRef = useRef(onBenchmarkSample);
  onBenchmarkSampleRef.current = onBenchmarkSample;

  useEffect(() => {
    if (!started) return;

    let rafId = 0;
    let lastVideoTime = -1;
    let lastBackupTick = 0;
    let lastHudSyncMs = 0;
    let lastScoreRecoveryMs = performance.now();
    let prevDriverState: DriverState = 'NO_FACE';
    let framesProcessed = 0;

    const latencyWindow: number[] = [];
    const frameTimes2s: number[] = []; // smoothed over 2 seconds

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) return;

      const frameStartMs = performance.now();
      const settings = settingsRef.current;
      const vehicle = vehicleRef.current;
      const isBackup = settings.backupMode || backupSignalRef.current?.active;

      let faceDetected = false;
      let faceOffCenter = false;
      let rawLeftEar = 0;
      let rawRightEar = 0;
      let smoothedEar = 0;
      let opennessRatio = 1;
      let eyeBlinkLeft = 0;
      let eyeBlinkRight = 0;
      let eyeLookDownAvg = 0;
      let blinkBlendshape = 0;
      let glareDetected = lastGlareDetectedRef.current;
      let sunglassesDetected = lastSunglassesDetectedRef.current;
      let landmarksUnreliable = false;
      let eyeClosed = false;
      let mar = 0;
      let jawOpen = 0;
      let mouthOpen = false;
      let rawPose: HeadPose = { yaw: 0, pitch: 0, roll: 0 };
      let inferenceLatencyMs = 0;
      let overlayMs = 0;
      let landmarksForOverlay: Point2D[] | null = null;
      let handsForOverlay: Point2D[][] = [];

      let handDetected = false;
      let handScore = 0;
      let handMoving = false;
      let eyeOverlapRatio = 0;
      let eyesOccluded = false;
      let mouthOccluded = false;
      let handNearFace = false;
      let handNearEar = false;
      let handNearEye = false;
      let handInLowerFrame = false;

      // Smoothed real FPS over 2 s window
      while (frameTimes2s.length > 0 && frameTimes2s[0]! < nowMs - 2000) {
        frameTimes2s.shift();
      }
      const realFps = Math.round(frameTimes2s.length / 2);

      if (isBackup) {
        if (nowMs - lastBackupTick < 33) return;
        lastBackupTick = nowMs;

        const sig = backupSignalRef.current;
        if (sig) {
          faceDetected = sig.faceDetected;
          rawPose = { yaw: sig.yawDeg, pitch: sig.pitchDeg, roll: sig.rollDeg };
          handDetected = Boolean(sig.handDetected);
          handScore = handDetected ? 0.9 : 0;
          handMoving = handDetected;
          eyesOccluded = Boolean(sig.eyesOccluded);
          mouthOccluded = Boolean(sig.mouthOccluded);
          handNearEar = Boolean(sig.handNearEar);
          handNearFace = handDetected || eyesOccluded || mouthOccluded;

          if (sig.faceDetected) {
            rawLeftEar = sig.avgEar;
            rawRightEar = sig.avgEar;
            smoothedEar = sig.avgEar;
            blinkBlendshape = sig.blinkBlendshape;
            eyeBlinkLeft = sig.blinkBlendshape;
            eyeBlinkRight = sig.blinkBlendshape;

            const fusion = evaluateEyeClosureFusion({
              leftEar: rawLeftEar,
              rightEar: rawRightEar,
              smoothedAvgEar: smoothedEar,
              eyeBlinkLeft,
              eyeBlinkRight,
              options: {
                opennessRatioThreshold: settings.opennessRatioThreshold,
                leftBaseline: settings.leftEarBaseline,
                rightBaseline: settings.rightEarBaseline,
                fusionMode: settings.fusionMode,
              },
            });
            opennessRatio = fusion.opennessRatio;
            eyeClosed = eyeHystRef.current.update(
              fusion.eyeClosed,
              opennessRatio,
              settings.opennessRatioThreshold,
              settings.fusionMode,
              nowMs,
            );

            mar = sig.mar;
            jawOpen = sig.jawOpen;
            mouthOpen =
              jawOpen > appliedPoseRef.current.jawOpenTrigger || mar > settings.marThreshold;
          }
        }
      } else {
        const video = videoRef.current;
        const landmarker = landmarkerRef.current;
        if (!video || !landmarker || video.readyState < 2) return;
        if (video.currentTime === lastVideoTime) return;
        lastVideoTime = video.currentTime;

        const srcW = video.videoWidth || 640;
        const srcH = video.videoHeight || 480;

        // Part 5: Software Lighting Stress Test degradation (in-RAM offscreen canvas)
        const stressCanvas = renderStressDegradedFrame(
          video,
          srcW,
          srcH,
          {
            mode: settings.lightingStressMode ?? 'NORMAL',
            eyewearGlareOverlay: Boolean(settings.lightingStressGlare),
            seed: 1337 + (framesProcessed % 97),
          },
          nowMs,
        );
        const rawInputSource: HTMLVideoElement | HTMLCanvasElement = stressCanvas ?? video;

        // Part 1: Image Quality Monitor every ~200 ms
        if (nowMs - lastQualityMsRef.current >= 200) {
          lastQualityMsRef.current = nowMs;
          const stab = stabilityRef.current.update(
            prevRawEarForStressRef.current ?? 0.28,
            0.05,
            lastLandmarksRef.current.length > 0,
          );
          visionQualityRef.current = sampleFrameAndRegionQuality(
            rawInputSource,
            lastLandmarksRef.current,
            stab,
            lastLandmarksRef.current.length > 0 ? 1 : 0.3,
            lastGlareDetectedRef.current,
          );
          onDarkModeChangeRef.current?.(visionQualityRef.current.lightLevel === 'DARK');
        }

        // Part 2: Adaptive Low-Light Enhancement (offscreen canvas, >= 2 s hysteresis)
        const vq = visionQualityRef.current;
        const enhMode = settings.enhancementMode ?? 'auto';
        const enhParams = computeEnhancementParams(
          vq.lightLevel,
          vq.frameStats.meanLuminance,
          vq.frameStats.contrast,
          enhMode,
        );
        const enhActive = enhanceHystRef.current.update(enhParams.active, nowMs, enhMode);
        let modelInput: HTMLVideoElement | HTMLCanvasElement = rawInputSource;
        if (enhActive) {
          const et0 = performance.now();
          const enhanced = renderEnhancedOffscreenFrame(
            rawInputSource,
            rawInputSource instanceof HTMLVideoElement ? srcW : rawInputSource.width,
            rawInputSource instanceof HTMLVideoElement ? srcH : rawInputSource.height,
            { ...enhParams, active: true },
          );
          lastEnhanceMsRef.current = performance.now() - et0;
          if (enhanced) modelInput = enhanced;
        } else {
          lastEnhanceMsRef.current = 0;
        }

        const t0 = performance.now();
        const result = landmarker.detectForVideo(modelInput, t0);
        const t1 = performance.now();
        inferenceLatencyMs = t1 - t0;

        latencyWindow.push(inferenceLatencyMs);
        if (latencyWindow.length > 60) latencyWindow.shift();

        const aspectRatio =
          video.videoWidth > 0 && video.videoHeight > 0
            ? video.videoWidth / video.videoHeight
            : 16 / 9;

        const faceLandmarks = result.faceLandmarks?.[0];
        lastLandmarksRef.current = faceLandmarks ? (faceLandmarks as Point2D[]) : [];
        const mouthDisturbed = mouthDisturbRef.current.update(faceLandmarks ?? null);

        // Adaptive HandLandmarker schedule:
        // Every frame if totalFrameMs < 30ms & realFps >= 20, every 2nd normally, every 3rd if realFps < 15,
        // PLUS immediate run when mouth/eye landmarks become unstable!
        const handLandmarker = handLandmarkerRef.current;
        const prevTotalMs = inferenceLatencyMs + lastHandLatencyMsRef.current;
        const handStride = realFps > 0 && realFps < 15 ? 3 : prevTotalMs < 30 ? 1 : 2;
        const unstableTrigger = mouthDisturbed || (prevRawEarRef.current === null && framesProcessed > 5);
        const runHandThisFrame =
          handLandmarker && (framesProcessed % handStride === 0 || unstableTrigger);

        let rawHands: Point2D[][] = [];
        let rawHandScore = 0;
        if (runHandThisFrame) {
          const ht0 = performance.now();
          const handRes = handLandmarker.detectForVideo(modelInput, ht0);
          lastHandLatencyMsRef.current = performance.now() - ht0;
          rawHands = (handRes.landmarks ?? []) as Point2D[][];
          const scores = (handRes.handedness ?? []).map((h) => h[0]?.score ?? 0);
          rawHandScore = scores.length > 0 ? Math.max(...scores) : 0;
        }

        const holdMs =
          realFps > 0 && realFps < 20
            ? HAND_THRESHOLDS.temporalHoldLowFpsMs
            : HAND_THRESHOLDS.temporalHoldMs;
        const held = handHoldRef.current.update(rawHands, nowMs, rawHandScore, holdMs);
        handsForOverlay = held.hands;
        handScore = held.score;
        handMoving = handMotionRef.current.update(held.hands, nowMs);

        const validLastBox =
          lastFaceBoxRef.current &&
          nowMs - lastFaceBoxRef.current.seenMs <= HAND_THRESHOLDS.lastFaceBoxMaxAgeMs
            ? lastFaceBoxRef.current.box
            : null;

        const spatial = analyzeHandFaceSpatial(faceLandmarks ?? null, held.hands, validLastBox);
        if (spatial.faceBox) {
          lastFaceBoxRef.current = { box: spatial.faceBox, seenMs: nowMs };
          faceOffCenter = isFaceOffCenterOrCropped(spatial.faceBox);
        }

        handDetected = spatial.handDetected;
        handNearFace = spatial.handNearFace;
        handNearEar = spatial.handNearEarRaw;
        handNearEye = spatial.handNearEyeRaw;
        eyeOverlapRatio = spatial.eyeOverlapRatio;
        handInLowerFrame = spatial.handInLowerFrame;

        mouthOccluded = mouthOccRef.current.update(
          spatial.handOverMouthRaw,
          handNearFace && mouthDisturbed,
          nowMs,
        );

        if (faceLandmarks && faceLandmarks.length > 0) {
          faceDetected = true;
          landmarksForOverlay = faceLandmarks;

          const categories = result.faceBlendshapes?.[0]?.categories ?? [];
          const getBlend = (name: string) =>
            categories.find((c) => c.categoryName === name)?.score ?? 0;

          eyeBlinkLeft = getBlend('eyeBlinkLeft');
          eyeBlinkRight = getBlend('eyeBlinkRight');
          eyeLookDownAvg = (getBlend('eyeLookDownLeft') + getBlend('eyeLookDownRight')) / 2;
          const rawJawOpen = getBlend('jawOpen');

          rawLeftEar = computeSingleEyeEar(faceLandmarks, LEFT_EYE_EAR_INDICES, aspectRatio);
          rawRightEar = computeSingleEyeEar(faceLandmarks, RIGHT_EYE_EAR_INDICES, aspectRatio);
          const rawAvgEar = (rawLeftEar + rawRightEar) / 2;

          const earForSmooth = settings.spectaclesCompensation
            ? earMedianRef.current.update(rawAvgEar)
            : rawAvgEar;
          smoothedEar = earAsymRef.current.update(earForSmooth, 0.75, 0.4);

          if (framesProcessed % 10 === 0) {
            const gt0 = performance.now();
            const eyeSample = sampleVideoEyeGlare(video, faceLandmarks);
            lastGlareMsRef.current = performance.now() - gt0;
            lastGlareDetectedRef.current = settings.spectaclesCompensation && eyeSample.glareDetected;
            lastLowLightRef.current = eyeSample.meanLuminance < 105;
            lastSunglassesDetectedRef.current = eyeSample.darkEyesDetected;
            glareDetected = lastGlareDetectedRef.current;
            sunglassesDetected = lastSunglassesDetectedRef.current;
          }

          const fusion = evaluateEyeClosureFusion({
            leftEar: rawLeftEar,
            rightEar: rawRightEar,
            smoothedAvgEar: smoothedEar,
            eyeBlinkLeft,
            eyeBlinkRight,
            options: {
              opennessRatioThreshold: settings.opennessRatioThreshold,
              leftBaseline: settings.leftEarBaseline,
              rightBaseline: settings.rightEarBaseline,
              fusionMode: settings.fusionMode,
              glareDetected,
              lowLightOrGlasses: settings.spectaclesCompensation || lastLowLightRef.current,
              prevRawAvgEar: prevRawEarRef.current,
            },
          });

          prevRawEarRef.current = rawAvgEar;
          opennessRatio = fusion.opennessRatio;
          blinkBlendshape = fusion.blinkBlendshape;
          landmarksUnreliable = fusion.landmarksUnreliable;

          eyeClosed = eyeHystRef.current.update(
            fusion.eyeClosed,
            opennessRatio,
            settings.opennessRatioThreshold,
            settings.fusionMode,
            nowMs,
          );

          eyesOccluded = eyesOccRef.current.update(
            spatial.handNearEyeRaw && handScore >= HAND_THRESHOLDS.adjustingGlassesMinHandScore,
            landmarksUnreliable && spatial.handNearFace,
            nowMs,
          );

          const rawMar = computeMar(faceLandmarks, aspectRatio);
          mar = marSmoothRef.current.update(rawMar, 3);
          jawOpen = jawSmoothRef.current.update(rawJawOpen, 3);
          mouthOpen =
            !mouthOccluded &&
            (jawOpen > appliedPoseRef.current.jawOpenTrigger || mar > settings.marThreshold);

          const mat = result.facialTransformationMatrixes?.[0]?.data;
          rawPose = getReliableHeadPose(mat, faceLandmarks);
        } else {
          prevRawEarRef.current = null;
          eyesOccluded = eyesOccRef.current.update(
            spatial.handNearEyeRaw && handScore >= HAND_THRESHOLDS.adjustingGlassesMinHandScore,
            false,
            nowMs,
          );
        }
      }

      frameTimes2s.push(nowMs);
      const fps = Math.max(1, Math.round(frameTimes2s.length / 2));
      framesProcessed += 1;

      const lowFpsWarning = !isBackup && framesProcessed > 30 && fps < 15;
      if (lowFpsWarning && !lowFpsLoggedRef.current) {
        lowFpsLoggedRef.current = true;
        dispatch({
          type: 'PUSH_EVENT',
          payload: {
            module: 'SYSTEM',
            severity: 'INFO',
            title: `Low FPS (${fps}) — auto-reducing hand-model frequency`,
            detail: 'Switched HandLandmarker to every 3rd frame to protect FaceLandmarker rate',
            latencyMs: null,
            suppressedByFilter: false,
          },
        });
      } else if (!lowFpsWarning) {
        lowFpsLoggedRef.current = false;
      }

      // Guided Eye Calibration Wizard
      if (eyeWizardStepRef.current !== 'idle') {
        const step = eyeWizardStepRef.current;
        if (step === 'open') {
          if (faceDetected && rawLeftEar > 0.1) {
            eyeOpenLRef.current.push(rawLeftEar);
            eyeOpenRRef.current.push(rawRightEar);
          }
          if (nowMs >= eyeWizardEndRef.current) {
            eyeWizardStepRef.current = 'blink';
            eyeWizardEndRef.current = nowMs + 3500;
            wizardBlinkCountRef.current = 0;
            setEyeWizardStep('blink');
          }
        } else if (step === 'blink') {
          if (nowMs >= eyeWizardEndRef.current) {
            eyeWizardStepRef.current = 'closed';
            eyeWizardEndRef.current = nowMs + 2000;
            setEyeWizardStep('closed');
          }
        } else if (step === 'closed') {
          if (faceDetected && rawLeftEar > 0.02) {
            eyeClosedLRef.current.push(rawLeftEar);
            eyeClosedRRef.current.push(rawRightEar);
          }
          if (nowMs >= eyeWizardEndRef.current) {
            eyeWizardStepRef.current = 'idle';
            setEyeWizardStep('idle');
            const openL = median(eyeOpenLRef.current);
            const openR = median(eyeOpenRRef.current);
            const closedL = median(eyeClosedLRef.current);
            const closedR = median(eyeClosedRRef.current);

            if (openL > 0.1 && openR > 0.1) {
              const openAvg = (openL + openR) / 2;
              const closedAvg = (closedL + closedR) / 2;
              const closedRatio = closedAvg / openAvg;

              if (1 - closedRatio < 0.12) {
                setEyeCalWarning('Low contrast — try adjusting lighting or glasses angle');
              }

              const ratioThresh = Number(
                Math.max(0.45, Math.min(0.78, closedRatio + 0.4 * (1 - closedRatio))).toFixed(2),
              );

              const condKey = makeConditionKey(
                visionQualityRef.current.lightLevel,
                deriveEyewearType(settings.spectaclesCompensation, sunglassesDetected),
              );
              conditionStoreRef.current[condKey] = {
                key: condKey,
                leftEarBaseline: Number(openL.toFixed(3)),
                rightEarBaseline: Number(openR.toFixed(3)),
                opennessRatioThreshold: ratioThresh,
                marThreshold: settings.marThreshold,
                neutralYawDeg: neutralPoseRef.current.yaw,
                neutralPitchDeg: neutralPoseRef.current.pitch,
                neutralRollDeg: neutralPoseRef.current.roll,
                updatedAt: Date.now(),
              };
              saveConditionProfiles(conditionStoreRef.current);
              adaptiveBaseRef.current.setCalibratedBaseline(openAvg);
              needsCondCalRef.current = false;

              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: {
                  leftEarBaseline: Number(openL.toFixed(3)),
                  rightEarBaseline: Number(openR.toFixed(3)),
                  opennessRatioThreshold: ratioThresh,
                },
              });
              dispatch({
                type: 'PUSH_EVENT',
                payload: {
                  module: 'DMS',
                  severity: 'INFO',
                  title: 'Guided Eye Calibration complete',
                  detail: `Open ${openAvg.toFixed(3)}, Closed ${closedAvg.toFixed(3)} -> ratio threshold ${ratioThresh.toFixed(2)}`,
                  latencyMs: null,
                  suppressedByFilter: false,
                },
              });
            }
          }
        }
      }

      // Guided Mouth Calibration Wizard
      if (mouthWizardStepRef.current !== 'idle') {
        if (mouthWizardStepRef.current === 'neutral') {
          if (faceDetected && mar > 0.02) mouthNeutralMarRef.current.push(mar);
          if (nowMs >= mouthWizardEndRef.current) {
            mouthWizardStepRef.current = 'yawn';
            mouthWizardEndRef.current = nowMs + 2000;
            setMouthWizardStep('yawn');
          }
        } else if (mouthWizardStepRef.current === 'yawn') {
          if (faceDetected && mar > 0.05) mouthWideMarRef.current.push(mar);
          if (nowMs >= mouthWizardEndRef.current) {
            mouthWizardStepRef.current = 'idle';
            setMouthWizardStep('idle');
            const neutralMed = median(mouthNeutralMarRef.current);
            const wideMed = median(mouthWideMarRef.current);
            if (wideMed > neutralMed + 0.08) {
              const newMarThresh = Number(
                Math.max(0.35, Math.min(0.75, neutralMed + 0.55 * (wideMed - neutralMed))).toFixed(2),
              );
              dispatch({ type: 'UPDATE_SETTINGS', payload: { marThreshold: newMarThresh } });
              dispatch({
                type: 'PUSH_EVENT',
                payload: {
                  module: 'DMS',
                  severity: 'INFO',
                  title: 'Guided Mouth Calibration complete',
                  detail: `Neutral MAR ${neutralMed.toFixed(2)}, Wide ${wideMed.toFixed(2)} -> threshold ${newMarThresh}`,
                  latencyMs: null,
                  suppressedByFilter: false,
                },
              });
            }
          }
        }
      }

      // Neutral Pose Calibration
      if (poseCalEndRef.current > 0) {
        if (nowMs < poseCalEndRef.current) {
          if (faceDetected) poseCalSamplesRef.current.push(rawPose);
        } else {
          const samples = poseCalSamplesRef.current;
          poseCalEndRef.current = 0;
          setPoseCalibrating(false);
          if (samples.length >= 5) {
            const avgYaw = samples.reduce((s, p) => s + p.yaw, 0) / samples.length;
            const avgPitch = samples.reduce((s, p) => s + p.pitch, 0) / samples.length;
            const avgRoll = samples.reduce((s, p) => s + p.roll, 0) / samples.length;
            neutralPoseRef.current = { yaw: avgYaw, pitch: avgPitch, roll: avgRoll };
            dispatch({
              type: 'PUSH_EVENT',
              payload: {
                module: 'DMS',
                severity: 'INFO',
                title: 'Neutral head pose calibrated',
                detail: `Offset yaw ${avgYaw.toFixed(1)}°, pitch ${avgPitch.toFixed(1)}°`,
                latencyMs: null,
                suppressedByFilter: false,
              },
            });
          }
        }
      }

      const relPose = applyNeutralPose(rawPose, neutralPoseRef.current);

      // Update latest numerical feature vector in RAM for Pose Training Studio (zero allocations)
      const fv = latestFeatureRef.current.vector;
      latestFeatureRef.current.faceDetected = faceDetected;
      fv.earL = rawLeftEar;
      fv.earR = rawRightEar;
      fv.earAvg = (rawLeftEar + rawRightEar) / 2;
      fv.blinkL = eyeBlinkLeft;
      fv.blinkR = eyeBlinkRight;
      fv.mar = mar;
      fv.jawOpen = jawOpen;
      fv.yaw = relPose.yaw;
      fv.pitch = relPose.pitch;
      fv.handDetected = handDetected ? 1 : 0;
      fv.handMouthOverlap = mouthOccluded ? 1 : 0;
      fv.handEarOverlap = handNearEar ? 1 : 0;
      fv.handEyeOverlap = handNearEye ? 1 : 0;

      const perclosPercent = faceDetected
        ? perclosRef.current.push(nowMs, eyeClosed)
        : perclosRef.current.compute(nowMs);
      const blinkStats = blinkRef.current.update(faceDetected && eyeClosed, nowMs);
      if (blinkStats.justCompletedBlink && eyeWizardStepRef.current === 'blink') {
        wizardBlinkCountRef.current += 1;
      }

      const yawnRes = yawnRef.current.update(faceDetected && mouthOpen, nowMs);

      // Part 3 & 4: Degradation Ladder, Condition Profile switching, and Slow Baseline Adaptation
      if (faceDetected) {
        faceLostStartMsRef.current = null;
        if (prevRawEarForStressRef.current !== null) {
          stressEarJitterRef.current.push(Math.abs(rawLeftEar - prevRawEarForStressRef.current));
          if (stressEarJitterRef.current.length > 40) stressEarJitterRef.current.shift();
        }
        prevRawEarForStressRef.current = rawLeftEar;
      } else if (faceLostStartMsRef.current === null) {
        faceLostStartMsRef.current = nowMs;
      }
      const faceLostDurationSec =
        faceLostStartMsRef.current !== null ? (nowMs - faceLostStartMsRef.current) / 1000 : 0;

      const vqNow = visionQualityRef.current;
      const condKey = makeConditionKey(
        vqNow.lightLevel,
        deriveEyewearType(settings.spectaclesCompensation, sunglassesDetected),
      );
      if (condKey !== activeConditionKeyRef.current) {
        activeConditionKeyRef.current = condKey;
        const sel = selectConditionProfile(conditionStoreRef.current, condKey);
        needsCondCalRef.current = sel.needsCalibrationPrompt;
        if (sel.profile) {
          adaptiveBaseRef.current.setCalibratedBaseline(
            (sel.profile.leftEarBaseline + sel.profile.rightEarBaseline) / 2,
          );
          dispatch({
            type: 'UPDATE_SETTINGS',
            payload: {
              leftEarBaseline: sel.profile.leftEarBaseline,
              rightEarBaseline: sel.profile.rightEarBaseline,
              opennessRatioThreshold: sel.profile.opennessRatioThreshold,
              marThreshold: sel.profile.marThreshold,
            },
          });
        }
      }

      const earClosedCue = opennessRatio < settings.opennessRatioThreshold;
      const blendClosedCue = blinkBlendshape > 0.35;
      const eyeCueDisagreement = faceDetected && earClosedCue !== blendClosedCue;
      stressFaceWindowRef.current.push(faceDetected ? 1 : 0);
      if (stressFaceWindowRef.current.length > 60) stressFaceWindowRef.current.shift();
      if (faceDetected) {
        stressAgreeWindowRef.current.push(eyeCueDisagreement ? 0 : 1);
        if (stressAgreeWindowRef.current.length > 60) stressAgreeWindowRef.current.shift();
      }

      const degradation = degradationRef.current.update({
        nowMs,
        faceDetected,
        faceLostDurationSec,
        qualityLabel: vqNow.qualityLabel,
        eyeRegionQuality: vqNow.eyeRegionQuality,
        mouthRegionQuality: vqNow.mouthRegionQuality,
        landmarkStability: vqNow.landmarkStability,
        glareOnLenses: glareDetected || vqNow.glareOnLenses,
        eyeCueDisagreement,
      });

      if (degradation.transitioned) {
        dispatch({
          type: 'PUSH_EVENT',
          payload: {
            module: 'DMS',
            severity: 'INFO',
            title: `Monitoring level: ${degradation.level}`,
            detail: `Vision quality ${vqNow.qualityLabel} (${vqNow.reason})`,
            latencyMs: null,
            suppressedByFilter: false,
          },
        });
      }

      if (degradation.firePoorQualityAdvisory && degradation.advisoryMessage) {
        poorBannerRef.current = degradation.advisoryMessage;
        AlertEngine.triggerAlert('CHIME', degradation.advisoryMessage, false, settings.masterVolume);
        dispatch({
          type: 'PUSH_EVENT',
          payload: {
            module: 'DMS',
            severity: 'INFO',
            title: degradation.advisoryMessage,
            detail: 'Poor image quality >= 10 s (3 min advisory cooldown)',
            latencyMs: null,
            suppressedByFilter: false,
          },
        });
      } else if (vqNow.qualityLabel !== 'Poor') {
        poorBannerRef.current = null;
      }

      // Slow baseline adaptation while eyes are confidently open (freezes during suspected drowsiness/yawn)
      const confidentlyOpen =
        faceDetected && !eyeClosed && blinkBlendshape < 0.2 && !yawnRes.isYawning && !handNearFace;
      const freezeAdapt =
        eyeClosed || yawnRes.isYawning || handNearFace || prevDriverState !== 'ALERT';
      adaptiveBaseRef.current.update({
        nowMs,
        rawEar: (rawLeftEar + rawRightEar) / 2,
        confidentlyOpen,
        freezeAdaptation: freezeAdapt,
      });

      const yawnWithEnoughCues = degradation.requireTwoYawnCues
        ? yawnRes.yawnTriggered && (mar > settings.marThreshold || relPose.pitch < -2 || mouthOccluded)
        : yawnRes.yawnTriggered;

      const coughActive = Boolean(
        coughActiveRef.current || (isBackup && backupSignalRef.current?.coughActive),
      );

      const trainedHandYawnMatch = poseProfileRef.current
        ? matchesTrainedHandYawn(poseProfileRef.current, latestFeatureRef.current.vector)
        : false;
      const trainedPhoneEarMatch = poseProfileRef.current
        ? matchesTrainedPhoneOnEar(poseProfileRef.current, latestFeatureRef.current.vector)
        : false;
      const customDownPitchDeg =
        appliedPoseRef.current.phoneDownPitch !== undefined
          ? Math.max(7, Math.min(18, appliedPoseRef.current.phoneDownPitch * 0.75))
          : undefined;

      const smOut = smRef.current.update({
        timestampMs: nowMs,
        faceDetected,
        eyeClosed: degradation.requireBothEyeCues ? earClosedCue && blendClosedCue : eyeClosed,
        opennessRatio,
        yawDeg: relPose.yaw,
        pitchDeg: relPose.pitch,
        eyeLookDownAvg,
        perclosPercent,
        jawOpen,
        mar,
        yawnDetecting: yawnRes.isDetecting,
        yawnTriggered: yawnWithEnoughCues,
        yawnRejectedAsTalking: yawnRes.rejectedAsTalking,
        microsleepHoldSec: settings.microsleepHoldSec,
        distractionSensitivity: settings.distractionSensitivity,
        speedKmh: vehicle.speedKmh,
        parkingMode: vehicle.parkingMode,
        gear: vehicle.gear,
        customDownPitchDeg,
        eyesOccluded,
        mouthOccluded,
        trainedHandYawnMatch,
        handNearFace,
        handNearEar: handNearEar || trainedPhoneEarMatch,
        handNearEye,
        handScore,
        handMoving,
        eyeOverlapRatio,
        handInLowerFrame,
        coughActive,
        eyeHoldMultiplier: degradation.eyeHoldMultiplier,
        allowEyeUrgent: degradation.allowEyeUrgent,
        allowEyeAlerts: degradation.allowEyeAlerts,
        allowYawnAlerts: degradation.allowYawnAlerts,
      });

      const ovStart = performance.now();
      const canvas = overlayCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (!isBackup) {
            drawDmsOverlay(ctx, canvas.width, canvas.height, {
              landmarks: settings.showLandmarks ? (landmarksForOverlay ?? []) : [],
              hands: settings.showLandmarks ? handsForOverlay : [],
              eyeClosed,
              isYawning: yawnRes.isYawning,
              yawDeg: relPose.yaw,
              pitchDeg: relPose.pitch,
              mirrored: true,
              showFramingGuide: true,
              faceOffCenter,
            });
          }
        }
      }
      overlayMs = performance.now() - ovStart;

      if (smOut.driverState !== prevDriverState) {
        eventBus.emit('dms:state-change', {
          from: prevDriverState,
          to: smOut.driverState,
          timestamp: Date.now(),
        });
        prevDriverState = smOut.driverState;
        dispatch({ type: 'SET_DRIVER_STATE', payload: smOut.driverState });
      }

      if (yawnRes.yawnTriggered) {
        eventBus.emit('dms:yawn', { durationSec: yawnRes.openDurationSec, timestamp: Date.now() });
      }

      for (const info of smOut.infoEvents) {
        dispatch({
          type: 'PUSH_EVENT',
          payload: {
            module: 'DMS',
            severity: 'INFO',
            title: info.title,
            detail: info.detail,
            latencyMs: isBackup ? null : Number(inferenceLatencyMs.toFixed(1)),
            suppressedByFilter: false,
          },
        });
      }

      for (const sup of smOut.suppressions) {
        dispatch({ type: 'INCREMENT_SUPPRESSION', payload: sup.cause });
        if (suppLoggerRef.current.shouldLog(sup.cause, nowMs)) {
          dispatch({
            type: 'PUSH_EVENT',
            payload: {
              module: 'DMS',
              severity: 'SUPPRESSED',
              title: sup.title,
              detail: sup.detail,
              latencyMs: isBackup ? null : Number(inferenceLatencyMs.toFixed(1)),
              suppressedByFilter: true,
            },
          });
        }
      }

      if (smOut.alertToFire) {
        const alert = smOut.alertToFire;
        const totalLatency = isBackup
          ? null
          : Number((inferenceLatencyMs + alert.eventToAlertLatencyMs).toFixed(1));

        AlertEngine.triggerAlert(
          alert.level,
          alert.message,
          settings.voiceAlertsOn,
          settings.masterVolume,
        );

        const activePayload = {
          level: alert.level,
          message: alert.message,
          source: alert.source,
          timestamp: Date.now(),
        };
        dispatch({ type: 'SET_ALERT', payload: activePayload });
        dispatch({ type: 'INCREMENT_ALERT_METRIC', payload: alert.category });
        eventBus.emit('dms:alert', activePayload);

        dispatch({
          type: 'PUSH_EVENT',
          payload: {
            module: 'DMS',
            severity: alert.level,
            title: alert.message,
            detail: alert.source,
            latencyMs: totalLatency,
            suppressedByFilter: false,
          },
        });

        const scoreDelta = getScoreDeltaForAlert(alert.level, false);
        if (scoreDelta !== 0) {
          dispatch({ type: 'ADJUST_SCORE', payload: scoreDelta });
        }
      } else if (smOut.shouldClearAlert) {
        AlertEngine.clearUrgent();
        dispatch({ type: 'CLEAR_ALERT' });
      }

      const totalFrameMs = performance.now() - frameStartMs;

      if (nowMs - lastHudSyncMs >= 100) {
        const syncStart = performance.now();
        lastHudSyncMs = nowMs;

        sparklineRef.current.push({
          t: nowMs,
          ear: smoothedEar,
          yaw: relPose.yaw,
          perclos: perclosPercent,
          opennessRatio,
        });
        const sparkCutoff = nowMs - 60_000;
        while (sparklineRef.current.length > 0 && sparklineRef.current[0]!.t < sparkCutoff) {
          sparklineRef.current.shift();
        }

        const avgLat =
          latencyWindow.length > 0
            ? latencyWindow.reduce((a, b) => a + b, 0) / latencyWindow.length
            : 0;
        const sortedLat = [...latencyWindow].sort((a, b) => a - b);
        const p95Lat =
          sortedLat.length > 0
            ? sortedLat[Math.min(sortedLat.length - 1, Math.floor(sortedLat.length * 0.95))]!
            : 0;

        const vState = speechEngine.getStatus();

        const costs = [
          { name: 'face model', ms: inferenceLatencyMs },
          { name: 'hand model', ms: lastHandLatencyMsRef.current },
          { name: 'overlay', ms: overlayMs },
          { name: 'glare check', ms: lastGlareMsRef.current },
          { name: 'enhance', ms: lastEnhanceMsRef.current },
        ];
        const maxStage = costs.reduce((a, b) => (b.ms > a.ms ? b : a), costs[0]!);
        const bottleneckVerdict = isBackup
          ? 'Backup Mode (simulated)'
          : totalFrameMs > 40
            ? `Bottleneck: ${maxStage.name} ${maxStage.ms.toFixed(1)} ms`
            : `Healthy: ${totalFrameMs.toFixed(1)} ms total`;

        setHud({
          leftEar: rawLeftEar,
          rightEar: rawRightEar,
          rawLeftEar,
          rawRightEar,
          avgEar: smoothedEar,
          opennessRatio,
          eyeBlinkLeft,
          eyeBlinkRight,
          blinkBlendshape,
          glareDetected,
          sunglassesDetected,
          landmarksUnreliable,
          mar,
          jawOpen,
          yawDeg: relPose.yaw,
          pitchDeg: relPose.pitch,
          rollDeg: relPose.roll,
          perclosPercent,
          eyeClosureSec: smOut.eyeClosureDurationSec,
          eyesCoveredSec: smOut.eyesCoveredDurationSec,
          distractionSec: smOut.distractionDurationSec,
          downwardLookSec: smOut.downwardLookDurationSec,
          phoneCallSec: smOut.phoneCallDurationSec,
          phoneUseSec: smOut.phoneUseDurationSec,
          blinksPerMin: blinkStats.blinksPerMin,
          totalBlinks: blinkStats.totalBlinks,
          eyeRubsCount: smOut.eyeRubsCount,
          latencyMs: inferenceLatencyMs,
          handLatencyMs: lastHandLatencyMsRef.current,
          fps,
          lowFpsWarning,
          faceDetected,
          faceOffCenter,
          handDetected,
          handNearFace,
          eyesOccluded,
          mouthOccluded,
          lookingAwayFaceLost: smOut.lookingAwayFaceLost,
          lowSpeedRelaxed: smOut.lowSpeedRelaxed,
          mouthOcclusionClass: smOut.mouthOcclusionClass,
          eyeClosed,
          isYawning: yawnRes.isYawning,
          yawnDetecting: yawnRes.isDetecting,
          yawnProgress: yawnRes.progress,
          yawnOpenSec: yawnRes.openDurationSec,
          eyeClosureFrozenByYawn: smOut.eyeClosureFrozenByYawn,
          voiceStatus: vState.status,
          voiceDetail: vState.detail,
          voiceStartLatencyMs: vState.lastStartLatencyMs,
          perf: {
            faceMs: Number(inferenceLatencyMs.toFixed(1)),
            handMs: Number(lastHandLatencyMsRef.current.toFixed(1)),
            audioMs: audioLatencyRef.current,
            overlayMs: Number(overlayMs.toFixed(1)),
            glareMs: Number(lastGlareMsRef.current.toFixed(1)),
            enhanceMs: Number(lastEnhanceMsRef.current.toFixed(1)),
            reactSyncMs: Number(lastReactSyncMsRef.current.toFixed(1)),
            totalFrameMs: Number(totalFrameMs.toFixed(1)),
            realFps: fps,
            bottleneckVerdict,
          },
          trace: smOut.trace,
          visionQuality: visionQualityRef.current,
          monitoringLevel: degradation.level,
          enhancementActive: enhanceHystRef.current.isActive(),
          activeConditionKey: activeConditionKeyRef.current,
          needsConditionCalibration: needsCondCalRef.current,
          adaptiveEarBaseline: adaptiveBaseRef.current.getBaseline(),
          poorQualityBanner:
            degradation.level === 'UNAVAILABLE'
              ? 'Driver monitoring limited — improve lighting'
              : poorBannerRef.current,
          stressStats: {
            faceFoundRate:
              stressFaceWindowRef.current.length > 0
                ? Math.round(
                    (stressFaceWindowRef.current.reduce((a, b) => a + b, 0) /
                      stressFaceWindowRef.current.length) *
                      100,
                  )
                : 100,
            meanEarNoise:
              stressEarJitterRef.current.length > 0
                ? Number(
                    (
                      stressEarJitterRef.current.reduce((a, b) => a + b, 0) /
                      stressEarJitterRef.current.length
                    ).toFixed(4),
                  )
                : 0,
            blendshapeAgreement:
              stressAgreeWindowRef.current.length > 0
                ? Math.round(
                    (stressAgreeWindowRef.current.reduce((a, b) => a + b, 0) /
                      stressAgreeWindowRef.current.length) *
                      100,
                  )
                : 100,
            avgLatencyMs: Number(avgLat.toFixed(1)),
          },
        });

        dispatch({
          type: 'UPDATE_METRICS',
          payload: {
            avgLatencyMs: isBackup ? 0 : Number(avgLat.toFixed(1)),
            p95LatencyMs: isBackup ? 0 : Number(p95Lat.toFixed(1)),
            fps: isBackup ? 30 : fps,
            framesProcessed,
          },
        });

        onBenchmarkSampleRef.current?.({
          timestampMs: Date.now(),
          ear: smoothedEar,
          mar,
          yaw: relPose.yaw,
          pitch: relPose.pitch,
          latencyMs: isBackup ? 0 : inferenceLatencyMs,
          driverState: smOut.driverState,
        });

        const recElapsed = (nowMs - lastScoreRecoveryMs) / 1000;
        if (recElapsed >= 1.0) {
          lastScoreRecoveryMs = nowMs;
          const rec = getAlertRecoveryDelta(smOut.driverState, recElapsed);
          if (rec > 0) {
            dispatch({ type: 'ADJUST_SCORE', payload: rec });
          }
        }
        lastReactSyncMsRef.current = performance.now() - syncStart;
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [
    started,
    videoRef,
    overlayCanvasRef,
    landmarkerRef,
    handLandmarkerRef,
    backupSignalRef,
    dispatch,
  ]);

  return {
    hud,
    sparklineRef,
    latestFeatureRef,
    eyeWizardStep,
    eyeCalWarning,
    mouthWizardStep,
    poseCalibrating,
    startGuidedEyeCalibration,
    startGuidedMouthCalibration,
    startPoseCalibration,
  };
}
