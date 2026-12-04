export type EdgeModule = 'DMS' | 'ROAD' | 'MESH' | 'APP' | 'SYSTEM';

export type EventSeverity = 'INFO' | 'CHIME' | 'VOICE' | 'URGENT' | 'SUPPRESSED';

export type AlertLevel = 'CHIME' | 'VOICE' | 'URGENT';

export type DriverState = 'NO_FACE' | 'ALERT' | 'FATIGUED' | 'DROWSY' | 'DISTRACTED';

export type DelegateType = 'GPU' | 'CPU' | 'SIMULATED' | 'INITIALIZING';

export type EyeFusionMode = 'AND' | 'OR' | 'BLENDSHAPE_ONLY' | 'EAR_ONLY';

export type DistractionSensitivity = 'Relaxed' | 'Balanced' | 'Strict';

export type AppTab = 'dms' | 'road' | 'mesh' | 'companion';

export interface EdgeEvent {
  id: string;
  timestamp: number;
  module: EdgeModule;
  severity: EventSeverity;
  title: string;
  detail: string;
  latencyMs: number | null;
  suppressedByFilter: boolean;
  isTest?: boolean;
}

export interface EdgeMetrics {
  avgLatencyMs: number;
  p95LatencyMs: number;
  fps: number;
  totalAlerts: number;
  drowsinessEvents: number;
  distractionEvents: number;
  yawnEvents: number;
  suppressedFalseAlarms: number;
  framesProcessed: number;
  framesSavedToDisk: number;
  audioSecondsStored: number;
}

export interface ActiveCabinAlert {
  level: AlertLevel;
  message: string;
  source: string;
  timestamp: number;
  isTest?: boolean;
}

export interface EdgeSettings {
  voiceAlertsOn: boolean;
  masterVolume: number;
  earThreshold: number;
  opennessRatioThreshold: number;
  leftEarBaseline: number;
  rightEarBaseline: number;
  marThreshold: number;
  fusionMode: EyeFusionMode;
  distractionSensitivity: DistractionSensitivity;
  microsleepHoldSec: number;
  spectaclesCompensation: boolean;
  showLandmarks: boolean;
  nightIrSim: boolean;
  backupMode: boolean;
  diagnosticsOpen: boolean;
  audioCoughEnabled: boolean;
  coughSensitivity: number;
}

export interface SuppressionBreakdown {
  naturalBlink: number;
  shoulderCheck: number;
  briefLookDown: number;
  landmarkJitter: number;
  talkingFilter: number;
  eyeClosureDuringYawn: number;
  adjustingGlasses: number;
}

export interface BenchmarkSummary {
  f1Score: number | null;
  accuracy: number | null;
  falseAlertsPerHour: number | null;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  lastRecordedAt: number | null;
}

// Reserved slices for Module 2 & Module 3 (typed empty defaults)
export interface RoadSlice {
  ttcSeconds: number | null;
  imu: { ax: number; ay: number; az: number; yawRate: number } | null;
  detections: Array<{
    id: string;
    label: string;
    confidence: number;
    distanceM: number | null;
  }>;
}

export interface MeshSlice {
  hazards: Array<{ id: string; type: string; distanceM: number; corroboratedBy: number }>;
  vehicles: Array<{ id: string; distanceM: number }>;
  queuedMessages: Array<{ id: string; topic: string; createdAt: number }>;
}

export interface AppSlice {
  tripScore: number | null;
}

export type VehicleGear = 'DRIVE' | 'REVERSE' | 'PARK';

export interface VehicleSlice {
  speedKmh: number;
  parkingMode: boolean; // true when reversing
  gear: VehicleGear;
}

export interface EdgeState {
  isOnline: boolean;
  safetyScore: number;
  eventLog: EdgeEvent[];
  metrics: EdgeMetrics;
  suppressionBreakdown: SuppressionBreakdown;
  activeCabinAlert: ActiveCabinAlert | null;
  settings: EdgeSettings;
  vehicle: VehicleSlice;
  driverState: DriverState;
  delegate: DelegateType;
  benchmarkSummary: BenchmarkSummary;
  sessionStartMs: number;
  road: RoadSlice;
  mesh: MeshSlice;
  app: AppSlice;
}

export type EdgeAction =
  | { type: 'SET_ONLINE'; payload: boolean }
  | { type: 'PUSH_EVENT'; payload: Omit<EdgeEvent, 'id' | 'timestamp'> & { timestamp?: number } }
  | { type: 'CLEAR_EVENTS' }
  | { type: 'UPDATE_METRICS'; payload: Partial<EdgeMetrics> }
  | { type: 'INCREMENT_ALERT_METRIC'; payload: 'DROWSINESS' | 'DISTRACTION' | 'YAWN' | 'NO_FACE' }
  | { type: 'INCREMENT_SUPPRESSION'; payload: keyof SuppressionBreakdown }
  | { type: 'SET_ALERT'; payload: ActiveCabinAlert }
  | { type: 'CLEAR_ALERT' }
  | { type: 'UPDATE_SETTINGS'; payload: Partial<EdgeSettings> }
  | { type: 'RESET_THRESHOLDS' }
  | { type: 'UPDATE_VEHICLE'; payload: Partial<VehicleSlice> }
  | { type: 'SET_DRIVER_STATE'; payload: DriverState }
  | { type: 'SET_DELEGATE'; payload: DelegateType }
  | { type: 'ADJUST_SCORE'; payload: number }
  | { type: 'SET_BENCHMARK_SUMMARY'; payload: BenchmarkSummary }
  | { type: 'RESET_SESSION' };
