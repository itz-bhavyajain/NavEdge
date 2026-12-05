import type { EnhancementMode } from '../vision/lowLightEnhance';
import type { LightingStressMode } from '../vision/lightingStress';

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
  voiceLanguage?: 'en-IN' | 'hi-IN';
  enhancementMode?: EnhancementMode;
  screenFillLight?: boolean;
  lightingStressMode?: LightingStressMode;
  lightingStressGlare?: boolean;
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

export type RoadInputSource = 'SIMULATOR' | 'VIDEO_UPLOAD' | 'EXTERNAL_CAMERA';

export type RoadScenarioId =
  | 'NORMAL_TRAFFIC'
  | 'TWO_WHEELER_CUT_IN'
  | 'STALLED_VEHICLE'
  | 'PEDESTRIAN_DUSK'
  | 'SAFE_PARALLEL_PASS'
  | 'DEFENSIVE_BRAKE'
  | 'LANE_DRIFT';

export interface RoadDetection {
  id: string;
  label: 'Pedestrian' | 'Two-Wheeler' | 'Vehicle';
  rawLabel: string;
  confidence: number;
  distanceM: number | null;
  ttcSeconds: number | null;
  inEgoCorridorPct: number;
  suppressedByImu: boolean;
  box: { x: number; y: number; w: number; h: number }; // normalized 0..1
}

export interface RoadSlice {
  source: RoadInputSource;
  activeScenario: RoadScenarioId;
  ttcSeconds: number | null;
  imu: { ax: number; ay: number; az: number; yawRate: number } | null;
  imuFilterEnabled: boolean;
  ttcWarningThresholdSec: number;
  overspeedLimitKmh: number;
  duskSim: boolean;
  suppressedCutIns: number;
  defensiveBrakesCount: number;
  roadLatencyMs: number;
  roadFps: number;
  roadDelegate: DelegateType;
  activeRoadAlert: string | null;
  detections: RoadDetection[];
}

export interface MeshHazard {
  id: string;
  type: 'Stalled Vehicle' | 'Waterlogging' | 'Roadblock / Dug-up Lane' | 'Queue Bottleneck';
  distanceM: number;
  corroborations: number;
  tokens: string[];
  status: 'UNVERIFIED' | 'VERIFIED';
  gridCell: string;
  ttlSec: number;
  createdAt: number;
}

export interface MqttLogEntry {
  id: string;
  timestamp: number;
  topic: string;
  status: 'PUBLISHED' | 'QUEUED_OFFLINE' | 'BLOCKED_SPOOF' | 'FLUSHED';
  payload: {
    gridCell: string;
    hazardType: string;
    corroborations: number;
    ttlSec: number;
    videoSaved: false;
  };
}

export interface MeshSlice {
  hazards: MeshHazard[];
  vehicles: Array<{ id: string; model: string; distanceM: number; lane: number; speedKmh: number }>;
  queuedMessages: Array<{
    id: string;
    topic: string;
    hazardType: MeshHazard['type'];
    distanceM: number;
    token: string;
    gridCell: string;
    createdAt: number;
  }>;
  mqttLog: MqttLogEntry[];
  spoofsBlocked: number;
  signalMode: 'NORMAL_30S' | 'ADAPTIVE_50S';
  approachingCount: number;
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
  cabinScore: number;
  roadScore: number;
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
  | { type: 'SET_ROAD_SCORE'; payload: number }
  | { type: 'SET_BENCHMARK_SUMMARY'; payload: BenchmarkSummary }
  | { type: 'UPDATE_ROAD'; payload: Partial<RoadSlice> }
  | { type: 'INCREMENT_ROAD_SUPPRESSION' }
  | { type: 'UPDATE_MESH'; payload: Partial<MeshSlice> }
  | { type: 'RESET_SESSION' };
