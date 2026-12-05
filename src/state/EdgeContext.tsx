import React, { createContext, useContext, useEffect, useReducer } from 'react';
import type { BenchmarkSummary, EdgeAction, EdgeSettings, EdgeState } from '../types/edge';
import {
  COUGH_THRESHOLDS,
  DEFAULT_EAR_BASELINE,
  DEFAULT_EAR_THRESHOLD,
  DEFAULT_MICROSLEEP_HOLD_SEC,
  DEFAULT_OPENNESS_RATIO_THRESHOLD,
  YAWN_THRESHOLDS,
} from '../engine/thresholds';

const SETTINGS_STORAGE_KEY = 'suzuki_edge_plus_settings_v1';
const BENCHMARK_STORAGE_KEY = 'suzuki_edge_benchmark_v1';

function loadSavedBenchmark(): BenchmarkSummary {
  const empty: BenchmarkSummary = {
    f1Score: null,
    accuracy: null,
    falseAlertsPerHour: null,
    avgLatencyMs: null,
    p95LatencyMs: null,
    lastRecordedAt: null,
  };
  try {
    const raw = localStorage.getItem(BENCHMARK_STORAGE_KEY);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<BenchmarkSummary>;
    return {
      f1Score: typeof parsed.f1Score === 'number' ? parsed.f1Score : null,
      accuracy: typeof parsed.accuracy === 'number' ? parsed.accuracy : null,
      falseAlertsPerHour:
        typeof parsed.falseAlertsPerHour === 'number' ? parsed.falseAlertsPerHour : null,
      avgLatencyMs: typeof parsed.avgLatencyMs === 'number' ? parsed.avgLatencyMs : null,
      p95LatencyMs: typeof parsed.p95LatencyMs === 'number' ? parsed.p95LatencyMs : null,
      lastRecordedAt: typeof parsed.lastRecordedAt === 'number' ? parsed.lastRecordedAt : null,
    };
  } catch {
    return empty;
  }
}

const DEFAULT_SETTINGS: EdgeSettings = {
  voiceAlertsOn: true,
  masterVolume: 0.85,
  earThreshold: DEFAULT_EAR_THRESHOLD,
  opennessRatioThreshold: DEFAULT_OPENNESS_RATIO_THRESHOLD,
  leftEarBaseline: DEFAULT_EAR_BASELINE,
  rightEarBaseline: DEFAULT_EAR_BASELINE,
  marThreshold: YAWN_THRESHOLDS.defaultMarThreshold,
  fusionMode: 'AND',
  distractionSensitivity: 'Balanced',
  microsleepHoldSec: DEFAULT_MICROSLEEP_HOLD_SEC,
  spectaclesCompensation: false,
  showLandmarks: true,
  nightIrSim: false,
  backupMode: false,
  diagnosticsOpen: false,
  audioCoughEnabled: false,
  coughSensitivity: COUGH_THRESHOLDS.defaultSensitivity,
  voiceLanguage: 'en-IN',
  enhancementMode: 'auto',
  screenFillLight: false,
  lightingStressMode: 'NORMAL',
  lightingStressGlare: false,
};

