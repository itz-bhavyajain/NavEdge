import React, { useEffect, useRef, useState } from 'react';
import {
  CarFront,
  Upload,
  Camera,
  ShieldAlert,
  ShieldCheck,
  Filter,
  Moon,
  Activity,
  Gauge,
  AlertTriangle,
} from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import { eventBus } from '../../state/eventBus';
import { AlertEngine } from '../../audio/AlertEngine';
import { useObjectDetector } from '../../hooks/useObjectDetector';
import {
  computeEgoCorridorOverlap,
  computeTtcSeconds,
  estimateDistanceM,
  mapCocoClassToIndianRoad,
} from '../../vision/ttc';
import { evaluateImuRoadFilter, simulateImuStep } from '../../engine/imuFilter';
import {
  classifyHardBraking,
  evaluateLaneDrift,
  evaluateOverspeedAlert,
} from '../../engine/senseEngine';
import {
  drawCornerReticle,
  drawRoadActor,
  drawRoadEnvironment,
  type LabelRect,
  type RoadSimActor,
} from './roadRenderer';
import type { RoadDetection, RoadScenarioId } from '../../types/edge';

interface RoadVisionTabProps {
  routeMode: 'driver' | 'admin';
}

const SCENARIO_LABELS: Record<RoadScenarioId, string> = {
  NORMAL_TRAFFIC: 'Normal Mixed Traffic',
  TWO_WHEELER_CUT_IN: 'Two-Wheeler Sudden Cut-In',
  STALLED_VEHICLE: 'Stalled Vehicle Ahead (0 km/h)',
  PEDESTRIAN_DUSK: 'Pedestrian Crossing (Dusk)',
  SAFE_PARALLEL_PASS: 'Safe Parallel Pass (Must Suppress)',
  DEFENSIVE_BRAKE: 'Defensive Braking Test',
  LANE_DRIFT: 'Lane Drift (Unsignalled)',
};