function loadSavedSettings(): EdgeSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<EdgeSettings>;
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      // Never persist backupMode or audioCoughEnabled (mic requires explicit user toggle)
      backupMode: false,
      audioCoughEnabled: false,
      lightingStressMode: 'NORMAL',
      lightingStressGlare: false,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function createInitialState(): EdgeState {
  return {
    isOnline: true,
    cabinScore: 96,
    roadScore: 96,
    safetyScore: 96,
    eventLog: [],
    metrics: {
      avgLatencyMs: 0,
      p95LatencyMs: 0,
      fps: 0,
      totalAlerts: 0,
      drowsinessEvents: 0,
      distractionEvents: 0,
      yawnEvents: 0,
      suppressedFalseAlarms: 0,
      framesProcessed: 0,
      framesSavedToDisk: 0,
      audioSecondsStored: 0,
    },
    suppressionBreakdown: {
      naturalBlink: 0,
      shoulderCheck: 0,
      briefLookDown: 0,
      landmarkJitter: 0,
      talkingFilter: 0,
      eyeClosureDuringYawn: 0,
      adjustingGlasses: 0,
    },
    activeCabinAlert: null,
    settings: loadSavedSettings(),
    driverState: 'NO_FACE',
    delegate: 'INITIALIZING',
    benchmarkSummary: loadSavedBenchmark(),
    sessionStartMs: Date.now(),
    vehicle: {
      speedKmh: 45,
      parkingMode: false,
      gear: 'DRIVE',
    },
    road: {
      source: 'SIMULATOR',
      activeScenario: 'NORMAL_TRAFFIC',
      ttcSeconds: null,
      imu: { ax: 0, ay: 0, az: 9.81, yawRate: 0 },
      imuFilterEnabled: true,
      ttcWarningThresholdSec: 1.8,
      overspeedLimitKmh: 80,
      duskSim: false,
      suppressedCutIns: 0,
      defensiveBrakesCount: 0,
      roadLatencyMs: 0,
      roadFps: 0,
      roadDelegate: 'INITIALIZING',
      activeRoadAlert: null,
      detections: [],
    },
    mesh: {
      hazards: [],
      vehicles: [
        { id: 'v1', model: 'Maruti Swift', distanceM: 95, lane: 1, speedKmh: 48 },
        { id: 'v2', model: 'Eeco Tour', distanceM: 180, lane: -1, speedKmh: 42 },
        { id: 'v3', model: 'Baleno', distanceM: -110, lane: 1, speedKmh: 50 },
        { id: 'v4', model: 'Super Carry', distanceM: 260, lane: 1, speedKmh: 38 },
        { id: 'v5', model: 'Fronx', distanceM: 320, lane: -1, speedKmh: 46 },
        { id: 'v6', model: 'Grand Vitara', distanceM: -240, lane: -1, speedKmh: 52 },
        { id: 'v7', model: 'WagonR', distanceM: 145, lane: 1, speedKmh: 44 },
      ],
      queuedMessages: [],
      mqttLog: [],
      spoofsBlocked: 0,
      signalMode: 'NORMAL_30S',
      approachingCount: 3,
    },
    app: {
      tripScore: null,
    },
  };
}

let eventSeq = 0;

function edgeReducer(state: EdgeState, action: EdgeAction): EdgeState {
  switch (action.type) {
    case 'SET_ONLINE':
      return { ...state, isOnline: action.payload };

    case 'PUSH_EVENT': {
      eventSeq += 1;
      const newEvent = {
        ...action.payload,
        id: `evt-${Date.now()}-${eventSeq}`,
        timestamp: action.payload.timestamp ?? Date.now(),
      };
      const nextLog = [newEvent, ...state.eventLog].slice(0, 500);
      return { ...state, eventLog: nextLog };
    }

    case 'CLEAR_EVENTS':
      return { ...state, eventLog: [] };

    case 'UPDATE_METRICS':
      return {
        ...state,
        metrics: {
          ...state.metrics,
          ...action.payload,
        },
      };

    case 'INCREMENT_ALERT_METRIC': {
      const cat = action.payload;
      return {
        ...state,
        metrics: {
          ...state.metrics,
          totalAlerts: state.metrics.totalAlerts + 1,
          drowsinessEvents: state.metrics.drowsinessEvents + (cat === 'DROWSINESS' ? 1 : 0),
          distractionEvents: state.metrics.distractionEvents + (cat === 'DISTRACTION' ? 1 : 0),
          yawnEvents: state.metrics.yawnEvents + (cat === 'YAWN' ? 1 : 0),
        },
      };
    }

    case 'INCREMENT_SUPPRESSION': {
      const key = action.payload;
      return {
        ...state,
        metrics: {
          ...state.metrics,
          suppressedFalseAlarms: state.metrics.suppressedFalseAlarms + 1,
        },
        suppressionBreakdown: {
          ...state.suppressionBreakdown,
          [key]: state.suppressionBreakdown[key] + 1,
        },
      };
    }

    case 'SET_ALERT':
      return { ...state, activeCabinAlert: action.payload };

    case 'CLEAR_ALERT':
      return { ...state, activeCabinAlert: null };

    case 'UPDATE_SETTINGS':
      return {
        ...state,
        settings: {
          ...state.settings,
          ...action.payload,
        },
      };

    case 'RESET_THRESHOLDS':
      return {
        ...state,
        settings: {
          ...state.settings,
          earThreshold: DEFAULT_EAR_THRESHOLD,
          opennessRatioThreshold: DEFAULT_OPENNESS_RATIO_THRESHOLD,
          microsleepHoldSec: DEFAULT_MICROSLEEP_HOLD_SEC,
          marThreshold: YAWN_THRESHOLDS.defaultMarThreshold,
          distractionSensitivity: 'Balanced',
          coughSensitivity: COUGH_THRESHOLDS.defaultSensitivity,
          fusionMode: 'AND',
        },
      };

    case 'UPDATE_VEHICLE': {
      const next = { ...state.vehicle, ...action.payload };
      if (next.gear === 'PARK') {
        next.speedKmh = 0;
        next.parkingMode = false;
      } else if (next.gear === 'REVERSE') {
        next.parkingMode = true;
      } else {
        next.parkingMode = false;
      }
      return {
        ...state,
        vehicle: next,
      };
    }

    case 'SET_DRIVER_STATE':
      return { ...state, driverState: action.payload };

    case 'SET_DELEGATE':
      return { ...state, delegate: action.payload };

    case 'ADJUST_SCORE': {
      const nextCabin = Math.max(
        0,
        Math.min(100, Number((state.cabinScore + action.payload).toFixed(2))),
      );
      const avg = Math.round((nextCabin + state.roadScore) / 2);
      return { ...state, cabinScore: nextCabin, safetyScore: avg };
    }

    case 'SET_ROAD_SCORE': {
      const nextRoad = Math.max(0, Math.min(100, Number(action.payload.toFixed(1))));
      const avg = Math.round((state.cabinScore + nextRoad) / 2);
      return { ...state, roadScore: nextRoad, safetyScore: avg };
    }

    case 'SET_BENCHMARK_SUMMARY':
      try {
        localStorage.setItem(BENCHMARK_STORAGE_KEY, JSON.stringify(action.payload));
      } catch {
        // Ignore storage errors
      }
      return { ...state, benchmarkSummary: action.payload };

    case 'UPDATE_ROAD':
      return {
        ...state,
        road: {
          ...state.road,
          ...action.payload,
        },
      };

    case 'INCREMENT_ROAD_SUPPRESSION':
      return {
        ...state,
        road: {
          ...state.road,
          suppressedCutIns: state.road.suppressedCutIns + 1,
        },
      };

    case 'UPDATE_MESH':
      return {
        ...state,
        mesh: {
          ...state.mesh,
          ...action.payload,
        },
      };

    case 'RESET_SESSION':
      return {
        ...createInitialState(),
        isOnline: state.isOnline,
        settings: state.settings,
        delegate: state.delegate,
        sessionStartMs: Date.now(),
      };

    default:
      return state;
  }
}

interface EdgeContextValue {
  state: EdgeState;
  dispatch: React.Dispatch<EdgeAction>;
}

const EdgeContext = createContext<EdgeContextValue | null>(null);

export const EdgeProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, dispatch] = useReducer(edgeReducer, undefined, createInitialState);

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(state.settings));
    } catch {
      // Ignore storage quota / private mode errors
    }
  }, [state.settings]);

  return <EdgeContext.Provider value={{ state, dispatch }}>{children}</EdgeContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export function useEdge(): EdgeContextValue {
  const ctx = useContext(EdgeContext);
  if (!ctx) {
    throw new Error('useEdge must be used inside EdgeProvider');
  }
  return ctx;
}