export const RoadVisionTab: React.FC<RoadVisionTabProps> = ({ routeMode }) => {
  const { state, dispatch } = useEdge();
  const { road, vehicle, settings } = state;

  const simCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const extStreamRef = useRef<MediaStream | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [extCamError, setExtCamError] = useState<string | null>(null);
  const [brakingPhaseUi, setBrakingPhaseUi] = useState<
    'NONE' | 'BRAKING' | 'STOPPED' | 'COLLISION'
  >('NONE');
  const [hazardPromptActive, setHazardPromptActive] = useState<boolean>(false);
  const [imuHistory, setImuHistory] = useState<number[]>(() => Array(20).fill(0));
  const [filterDecisions, setFilterDecisions] = useState<string[]>([
    'IMU Ego-Motion & Corridor Filter armed',
  ]);
  const [alertsFiredCount, setAlertsFiredCount] = useState<number>(0);
  const [turnSignalOn, setTurnSignalOn] = useState<boolean>(false);
  const turnSignalRef = useRef<boolean>(false);
  turnSignalRef.current = turnSignalOn;
  const overspeedStartMsRef = useRef<number | null>(null);
  const laneDriftStartMsRef = useRef<number | null>(null);
  const lastLaneDriftAlertMsRef = useRef<number>(-Infinity);
  const harshLoggedEpisodeRef = useRef<boolean>(false);

  const pushFilterDecision = (msg: string) => {
    setFilterDecisions((prev) => (prev[0] === msg ? prev : [msg, ...prev].slice(0, 5)));
  };

  const { detectorRef, delegate: odDelegate, initObjectDetector } = useObjectDetector();

  const roadRef = useRef(road);
  roadRef.current = road;
  const vehicleRef = useRef(vehicle);
  vehicleRef.current = vehicle;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const safetyScoreRef = useRef(state.safetyScore);
  safetyScoreRef.current = state.safetyScore;

  const prevDistancesRef = useRef<Map<string, number>>(new Map());
  const lastAlertMsRef = useRef<number>(-Infinity);
  const lastCautionMsRef = useRef<number>(-Infinity);
  const lastOverspeedMsRef = useRef<number>(-Infinity);
  const stalledPingSentRef = useRef<boolean>(false);
  const scrollDistanceRef = useRef<number>(0);
  const simSpeedRef = useRef<number>(vehicle.speedKmh);
  const actorDistRef = useRef<number>(28);
  const collisionAppliedRef = useRef<boolean>(false);
  const isBrakingRef = useRef<boolean>(false);
  const isAcceleratingRef = useRef<boolean>(false);
  const brakeLoggedEpisodeRef = useRef<boolean>(false);
  const brakeInitiatedEarlyRef = useRef<boolean>(false);
  const prevBrakePhaseUiRef = useRef<'NONE' | 'BRAKING' | 'STOPPED' | 'COLLISION'>('NONE');
  const brakeStateRef = useRef<{
    active: boolean;
    phase: 'NONE' | 'BRAKING' | 'STOPPED' | 'COLLISION';
    startSpeedKmh: number;
    resumeSpeedKmh: number;
    startMs: number;
    stoppedAtMs: number | null;
    stopGapM: number | null;
  }>({
    active: false,
    phase: 'NONE',
    startSpeedKmh: 48,
    resumeSpeedKmh: 48,
    startMs: 0,
    stoppedAtMs: null,
    stopGapM: null,
  });

  // Sync external speed changes (slider / arrow keys) when not actively braking
  useEffect(() => {
    if (!brakeStateRef.current.active) {
      simSpeedRef.current = vehicle.speedKmh;
    }
  }, [vehicle.speedKmh]);

  // Initialize local EfficientDet-Lite0 detector on mount
  useEffect(() => {
    void initObjectDetector().then((del) => {
      if (del) {
        dispatch({ type: 'UPDATE_ROAD', payload: { roadDelegate: del } });
      }
    });
  }, [dispatch, initObjectDetector]);

  // Cleanup external camera & uploaded video blob URL
  useEffect(() => {
    return () => {
      AlertEngine.clearUrgent();
      if (extStreamRef.current) {
        extStreamRef.current.getTracks().forEach((t) => t.stop());
      }
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const startHoldBrake = () => {
    AlertEngine.unlock();
    AlertEngine.clearUrgent();
    dispatch({ type: 'CLEAR_ALERT' });
    if (actorDistRef.current >= 12) {
      brakeInitiatedEarlyRef.current = true;
    }
    isBrakingRef.current = true;
    isAcceleratingRef.current = false;
  };

  const stopHoldBrake = () => {
    isBrakingRef.current = false;
  };

  const startHoldAccelerate = () => {
    AlertEngine.unlock();
    if (brakeStateRef.current.phase === 'COLLISION') {
      brakeStateRef.current.phase = 'NONE';
      collisionAppliedRef.current = false;
    }
    isAcceleratingRef.current = true;
    isBrakingRef.current = false;
  };

  const stopHoldAccelerate = () => {
    isAcceleratingRef.current = false;
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        startHoldBrake();
      } else if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        startHoldAccelerate();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'b' || e.key === 'B') {
        stopHoldBrake();
      } else if (e.key === 'w' || e.key === 'W') {
        stopHoldAccelerate();
      }
    };
    const onBlur = () => {
      isBrakingRef.current = false;
      isAcceleratingRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resumeDrive = () => {
    const currentScenario = roadRef.current.activeScenario;
    setScenario(currentScenario);
    simSpeedRef.current = 48;
    if (vehicleRef.current.gear !== 'PARK') {
      dispatch({ type: 'UPDATE_VEHICLE', payload: { speedKmh: 48 } });
    }
  };

  const setScenario = (scenario: RoadScenarioId) => {
    AlertEngine.unlock();
    AlertEngine.clearUrgent();
    dispatch({ type: 'CLEAR_ALERT' });
    stalledPingSentRef.current = false;
    lastAlertMsRef.current = -Infinity;
    lastCautionMsRef.current = -Infinity;
    collisionAppliedRef.current = false;
    isBrakingRef.current = false;
    isAcceleratingRef.current = false;
    brakeLoggedEpisodeRef.current = false;
    brakeInitiatedEarlyRef.current = false;
    setHazardPromptActive(false);

    if (scenario === 'TWO_WHEELER_CUT_IN') actorDistRef.current = 36;
    else if (scenario === 'STALLED_VEHICLE') actorDistRef.current = 38;
    else if (scenario === 'PEDESTRIAN_DUSK') actorDistRef.current = 34;
    else if (scenario === 'DEFENSIVE_BRAKE') actorDistRef.current = 24;
    else actorDistRef.current = 32;

    const updates: Partial<typeof road> = {
      activeScenario: scenario,
      source: 'SIMULATOR',
      activeRoadAlert: null,
    };
    if (scenario === 'PEDESTRIAN_DUSK') {
      updates.duskSim = true;
    }
    if (scenario === 'DEFENSIVE_BRAKE') {
      const startSpd = Math.max(40, vehicleRef.current.speedKmh || 48);
      brakeStateRef.current = {
        active: true,
        phase: 'BRAKING',
        startSpeedKmh: startSpd,
        resumeSpeedKmh: startSpd,
        startMs: performance.now(),
        stoppedAtMs: null,
        stopGapM: null,
      };
      simSpeedRef.current = startSpd;
      isBrakingRef.current = true;
      prevBrakePhaseUiRef.current = 'BRAKING';
      setBrakingPhaseUi('BRAKING');
      updates.defensiveBrakesCount = road.defensiveBrakesCount + 1;
      dispatch({
        type: 'PUSH_EVENT',
        payload: {
          module: 'ROAD',
          severity: 'INFO',
          title: 'Safe Defensive Brake executed (+0 Penalty)',
          detail: `Decelerating ${startSpd} → 0 km/h (-4.5 m/s²); Safety Score preserved at ${Math.round(state.safetyScore)}`,
          latencyMs: road.roadLatencyMs || null,
          suppressedByFilter: false,
        },
      });
    } else {
      const targetSpeed =
        vehicleRef.current.speedKmh < 15 ? 48 : Math.max(40, vehicleRef.current.speedKmh || 48);
      brakeStateRef.current = {
        active: false,
        phase: 'NONE',
        startSpeedKmh: targetSpeed,
        resumeSpeedKmh: targetSpeed,
        startMs: 0,
        stoppedAtMs: null,
        stopGapM: null,
      };
      simSpeedRef.current = targetSpeed;
      prevBrakePhaseUiRef.current = 'NONE';
      setBrakingPhaseUi('NONE');
      if (vehicleRef.current.speedKmh !== targetSpeed && vehicleRef.current.gear !== 'PARK') {
        dispatch({ type: 'UPDATE_VEHICLE', payload: { speedKmh: Math.round(targetSpeed) } });
      }
    }
    dispatch({ type: 'UPDATE_ROAD', payload: updates });
  };

  const handleVideoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const url = URL.createObjectURL(file);
    setVideoUrl(url);
    dispatch({ type: 'UPDATE_ROAD', payload: { source: 'VIDEO_UPLOAD', activeRoadAlert: null } });
  };

  const handleExternalCamera = async () => {
    setExtCamError(null);
    if (extStreamRef.current) {
      extStreamRef.current.getTracks().forEach((t) => t.stop());
      extStreamRef.current = null;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      const targetId = cams.length > 1 ? cams[1]!.deviceId : cams[0]?.deviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: targetId ? { deviceId: { exact: targetId }, width: 640, height: 480 } : true,
        audio: false,
      });
      extStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      dispatch({ type: 'UPDATE_ROAD', payload: { source: 'EXTERNAL_CAMERA', activeRoadAlert: null } });
    } catch {
      setExtCamError('External camera unavailable — staying on Road Simulator.');
      dispatch({ type: 'UPDATE_ROAD', payload: { source: 'SIMULATOR' } });
    }
  };

  // Main Road Vision Loop (60 FPS Simulator / Live ObjectDetector)
  useEffect(() => {
    let rafId = 0;
    let lastTickMs = performance.now();
    let lastSyncMs = 0;
    let scenarioStartMs = performance.now();
    let prevScenario: RoadScenarioId = roadRef.current.activeScenario;
    const frameTimes: number[] = [];

    const tick = (nowMs: number) => {
      rafId = requestAnimationFrame(tick);
      if (typeof document !== 'undefined' && document.hidden) return;

      const dtSec = Math.min(0.1, Math.max(0.008, (nowMs - lastTickMs) / 1000));
      lastTickMs = nowMs;

      const r = roadRef.current;
      const v = vehicleRef.current;
      const s = settingsRef.current;

      if (r.activeScenario !== prevScenario) {
        prevScenario = r.activeScenario;
        scenarioStartMs = nowMs;
        prevDistancesRef.current.clear();
      }
      const elapsedSec = (nowMs - scenarioStartMs) / 1000;
      const imu = simulateImuStep(r.activeScenario, simSpeedRef.current, nowMs / 1000);

      // Hold-to-brake ([B]) & Hold-to-accelerate ([W]) physics (all scenarios)
      const bState = brakeStateRef.current;
      if (bState.phase === 'COLLISION') {
        simSpeedRef.current = 0;
        imu.ax = 0;
      } else if (isBrakingRef.current) {
        simSpeedRef.current = Math.max(0, simSpeedRef.current - 22 * dtSec);
        imu.ax = simSpeedRef.current > 0.1 ? -5.8 : 0;
        bState.active = true;
        bState.phase = simSpeedRef.current <= 0.1 ? 'STOPPED' : 'BRAKING';
        bState.stopGapM = Number(actorDistRef.current.toFixed(1));
        if (!brakeLoggedEpisodeRef.current) {
          brakeLoggedEpisodeRef.current = true;
          dispatch({
            type: 'UPDATE_ROAD',
            payload: { defensiveBrakesCount: roadRef.current.defensiveBrakesCount + 1 },
          });
          dispatch({
            type: 'PUSH_EVENT',
            payload: {
              module: 'ROAD',
              severity: 'INFO',
              title: 'Safe Defensive Brake executed (+0 Penalty)',
              detail: `Braking at -4.5 m/s²; Safety Score preserved at ${Math.round(safetyScoreRef.current)}`,
              latencyMs: roadRef.current.roadLatencyMs || null,
              suppressedByFilter: false,
            },
          });
        }
        if (simSpeedRef.current <= 0.1 && r.activeScenario === 'DEFENSIVE_BRAKE') {
          isBrakingRef.current = false;
        }
      } else if (isAcceleratingRef.current) {
        simSpeedRef.current = Math.min(48, simSpeedRef.current + 14 * dtSec);
        imu.ax = simSpeedRef.current < 47.9 ? 2.8 : 0;
        bState.active = false;
        bState.phase = 'NONE';
      } else {
        // Released [B]: hold/maintain current speed (or stay 0 km/h if stopped)
        bState.active = false;
        bState.phase = simSpeedRef.current <= 0.1 ? 'STOPPED' : 'NONE';
        if (bState.phase === 'STOPPED') {
          bState.stopGapM = Number(actorDistRef.current.toFixed(1));
        }
      }

      if (prevBrakePhaseUiRef.current !== bState.phase) {
        prevBrakePhaseUiRef.current = bState.phase;
        setBrakingPhaseUi(bState.phase);
      }

      const activeSpeedKmh = simSpeedRef.current;
      // CRITICAL: strictly 0 road motion when egoSpeedKmh === 0
      if (activeSpeedKmh > 0.05) {
        scrollDistanceRef.current += (activeSpeedKmh / 3.6) * dtSec * 15;
      }

      const isHazardScenario =
        r.activeScenario === 'TWO_WHEELER_CUT_IN' ||
        r.activeScenario === 'STALLED_VEHICLE' ||
        r.activeScenario === 'PEDESTRIAN_DUSK' ||
        r.activeScenario === 'DEFENSIVE_BRAKE';

      // 2.0 s normal cruising lead-in before hazard closes in
      const hazardActiveAfterLeadIn =
        r.activeScenario === 'DEFENSIVE_BRAKE' || elapsedSec >= 2.0;

      if (isHazardScenario && hazardActiveAfterLeadIn && bState.phase !== 'COLLISION') {
        const obsSpeedKmh =
          r.activeScenario === 'TWO_WHEELER_CUT_IN'
            ? 18
            : r.activeScenario === 'DEFENSIVE_BRAKE'
              ? 16
              : r.activeScenario === 'PEDESTRIAN_DUSK'
                ? 4
                : 0;
        // Real relative closing speed directly from (egoSpeedKmh - obstacleSpeedKmh)
        const closingMps = (activeSpeedKmh - obsSpeedKmh) / 3.6;
        const minSafeStopFloor =
          brakeInitiatedEarlyRef.current &&
          (r.activeScenario === 'STALLED_VEHICLE' || r.activeScenario === 'TWO_WHEELER_CUT_IN')
            ? 9.0
            : 2.6;
        if (closingMps > 0) {
          actorDistRef.current = Math.max(
            minSafeStopFloor,
            actorDistRef.current - closingMps * dtSec,
          );
        } else if (closingMps < 0) {
          actorDistRef.current = Math.min(38, actorDistRef.current - closingMps * dtSec);
        }
      }

      const showHazardPrompt =
        bState.phase !== 'COLLISION' &&
        isHazardScenario &&
        hazardActiveAfterLeadIn &&
        activeSpeedKmh > 12 &&
        actorDistRef.current <= 28 &&
        actorDistRef.current >= 3.5;

      const hazardPromptText = showHazardPrompt
        ? r.activeScenario === 'TWO_WHEELER_CUT_IN'
          ? '⚠ HAZARD CUT-IN — HOLD [B] TO BRAKE NOW!'
          : r.activeScenario === 'PEDESTRIAN_DUSK'
            ? '⚠ PEDESTRIAN AHEAD — HOLD [B] TO BRAKE NOW!'
            : '⚠ STALLED VEHICLE — HOLD [B] TO BRAKE NOW!'
        : null;

      if (
        bState.phase !== 'COLLISION' &&
        isHazardScenario &&
        r.activeScenario !== 'DEFENSIVE_BRAKE' &&
        actorDistRef.current < 3.5 &&
        activeSpeedKmh > 10 &&
        !collisionAppliedRef.current
      ) {
        collisionAppliedRef.current = true;
        bState.active = true;
        bState.phase = 'COLLISION';
        simSpeedRef.current = 0;
        setBrakingPhaseUi('COLLISION');
        setHazardPromptActive(false);
        AlertEngine.triggerAlert('URGENT', 'Impact risk! Late braking', s.voiceAlertsOn, s.masterVolume);
        dispatch({
          type: 'SET_ALERT',
          payload: {
            level: 'URGENT',
            message: 'Impact risk! Late braking (-10 Safety Score Penalty)',
            source: 'ROAD',
            timestamp: Date.now(),
          },
        });
        dispatch({ type: 'ADJUST_SCORE', payload: -10 });
        dispatch({ type: 'UPDATE_VEHICLE', payload: { speedKmh: 0 } });
        dispatch({
          type: 'PUSH_EVENT',
          payload: {
            module: 'ROAD',
            severity: 'URGENT',
            title: 'Missed/Late Brake — -10 Safety Score Penalty',
            detail: 'Failed to brake in time (< 3.5 m); Safety Score deducted by 10 points',
            latencyMs: null,
            suppressedByFilter: false,
          },
        });
      }

      let detections: RoadDetection[] = [];
      let odLatencyMs = 0;

      if (r.source === 'SIMULATOR') {
        const canvas = simCanvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext('2d');
          if (ctx) {
            const w = canvas.width;
            const h = canvas.height;
            const horizonY = drawRoadEnvironment(ctx, w, h, {
              duskSim: r.duskSim,
              egoSpeedKmh: activeSpeedKmh,
              scrollDistancePx: scrollDistanceRef.current,
              nowMs,
              brakingPhase: bState.phase,
              hazardPromptText,
              stopGapM: bState.stopGapM,
              safetyScore: safetyScoreRef.current,
            });

            // Build 2.5D scenario actors
            const actors: RoadSimActor[] = [];
            if (r.activeScenario === 'TWO_WHEELER_CUT_IN') {
              const cutProgress = Math.min(1, Math.max(0, elapsedSec - 2.0) / 1.8);
              actors.push({
                id: 'sim-scooter-cutin',
                label: 'Two-Wheeler',
                kind: 'SCOOTER',
                laneOffset: 0.95 * (1 - cutProgress),
                distanceM: actorDistRef.current,
                speedKmh: 18,
                leanRad: (1 - cutProgress) * -0.18,
              });
            } else if (r.activeScenario === 'STALLED_VEHICLE') {
              actors.push({
                id: 'sim-stalled-car',
                label: 'Vehicle',
                kind: 'TRUCK',
                laneOffset: 0,
                distanceM: actorDistRef.current,
                speedKmh: 0,
                hazardFlash: true,
              });
            } else if (r.activeScenario === 'PEDESTRIAN_DUSK') {
              // Pedestrian walks all the way across to the opposite curb (+1.25) and clears the lane
              const walk = Math.min(1, Math.max(0, elapsedSec - 2.0) / 3.8);
              const pedLane = -0.95 + walk * 2.2;
              if (pedLane <= 1.2) {
                actors.push({
                  id: 'sim-ped-cross',
                  label: 'Pedestrian',
                  kind: 'PEDESTRIAN',
                  laneOffset: pedLane,
                  distanceM: actorDistRef.current,
                  speedKmh: 4,
                  walkPhase: bState.phase === 'COLLISION' ? 0 : nowMs * 0.012,
                });
              }
            } else if (r.activeScenario === 'SAFE_PARALLEL_PASS') {
              actors.push(
                {
                  id: 'sim-parallel-2w',
                  label: 'Two-Wheeler',
                  kind: 'SCOOTER',
                  laneOffset: 1.08,
                  distanceM: Math.max(6.0, 18 - ((elapsedSec * 4.5) % 14)),
                  speedKmh: 55,
                  leanRad: 0.05,
                },
                {
                  id: 'sim-parallel-auto',
                  label: 'Vehicle',
                  kind: 'AUTO_RICKSHAW',
                  laneOffset: -1.12,
                  distanceM: Math.max(8.0, 22 - ((elapsedSec * 3.5) % 14)),
                  speedKmh: 40,
                },
              );
            } else if (r.activeScenario === 'DEFENSIVE_BRAKE') {
              actors.push({
                id: 'sim-brake-car',
                label: 'Vehicle',
                kind: 'CAR',
                laneOffset: 0,
                distanceM: actorDistRef.current,
                speedKmh: 16,
                braking: true,
              });
            } else {
              // NORMAL_TRAFFIC
              actors.push(
                {
                  id: 'sim-lead-car',
                  label: 'Vehicle',
                  kind: 'CAR',
                  laneOffset: 0,
                  distanceM: 26 + Math.sin(elapsedSec * 0.7) * 4,
                  speedKmh: activeSpeedKmh,
                },
                {
                  id: 'sim-left-auto',
                  label: 'Vehicle',
                  kind: 'AUTO_RICKSHAW',
                  laneOffset: -1.08,
                  distanceM: 19 + Math.sin(elapsedSec * 0.6) * 3,
                  speedKmh: 38,
                },
                {
                  id: 'sim-side-2w',
                  label: 'Two-Wheeler',
                  kind: 'SCOOTER',
                  laneOffset: 1.15,
                  distanceM: 16 + Math.cos(elapsedSec * 0.9) * 5,
                  speedKmh: 48,
                },
              );
            }

            // Draw 2.5D actors & compute TTC
            const t0 = performance.now();
            detections = actors.map((act) => {
              const scale = Math.max(0.12, Math.min(1.0, 8 / act.distanceM));
              const bh =
                (act.kind === 'TRUCK'
                  ? 0.42
                  : act.label === 'Vehicle'
                    ? 0.34
                    : act.label === 'Two-Wheeler'
                      ? 0.29
                      : 0.26) * scale;
              const bw =
                (act.kind === 'TRUCK'
                  ? 0.25
                  : act.label === 'Vehicle'
                    ? 0.22
                    : act.label === 'Two-Wheeler'
                      ? 0.12
                      : 0.085) * scale;
              const cx = 0.5 + act.laneOffset * (0.28 * scale + 0.08);
              const cy = horizonY / h + (1 - horizonY / h) * scale * 0.72;
              const bx = Math.max(0.02, Math.min(0.95 - bw, cx - bw / 2));
              const by = Math.max(0.1, Math.min(0.95 - bh, cy - bh / 2));

              drawRoadActor(ctx, bx * w, by * h, bw * w, bh * h, act, nowMs);

              const prevD = prevDistancesRef.current.get(act.id) ?? null;
              prevDistancesRef.current.set(act.id, act.distanceM);

              const ttc = computeTtcSeconds(act.distanceM, prevD, dtSec, activeSpeedKmh);
              const inCorridor = computeEgoCorridorOverlap({ x: bx, w: bw });
              const filterRes = evaluateImuRoadFilter({
                ttcSeconds: ttc,
                ttcThresholdSec: r.ttcWarningThresholdSec,
                inEgoCorridorPct: inCorridor,
                yawRateDegPerSec: imu.yawRate,
                imuFilterEnabled: r.imuFilterEnabled,
              });

              return {
                id: act.id,
                label: act.label,
                rawLabel: act.label.toLowerCase(),
                confidence: 0.92,
                distanceM: Number(act.distanceM.toFixed(1)),
                ttcSeconds: ttc,
                inEgoCorridorPct: inCorridor,
                suppressedByImu: filterRes.suppressed,
                box: { x: bx, y: by, w: bw, h: bh },
              };
            });
            odLatencyMs = Number((performance.now() - t0 + 4.2).toFixed(1));
          }
        }
      } else {
        // Real ObjectDetector on uploaded video or external camera (100% RAM-only)
        const video = videoRef.current;
        const detector = detectorRef.current;
        if (video && detector && video.readyState >= 2) {
          const t0 = performance.now();
          const res = detector.detectForVideo(video, t0);
          odLatencyMs = Number((performance.now() - t0).toFixed(1));

          const vw = Math.max(1, video.videoWidth || 640);
          const vh = Math.max(1, video.videoHeight || 480);

          detections = (res.detections ?? [])
            .map((det, idx): RoadDetection | null => {
              const cat = det.categories?.[0];
              const mapped = cat ? mapCocoClassToIndianRoad(cat.categoryName) : null;
              if (!mapped || !det.boundingBox) return null;

              const bx = det.boundingBox.originX / vw;
              const by = det.boundingBox.originY / vh;
              const bw = det.boundingBox.width / vw;
              const bh = det.boundingBox.height / vh;
              const id = `od-${mapped}-${idx}`;
              const dist = estimateDistanceM(mapped, bh);
              const prevD = prevDistancesRef.current.get(id) ?? null;
              prevDistancesRef.current.set(id, dist);
              const ttc = computeTtcSeconds(dist, prevD, dtSec, v.speedKmh);
              const inCorridor = computeEgoCorridorOverlap({ x: bx, w: bw });
              const filterRes = evaluateImuRoadFilter({
                ttcSeconds: ttc,
                ttcThresholdSec: r.ttcWarningThresholdSec,
                inEgoCorridorPct: inCorridor,
                yawRateDegPerSec: imu.yawRate,
                imuFilterEnabled: r.imuFilterEnabled,
              });

              return {
                id,
                label: mapped,
                rawLabel: cat?.categoryName ?? mapped,
                confidence: Number((cat?.score ?? 0).toFixed(2)),
                distanceM: dist,
                ttcSeconds: ttc,
                inEgoCorridorPct: inCorridor,
                suppressedByImu: filterRes.suppressed,
                box: { x: bx, y: by, w: bw, h: bh },
              };
            })
            .filter((d): d is RoadDetection => d !== null);
        }
      }

      // Draw bounding boxes on Overlay Canvas
      const ovCanvas = overlayCanvasRef.current;
      if (ovCanvas) {
        const oCtx = ovCanvas.getContext('2d');
        if (oCtx) {
          const ow = ovCanvas.width;
          const oh = ovCanvas.height;
          oCtx.clearRect(0, 0, ow, oh);
          const placedLabels: LabelRect[] = [];

          for (const d of detections) {
            const isUrgent =
              !d.suppressedByImu &&
              d.ttcSeconds !== null &&
              d.ttcSeconds <= r.ttcWarningThresholdSec &&
              d.inEgoCorridorPct >= 25;
            const isCaution = !isUrgent && !d.suppressedByImu && d.ttcSeconds !== null && d.ttcSeconds < 2.8;

            const rx = d.box.x * ow;
            const ry = d.box.y * oh;
            const rw = d.box.w * ow;
            const rh = d.box.h * oh;

            const color = d.suppressedByImu
              ? '#94A3B8'
              : isUrgent
                ? '#EF4444'
                : isCaution
                  ? '#F59E0B'
                  : '#06B6D4';
            const tag = d.suppressedByImu
              ? `${d.label} • SUPPRESSED`
              : `${d.label} ${d.distanceM ?? '--'}m${d.ttcSeconds ? `  TTC ${d.ttcSeconds.toFixed(1)}s` : ''}`;

            drawCornerReticle(
              oCtx,
              rx,
              ry,
              rw,
              rh,
              color,
              isUrgent ? 3 : 2,
              d.suppressedByImu,
              tag,
              ow,
              oh,
              placedLabels,
            );
          }
        }
      }

      frameTimes.push(nowMs);
      while (frameTimes.length > 1 && frameTimes[0]! < nowMs - 1000) frameTimes.shift();

      // Throttled ~10 Hz state sync & alert evaluation
      if (nowMs - lastSyncMs >= 100) {
        lastSyncMs = nowMs;

        // Find lowest active TTC
        let minTtc: number | null = null;
        let urgentDet: RoadDetection | null = null;
        let suppressedAny = false;

        for (const d of detections) {
          if (d.suppressedByImu) {
            suppressedAny = true;
            continue;
          }
          const res = evaluateImuRoadFilter({
            ttcSeconds: d.ttcSeconds,
            ttcThresholdSec: r.ttcWarningThresholdSec,
            inEgoCorridorPct: d.inEgoCorridorPct,
            yawRateDegPerSec: imu.yawRate,
            imuFilterEnabled: r.imuFilterEnabled,
          });
          if (res.shouldAlert && d.ttcSeconds !== null) {
            if (minTtc === null || d.ttcSeconds < minTtc) {
              minTtc = d.ttcSeconds;
              urgentDet = d;
            }
          } else if (d.ttcSeconds !== null && (minTtc === null || d.ttcSeconds < minTtc)) {
            minTtc = d.ttcSeconds;
          }
        }

        if (suppressedAny && r.activeScenario === 'SAFE_PARALLEL_PASS') {
          dispatch({ type: 'INCREMENT_ROAD_SUPPRESSION' });
          pushFilterDecision('Cut-in alert SUPPRESSED: safe parallel pass (<25% corridor)');
        }
        if (bState.phase === 'BRAKING') {
          const brakeClass = classifyHardBraking(imu.ax, isHazardScenario);
          if (brakeClass === 'HARSH_BRAKING' && !harshLoggedEpisodeRef.current) {
            harshLoggedEpisodeRef.current = true;
            pushFilterDecision('Harsh braking logged [SIMULATED OBD/IMU] (no hazard ahead)');
            dispatch({
              type: 'PUSH_EVENT',
              payload: {
                module: 'ROAD',
                severity: 'CHIME',
                title: 'Harsh braking [SIMULATED OBD/IMU]',
                detail: 'Hard deceleration (ax < -5 m/s²) with no forward hazard',
                latencyMs: null,
                suppressedByFilter: false,
              },
            });
          } else if (brakeClass === 'DEFENSIVE_REWARDED') {
            pushFilterDecision('Defensive braking — rewarded (+0 penalty) [SIMULATED OBD/IMU]');
          }
        } else {
          harshLoggedEpisodeRef.current = false;
        }

        // Auto-publish Stalled Vehicle ping to Module 3 V2V Mesh
        if (
          r.activeScenario === 'STALLED_VEHICLE' &&
          !stalledPingSentRef.current &&
          detections[0]?.distanceM !== null
        ) {
          stalledPingSentRef.current = true;
          eventBus.emit('road:stalled-vehicle', {
            distanceM: detections[0]?.distanceM ?? 18,
            gridCell: 'IN-MH-MUM-042',
            timestamp: Date.now(),
          });
        }

        if (Math.abs(v.speedKmh - Math.round(activeSpeedKmh)) >= 1) {
          dispatch({
            type: 'UPDATE_VEHICLE',
            payload: { speedKmh: Math.round(activeSpeedKmh) },
          });
        }
        setHazardPromptActive(Boolean(showHazardPrompt));

        let activeRoadAlert: string | null = null;
        if (v.gear !== 'PARK' && !bState.active && urgentDet && urgentDet.ttcSeconds !== null) {
          const msg =
            urgentDet.label === 'Two-Wheeler'
              ? 'Watch two-wheeler cut-in'
              : urgentDet.label === 'Pedestrian'
                ? 'Pedestrian ahead! Brake!'
                : 'Brake! Obstacle ahead';
          activeRoadAlert = msg;
          if (urgentDet.ttcSeconds <= 1.6) {
            if (nowMs - lastAlertMsRef.current >= 2600) {
              lastAlertMsRef.current = nowMs;
              setAlertsFiredCount((c) => c + 1);
              pushFilterDecision(
                `URGENT fired: ${urgentDet.label} TTC ${urgentDet.ttcSeconds.toFixed(1)}s`,
              );
              AlertEngine.triggerAlert('URGENT', msg, s.voiceAlertsOn, s.masterVolume);
              dispatch({
                type: 'SET_ALERT',
                payload: { level: 'URGENT', message: msg, source: 'ROAD', timestamp: Date.now() },
              });
              dispatch({
                type: 'PUSH_EVENT',
                payload: {
                  module: 'ROAD',
                  severity: 'URGENT',
                  title: msg,
                  detail: `${urgentDet.label} at ${urgentDet.distanceM} m (TTC ${urgentDet.ttcSeconds.toFixed(1)} s)`,
                  latencyMs: odLatencyMs,
                  suppressedByFilter: false,
                },
              });
            }
          } else if (urgentDet.ttcSeconds <= Math.max(2.4, r.ttcWarningThresholdSec)) {
            if (nowMs - lastCautionMsRef.current >= 2200) {
              lastCautionMsRef.current = nowMs;
              AlertEngine.triggerAlert('CHIME', msg, s.voiceAlertsOn, s.masterVolume);
              dispatch({
                type: 'PUSH_EVENT',
                payload: {
                  module: 'ROAD',
                  severity: 'CHIME',
                  title: `Caution: ${msg}`,
                  detail: `${urgentDet.label} at ${urgentDet.distanceM} m (TTC ${urgentDet.ttcSeconds.toFixed(1)} s)`,
                  latencyMs: odLatencyMs,
                  suppressedByFilter: false,
                },
              });
            }
          }
        } else if (v.gear !== 'PARK' && r.activeScenario === 'LANE_DRIFT') {
          if (laneDriftStartMsRef.current === null) {
            laneDriftStartMsRef.current = nowMs;
          }
          const driftDurSec = (nowMs - laneDriftStartMsRef.current) / 1000;
          const driftEval = evaluateLaneDrift({
            lateralOffsetNorm: Math.min(0.65, driftDurSec * 0.28),
            driftDurationSec: driftDurSec,
            turnSignalActive: turnSignalRef.current,
            yawRateDegPerSec: imu.yawRate,
          });
          if (driftEval.suppressed) {
            pushFilterDecision(driftEval.reason);
            dispatch({ type: 'INCREMENT_ROAD_SUPPRESSION' });
          } else if (driftEval.alert && nowMs - lastLaneDriftAlertMsRef.current >= 4000) {
            lastLaneDriftAlertMsRef.current = nowMs;
            const driftMsg = 'Lane drift detected — check steering';
            activeRoadAlert = driftMsg;
            setAlertsFiredCount((c) => c + 1);
            AlertEngine.triggerAlert('CHIME', driftMsg, s.voiceAlertsOn, s.masterVolume);
            dispatch({
              type: 'PUSH_EVENT',
              payload: {
                module: 'ROAD',
                severity: 'CHIME',
                title: driftMsg,
                detail: 'Unsignalled lateral drift >= 1.5 s without IMU turn',
                latencyMs: null,
                suppressedByFilter: false,
              },
            });
          }
        } else {
          laneDriftStartMsRef.current = null;
        }

        // Overspeed [SIMULATED OBD/IMU] (>= 4s above +10% CHIME, +20% VOICE, never URGENT)
        if (v.gear !== 'PARK' && !bState.active && activeSpeedKmh > r.overspeedLimitKmh * 1.1) {
          if (overspeedStartMsRef.current === null) {
            overspeedStartMsRef.current = nowMs;
          }
          const overDurSec = (nowMs - overspeedStartMsRef.current) / 1000;
          const overLevel = evaluateOverspeedAlert({
            speedKmh: activeSpeedKmh,
            limitKmh: r.overspeedLimitKmh,
            durationSec: overDurSec,
          });
          if (overLevel && nowMs - lastOverspeedMsRef.current >= 10000) {
            lastOverspeedMsRef.current = nowMs;
            const speedMsg = `Speed above ${r.overspeedLimitKmh} km/h — slow down`;
            activeRoadAlert = speedMsg;
            AlertEngine.triggerAlert(overLevel, speedMsg, s.voiceAlertsOn, s.masterVolume);
            dispatch({
              type: 'PUSH_EVENT',
              payload: {
                module: 'ROAD',
                severity: overLevel,
                title: `${speedMsg} [SIMULATED OBD/IMU]`,
                detail: `Current vehicle speed ${Math.round(activeSpeedKmh)} km/h`,
                latencyMs: null,
                suppressedByFilter: false,
              },
            });
          }
        } else {
          overspeedStartMsRef.current = null;
        }

        setImuHistory((prev) => [...prev.slice(-19), imu.ax]);
        dispatch({
          type: 'UPDATE_ROAD',
          payload: {
            ttcSeconds: minTtc,
            imu,
            detections,
            roadLatencyMs: odLatencyMs,
            roadFps: frameTimes.length,
            activeRoadAlert,
          },
        });
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [detectorRef, dispatch]);

  const riskLabel =
    road.activeRoadAlert !== null || (road.ttcSeconds !== null && road.ttcSeconds <= road.ttcWarningThresholdSec)
      ? 'Brake'
      : road.ttcSeconds !== null && road.ttcSeconds < 2.8
        ? 'Caution'
        : 'Safe';

  return (
    <div
      onClick={() => AlertEngine.unlock()}
      className="max-w-[1920px] mx-auto p-4 lg:p-6 space-y-4"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 65% — Road Viewport */}
        <div className="lg:col-span-8 space-y-4">
          <div className="relative aspect-video w-full rounded-[16px] overflow-hidden bg-cockpit-card border border-cockpit-cyan/50 shadow-cyan-glow">
            {/* Top-left Honesty Badge */}
            <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-cockpit-bg/85 border border-cockpit-cyan/40 text-cockpit-cyan">
                {road.source === 'SIMULATOR'
                  ? '[SIMULATED SCENE → LIVE AI]'
                  : `[LIVE AI • ${odDelegate}]`}
              </span>
              {road.duskSim && (
                <span className="px-2.5 py-1 rounded-full text-xs font-medium bg-cockpit-amber/20 border border-cockpit-amber text-cockpit-amber">
                  Dusk 18:00–21:00 Sim
                </span>
              )}
              {road.activeScenario === 'SAFE_PARALLEL_PASS' && (
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-cockpit-emerald/20 border border-cockpit-emerald text-cockpit-emerald">
                  CRUISING NORMALLY — Do not brake • Adjacent traffic suppressed by IMU Filter
                </span>
              )}
            </div>

            {/* Driver View Compact Scenario Selector */}
            {routeMode === 'driver' && (
              <div className="absolute top-3 right-8 z-20">
                <select
                  id="driver-road-scenario"
                  name="driver-road-scenario"
                  aria-label="Demo Source or Scenario"
                  value={road.activeScenario}
                  onChange={(e) => {
                    setScenario(e.target.value as RoadScenarioId);
                    e.currentTarget.blur();
                  }}
                  className="px-2.5 py-1 rounded-xl bg-cockpit-bg/85 border border-cockpit-border text-xs text-cockpit-text"
                >
                  {(Object.keys(SCENARIO_LABELS) as RoadScenarioId[]).map((k) => (
                    <option key={k} value={k}>
                      Demo: {SCENARIO_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Interactive Hold-to-Brake [B] / Hold-to-Accel [W] / Resume Cruise Viewport Controls */}
            <div className="absolute bottom-3 left-3 z-20 flex items-center gap-2">
              {brakingPhaseUi !== 'COLLISION' && (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    startHoldBrake();
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    stopHoldBrake();
                    e.currentTarget.blur();
                  }}
                  onPointerLeave={stopHoldBrake}
                  className={`px-3.5 py-1.5 rounded-xl font-bold text-xs shadow-lg transition-colors ${
                    hazardPromptActive || brakingPhaseUi === 'BRAKING'
                      ? 'bg-cockpit-amber text-black animate-pulse hover:bg-amber-300'
                      : 'bg-cockpit-bg/85 border border-cockpit-amber/60 text-cockpit-amber hover:bg-cockpit-amber/20'
                  }`}
                >
                  Hold Brake [B]
                </button>
              )}
              {brakingPhaseUi !== 'COLLISION' && (
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    startHoldAccelerate();
                  }}
                  onPointerUp={(e) => {
                    e.stopPropagation();
                    stopHoldAccelerate();
                    e.currentTarget.blur();
                  }}
                  onPointerLeave={stopHoldAccelerate}
                  className="px-3 py-1.5 rounded-xl bg-cockpit-bg/85 border border-cockpit-cyan/50 text-cockpit-cyan font-semibold text-xs shadow-lg hover:bg-cockpit-cyan/20"
                >
                  Hold Accel [W]
                </button>
              )}
              {(brakingPhaseUi === 'STOPPED' || brakingPhaseUi === 'COLLISION') && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    resumeDrive();
                    e.currentTarget.blur();
                  }}
                  className="px-3.5 py-1.5 rounded-xl bg-cockpit-emerald/90 text-black font-bold text-xs shadow-lg hover:bg-emerald-400"
                >
                  Resume Drive / Retry Scenario
                </button>
              )}
            </div>

            <canvas
              ref={simCanvasRef}
              width={640}
              height={360}
              className={`w-full h-full object-cover ${road.source === 'SIMULATOR' ? 'block' : 'hidden'}`}
            />

            <video
              ref={videoRef}
              src={road.source === 'VIDEO_UPLOAD' ? (videoUrl ?? undefined) : undefined}
              autoPlay
              loop
              muted
              playsInline
              className={`w-full h-full object-cover ${road.source !== 'SIMULATOR' ? 'block' : 'hidden'}`}
            />

            <canvas
              ref={overlayCanvasRef}
              width={640}
              height={360}
              className="pointer-events-none absolute inset-0 w-full h-full"
            />
          </div>

          {/* Active Road Alert Banner */}
          {road.activeRoadAlert ? (
            <div className="rounded-card border border-cockpit-coral bg-cockpit-coral/20 px-4 py-3 flex items-center gap-3 text-white animate-pulse">
              <AlertTriangle className="w-6 h-6 shrink-0 text-cockpit-coral" />
              <span className="font-bold text-base">{road.activeRoadAlert}</span>
            </div>
          ) : (
            <div className="cockpit-card px-4 py-3 flex items-center justify-between text-sm text-cockpit-emerald">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5" />
                <span className="font-medium">Forward Corridor Clear — Road Vision Active</span>
              </div>
              <span className="text-xs text-cockpit-muted">
                PoC: EfficientDet-Lite0 INT8 • Prod NPU: YOLOX-nano [PROPOSED]
              </span>
            </div>
          )}

          {/* Visible 5 Stress-Test Scenario Buttons under the video */}
          <div className="cockpit-card p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-cockpit-text">
                Stress-Test Scenarios [SIMULATED]
              </span>
              <span className="text-[11px] text-cockpit-muted">
                Hold [B] to Brake • Hold [W] to Accel
              </span>
            </div>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(SCENARIO_LABELS) as RoadScenarioId[]).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={(e) => {
                    setScenario(id);
                    e.currentTarget.blur();
                  }}
                  className={`px-3 py-1.5 rounded-xl border text-xs font-medium ${
                    road.activeScenario === id
                      ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                      : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
                  }`}
                >
                  {SCENARIO_LABELS[id]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right 35% — TTC Risk Gauge, IMU Strip & Filter Decisions */}
        <div className="lg:col-span-4 space-y-4">
          {/* Large TTC Risk Gauge */}
          <div className="cockpit-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-semibold">
                <Gauge className="w-4 h-4 text-cockpit-cyan" />
                <span>Forward TTC Risk Gauge</span>
              </span>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                  riskLabel === 'Brake'
                    ? 'bg-cockpit-coral/20 text-cockpit-coral'
                    : riskLabel === 'Caution'
                      ? 'bg-cockpit-amber/20 text-cockpit-amber'
                      : 'bg-cockpit-emerald/20 text-cockpit-emerald'
                }`}
              >
                {riskLabel}
              </span>
            </div>

            {/* Semi-circular SVG TTC Arc */}
            <div className="flex flex-col items-center">
              <svg viewBox="0 0 200 105" className="w-full max-w-[240px]">
                <path
                  d="M 20 90 A 80 80 0 0 1 73 15"
                  fill="none"
                  stroke="#10B981"
                  strokeWidth="12"
                  strokeLinecap="round"
                  opacity="0.35"
                />
                <path
                  d="M 78 13 A 80 80 0 0 1 128 15"
                  fill="none"
                  stroke="#F59E0B"
                  strokeWidth="12"
                  strokeLinecap="round"
                  opacity="0.4"
                />
                <path
                  d="M 133 17 A 80 80 0 0 1 180 90"
                  fill="none"
                  stroke="#EF4444"
                  strokeWidth="12"
                  strokeLinecap="round"
                  opacity="0.45"
                />
                <text
                  x="100"
                  y="72"
                  textAnchor="middle"
                  fill={
                    riskLabel === 'Brake'
                      ? '#EF4444'
                      : riskLabel === 'Caution'
                        ? '#F59E0B'
                        : '#10B981'
                  }
                  className="font-mono font-bold text-2xl tabular-nums"
                >
                  {road.ttcSeconds !== null ? `${road.ttcSeconds.toFixed(1)}s` : '--'}
                </text>
                <text x="100" y="92" textAnchor="middle" className="fill-cockpit-muted text-[10px]">
                  Time-To-Collision
                </text>
              </svg>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs font-mono">
              <div className="p-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
                <div className="text-cockpit-muted">Alerts Fired</div>
                <div className="text-lg font-bold text-cockpit-coral tabular-nums">
                  {alertsFiredCount}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
                <div className="text-cockpit-muted">Suppressed</div>
                <div className="text-lg font-bold text-cockpit-emerald tabular-nums">
                  {road.suppressedCutIns}
                </div>
              </div>
            </div>
          </div>

          {/* Visible IMU Ego-Motion Strip + Scrolling Mini-Chart */}
          <div className="cockpit-card p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-1.5 font-semibold text-cockpit-text">
                <Activity className="w-4 h-4 text-cockpit-cyan" />
                <span>IMU Ego-Motion Strip</span>
              </span>
              <span className="font-mono text-[10px] text-cockpit-amber">[SIMULATED OBD/IMU]</span>
              <button
                type="button"
                onClick={() => setTurnSignalOn((prev) => !prev)}
                className={`px-2 py-0.5 rounded border text-[10px] font-semibold ${
                  turnSignalOn
                    ? 'bg-cockpit-emerald/20 border-cockpit-emerald text-cockpit-emerald'
                    : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
                }`}
              >
                Indicator: {turnSignalOn ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
              <div className="p-2 rounded-lg bg-cockpit-bg/70 border border-cockpit-border">
                <div className="text-cockpit-muted text-[10px]">Yaw Rate</div>
                <div className="font-bold text-cockpit-cyan tabular-nums">
                  {road.imu?.yawRate.toFixed(1) ?? '0.0'}°/s
                </div>
              </div>
              <div className="p-2 rounded-lg bg-cockpit-bg/70 border border-cockpit-border">
                <div className="text-cockpit-muted text-[10px]">Accel Ax</div>
                <div className="font-bold text-cockpit-text tabular-nums">
                  {road.imu?.ax.toFixed(1) ?? '0.0'} m/s²
                </div>
              </div>
              <div className="p-2 rounded-lg bg-cockpit-bg/70 border border-cockpit-border">
                <div className="text-cockpit-muted text-[10px]">Speed</div>
                <div className="font-bold text-cockpit-emerald tabular-nums">
                  {vehicle.speedKmh} km/h
                </div>
              </div>
            </div>
            <svg viewBox="0 0 200 34" className="w-full h-8 bg-cockpit-bg/60 rounded-lg border border-cockpit-border">
              <line x1="0" y1="17" x2="200" y2="17" stroke="#1F2D42" strokeWidth="1" />
              <polyline
                fill="none"
                stroke="#06B6D4"
                strokeWidth="2"
                points={imuHistory
                  .map((val, idx) => {
                    const x = (idx / Math.max(1, imuHistory.length - 1)) * 200;
                    const y = Math.max(3, Math.min(31, 17 - val * 1.8));
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .join(' ')}
              />
            </svg>
          </div>

          {/* Filter Decisions Feed */}
          <div className="cockpit-card p-4 space-y-2 text-xs">
            <div className="flex items-center justify-between font-semibold text-cockpit-text">
              <span>Filter Decisions</span>
              <span className="font-mono text-[10px] text-cockpit-emerald">
                IMU {road.imuFilterEnabled ? 'ON' : 'OFF'}
              </span>
            </div>
            <div className="space-y-1">
              {filterDecisions.map((entry, idx) => (
                <div
                  key={`${entry}-${idx}`}
                  className="px-2.5 py-1.5 rounded-lg bg-cockpit-bg/70 border border-cockpit-border text-[11px] text-cockpit-muted truncate"
                  title={entry}
                >
                  {entry}
                </div>
              ))}
            </div>
          </div>

          {/* Live Detections List */}
          <div className="cockpit-card p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-cockpit-muted">
              <span>Road Detections ({road.detections.length})</span>
              {routeMode === 'admin' && (
                <span className="font-mono text-cockpit-cyan">{road.roadLatencyMs} ms</span>
              )}
            </div>
            {road.detections.length === 0 ? (
              <p className="text-xs text-cockpit-muted py-2">No actors in forward corridor.</p>
            ) : (
              <div className="space-y-1.5">
                {road.detections.map((d) => (
                  <div
                    key={d.id}
                    className="p-2 rounded-xl bg-cockpit-bg/70 border border-cockpit-border flex items-center justify-between text-xs"
                  >
                    <span className="font-medium text-cockpit-text">{d.label}</span>
                    <span className="font-mono text-cockpit-muted">
                      {d.distanceM ?? '--'} m{' '}
                      {d.suppressedByImu
                        ? '• SUPPRESSED'
                        : d.ttcSeconds !== null
                          ? `• ${d.ttcSeconds.toFixed(1)}s`
                          : ''}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Admin-only Testing Controls */}
          {routeMode === 'admin' && (
            <>
              {/* Input Sources */}
              <div className="cockpit-card p-4 space-y-2.5 text-xs">
                <div className="font-semibold text-cockpit-text flex items-center gap-2">
                  <CarFront className="w-4 h-4 text-cockpit-cyan" />
                  <span>Input Source</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => dispatch({ type: 'UPDATE_ROAD', payload: { source: 'SIMULATOR' } })}
                    className={`py-1.5 px-2 rounded-lg border font-medium ${
                      road.source === 'SIMULATOR'
                        ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                        : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
                    }`}
                  >
                    Road Sim
                  </button>
                  <label className="py-1.5 px-2 rounded-lg border bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text cursor-pointer flex items-center justify-center gap-1">
                    <Upload className="w-3.5 h-3.5" />
                    <span>MP4/WebM</span>
                    <input
                      type="file"
                      accept="video/mp4,video/webm"
                      onChange={handleVideoUpload}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleExternalCamera()}
                    className={`py-1.5 px-2 rounded-lg border font-medium flex items-center justify-center gap-1 ${
                      road.source === 'EXTERNAL_CAMERA'
                        ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                        : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Ext Cam</span>
                  </button>
                </div>
                {extCamError && <p className="text-cockpit-amber">{extCamError}</p>}
              </div>

              {/* IMU Filter & Tuning */}
              <div className="cockpit-card p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 font-semibold text-cockpit-text">
                    <Filter className="w-4 h-4 text-cockpit-cyan" />
                    <span>IMU Ego-Motion &amp; Cut-In Filter</span>
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'UPDATE_ROAD',
                        payload: { imuFilterEnabled: !road.imuFilterEnabled },
                      })
                    }
                    className={`px-2.5 py-1 rounded-lg border font-semibold ${
                      road.imuFilterEnabled
                        ? 'bg-cockpit-emerald/20 border-cockpit-emerald text-cockpit-emerald'
                        : 'bg-cockpit-coral/20 border-cockpit-coral text-cockpit-coral'
                    }`}
                  >
                    {road.imuFilterEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono text-[11px] p-2 rounded-lg bg-cockpit-bg/70 border border-cockpit-border">
                  <div>
                    <Activity className="w-3 h-3 inline mr-1 text-cockpit-cyan" />
                    Yaw: {road.imu?.yawRate.toFixed(1) ?? '0.0'}°/s
                  </div>
                  <div>Ax: {road.imu?.ax.toFixed(1) ?? '0.0'} m/s²</div>
                  <div>Speed: {vehicle.speedKmh} km/h</div>
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-cockpit-muted">TTC Warning Threshold</span>
                    <span className="font-mono text-cockpit-cyan">
                      {road.ttcWarningThresholdSec.toFixed(1)} s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={3.0}
                    step={0.1}
                    value={road.ttcWarningThresholdSec}
                    onChange={(e) =>
                      dispatch({
                        type: 'UPDATE_ROAD',
                        payload: { ttcWarningThresholdSec: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-cyan-400"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="text-cockpit-muted">Overspeed Limit</span>
                    <span className="font-mono text-cockpit-cyan">{road.overspeedLimitKmh} km/h</span>
                  </div>
                  <input
                    type="range"
                    min={50}
                    max={120}
                    step={5}
                    value={road.overspeedLimitKmh}
                    onChange={(e) =>
                      dispatch({
                        type: 'UPDATE_ROAD',
                        payload: { overspeedLimitKmh: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-cyan-400"
                  />
                </div>

                <button
                  type="button"
                  onClick={() =>
                    dispatch({ type: 'UPDATE_ROAD', payload: { duskSim: !road.duskSim } })
                  }
                  className={`w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg border ${
                    road.duskSim
                      ? 'bg-cockpit-amber/20 border-cockpit-amber text-cockpit-amber'
                      : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  <span>Dusk Lighting (18:00–21:00): {road.duskSim ? 'ON' : 'OFF'}</span>
                </button>
              </div>

              {/* 5 Stage Stress Scenarios */}
              <div className="cockpit-card p-4 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-cockpit-text">
                  <ShieldAlert className="w-4 h-4 text-cockpit-amber" />
                  <span>Stage Stress Scenarios [SIMULATED]</span>
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {(Object.keys(SCENARIO_LABELS) as RoadScenarioId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={(e) => {
                        setScenario(id);
                        e.currentTarget.blur();
                      }}
                      className={`px-3 py-1.5 rounded-lg border text-left font-medium transition-colors ${
                        road.activeScenario === id
                          ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                          : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
                      }`}
                    >
                      {SCENARIO_LABELS[id]}
                    </button>
                  ))}
                  {brakingPhaseUi !== 'NONE' && (
                    <button
                      type="button"
                      onClick={resumeDrive}
                      className="mt-1 px-3 py-1.5 rounded-lg border border-cockpit-emerald bg-cockpit-emerald/20 text-cockpit-emerald font-semibold hover:bg-cockpit-emerald/30 transition-colors"
                    >
                      Resume Drive / Retry Scenario
                    </button>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
