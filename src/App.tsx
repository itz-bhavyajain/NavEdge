import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { EdgeProvider, useEdge } from './state/EdgeContext';
import { eventBus } from './state/eventBus';
import {
  loadPoseProfile,
  loadSharedConfig,
  mergeSharedConfig,
  publishSharedConfig,
  subscribeSharedConfig,
} from './state/syncChannel';
import { applyPersonalPoseProfile, type PersonalPoseProfile } from './vision/poseProfile';
import { PrivacyGuard } from './privacy/PrivacyGuard';
import { AlertEngine } from './audio/AlertEngine';
import { useCamera } from './hooks/useCamera';
import { useFaceLandmarker } from './hooks/useFaceLandmarker';
import { useHandLandmarker } from './hooks/useHandLandmarker';
import { useAudioCough } from './hooks/useAudioCough';
import { useDmsLoop, type BackupSignalInput } from './hooks/useDmsLoop';
import { useHotkeys } from './hooks/useHotkeys';
import { UrgentFrame } from './components/shell/UrgentFrame';
import { Header } from './components/shell/Header';
import { TabBar } from './components/shell/TabBar';
import { PrivacyModal } from './components/shell/PrivacyModal';
import { StartGate } from './components/dms/StartGate';
import { CameraStage } from './components/dms/CameraStage';
import { AlertBanner } from './components/dms/AlertBanner';
import { Sparklines } from './components/dms/Sparklines';
import { DiagnosticsPanel } from './components/dms/DiagnosticsPanel';
import { DetectionsChips } from './components/dms/DetectionsChips';
import { DriverStateCard } from './components/dms/DriverStateCard';
import { CalibrationPanel } from './components/dms/CalibrationPanel';
import { EventLog } from './components/dms/EventLog';
import { BackupControls } from './components/dms/BackupSimulator';
import { useBackupScenario } from './components/dms/useBackupScenario';
import {
  BenchmarkRecorder,
  type BenchmarkSample,
  type GroundTruthClass,
} from './components/dms/BenchmarkRecorder';
import { DriverCameraStage } from './components/driver/DriverCameraStage';
import { DriverAlertBanner } from './components/driver/DriverAlertBanner';
import { DriverStageSimpleCard } from './components/driver/DriverStageSimpleCard';
import { DriverDetectionsSimple } from './components/driver/DriverDetectionsSimple';
import { AttentionBar } from './components/driver/AttentionBar';
import { DriverVehicleBar } from './components/driver/DriverVehicleBar';
import { PoseTrainingStudio } from './components/admin/PoseTrainingStudio';
import { ModelLicenseCard } from './components/admin/ModelLicenseCard';
import { PitchCheatSheet } from './components/admin/PitchCheatSheet';
import { RobustnessMatrixPanel } from './components/admin/RobustnessMatrixPanel';
import { WhyIrCard } from './components/admin/WhyIrCard';
import { PreFlightCheck } from './components/shell/PreFlightCheck';
import { TabErrorBoundary } from './components/shell/TabErrorBoundary';
import { GuidedDemoOverlay } from './components/shell/GuidedDemoOverlay';
import { speechEngine } from './audio/speech';

const RoadVisionTab = lazy(() =>
  import('./components/road/RoadVisionTab').then((m) => ({ default: m.RoadVisionTab })),
);
const MeshTab = lazy(() =>
  import('./components/mesh/MeshTab').then((m) => ({ default: m.MeshTab })),
);
const CompanionTab = lazy(() =>
  import('./components/companion/CompanionTab').then((m) => ({ default: m.CompanionTab })),
);

const TabLoadingSkeleton: React.FC<{ label: string }> = ({ label }) => (
  <div className="max-w-[1920px] mx-auto p-6">
    <div className="cockpit-card p-8 text-center space-y-2 animate-pulse">
      <div className="text-sm font-semibold text-cockpit-cyan">Loading {label}...</div>
      <div className="text-xs text-cockpit-muted">100% local offline bundle</div>
    </div>
  </div>
);
import {
  computeAdaptiveSignalMode,
  flushQueuedPings,
  queueOrPublishPing,
} from './engine/meshEngine';
import type { AlertLevel, AppTab, DriverState } from './types/edge';

function detectRouteMode(): 'driver' | 'admin' {
  if (typeof window === 'undefined') return 'driver';
  const path = window.location.pathname.toLowerCase();
  const hash = window.location.hash.toLowerCase();
  if (path === '/admin' || path.startsWith('/admin/') || hash.startsWith('#/admin')) {
    return 'admin';
  }
  return 'driver';
}

const EdgeCockpit: React.FC = () => {
  const { state, dispatch } = useEdge();
  const [routeMode, setRouteMode] = useState<'driver' | 'admin'>(detectRouteMode);
  const [activeTab, setActiveTab] = useState<AppTab>('dms');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [guidedDemoOpen, setGuidedDemoOpen] = useState(false);
  const [demoStarted, setDemoStarted] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [testLadderTier, setTestLadderTier] = useState<AlertLevel | null>(null);
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [poseProfile, setPoseProfile] = useState<PersonalPoseProfile>(loadPoseProfile);

  const applyingRemoteSyncRef = useRef(false);

  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const backupSignalRef = useRef<BackupSignalInput>({
    active: false,
    faceDetected: true,
    avgEar: 0.3,
    blinkBlendshape: 0.05,
    mar: 0.12,
    jawOpen: 0.05,
    yawDeg: 0,
    pitchDeg: 0,
    rollDeg: 0,
  });

  const benchSamplesRef = useRef<BenchmarkSample[]>([]);
  const benchRecordingRef = useRef(false);
  const benchGtRef = useRef<GroundTruthClass>('NORMAL');

  const handleCameraStreamEnded = useCallback(() => {
    dispatch({ type: 'UPDATE_SETTINGS', payload: { backupMode: true } });
    setErrorBanner('Live camera stream ended unexpectedly — switched to Demo Backup Mode.');
    dispatch({
      type: 'PUSH_EVENT',
      payload: {
        module: 'SYSTEM',
        severity: 'INFO',
        title: 'Camera stream ended — switched to Demo Backup Mode',
        detail: 'Use Retry live camera to reconnect.',
        latencyMs: null,
        suppressedByFilter: false,
      },
    });
  }, [dispatch]);

  const {
    videoRef,
    errorMessage: cameraError,
    capabilitiesReport,
    startCamera,
    reattachStream,
    updateDarkFrameRate,
  } = useCamera(handleCameraStreamEnded);

  useEffect(() => {
    reattachStream();
  }, [activeTab, routeMode, demoStarted, reattachStream]);

  // Global unhandled promise rejection resilience
  useEffect(() => {
    const onUnhandled = (event: PromiseRejectionEvent) => {
      event.preventDefault();
      const reason =
        event.reason instanceof Error ? event.reason.message : String(event.reason ?? 'Unknown error');
      dispatch({
        type: 'PUSH_EVENT',
        payload: {
          module: 'SYSTEM',
          severity: 'INFO',
          title: 'Recovered background promise rejection',
          detail: reason.slice(0, 140),
          latencyMs: null,
          suppressedByFilter: false,
        },
      });
    };
    window.addEventListener('unhandledrejection', onUnhandled);
    return () => window.removeEventListener('unhandledrejection', onUnhandled);
  }, [dispatch]);
  const {
    landmarkerRef,
    stage: modelStage,
    progressPercent: modelProgress,
    errorMessage: modelError,
    initLandmarker,
  } = useFaceLandmarker();
  const { handLandmarkerRef, initHandLandmarker } = useHandLandmarker();
  const { coughStatus, simulateCough } = useAudioCough();
  const { scenario: backupScenario, triggerScenario } = useBackupScenario();

  // Route listener (/ vs /admin or #/admin)
  useEffect(() => {
    const onNav = () => setRouteMode(detectRouteMode());
    window.addEventListener('popstate', onNav);
    window.addEventListener('hashchange', onNav);
    return () => {
      window.removeEventListener('popstate', onNav);
      window.removeEventListener('hashchange', onNav);
    };
  }, []);

  // Apply initial shared config on mount
  useEffect(() => {
    const saved = loadSharedConfig();
    if (saved) {
      applyingRemoteSyncRef.current = true;
      const merged = mergeSharedConfig(state.settings, state.vehicle, saved);
      dispatch({ type: 'UPDATE_SETTINGS', payload: merged.settings });
      dispatch({ type: 'UPDATE_VEHICLE', payload: merged.vehicle });
      if (merged.isOnline !== undefined) {
        dispatch({ type: 'SET_ONLINE', payload: merged.isOnline });
      }
      if (saved.roadConfig) {
        dispatch({ type: 'UPDATE_ROAD', payload: saved.roadConfig });
      }
      if (saved.meshState) {
        dispatch({ type: 'UPDATE_MESH', payload: saved.meshState });
      }
      if (saved.poseProfile) {
        setPoseProfile(saved.poseProfile);
      }
    }
    const localProfile = saved?.poseProfile ?? poseProfile;
    const applied = applyPersonalPoseProfile(localProfile);
    dispatch({
      type: 'UPDATE_SETTINGS',
      payload: {
        leftEarBaseline: applied.leftEarBaseline,
        rightEarBaseline: applied.rightEarBaseline,
        opennessRatioThreshold: applied.opennessRatioThreshold,
        marThreshold: applied.marThreshold,
        spectaclesCompensation: localProfile.activeGlassesMode === 'withGlasses',
      },
    });
    window.setTimeout(() => {
      applyingRemoteSyncRef.current = false;
    }, 50);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live cross-tab sync (/admin <-> /)
  useEffect(() => {
    return subscribeSharedConfig((payload) => {
      applyingRemoteSyncRef.current = true;
      const merged = mergeSharedConfig(state.settings, state.vehicle, payload);
      dispatch({ type: 'UPDATE_SETTINGS', payload: merged.settings });
      dispatch({ type: 'UPDATE_VEHICLE', payload: merged.vehicle });
      if (payload.isOnline !== undefined) {
        dispatch({ type: 'SET_ONLINE', payload: payload.isOnline });
      }
      if (payload.roadConfig) {
        dispatch({ type: 'UPDATE_ROAD', payload: payload.roadConfig });
      }
      if (payload.meshState) {
        dispatch({ type: 'UPDATE_MESH', payload: payload.meshState });
      }
      if (payload.poseProfile) {
        setPoseProfile(payload.poseProfile);
        const applied = applyPersonalPoseProfile(payload.poseProfile);
        dispatch({
          type: 'UPDATE_SETTINGS',
          payload: {
            leftEarBaseline: applied.leftEarBaseline,
            rightEarBaseline: applied.rightEarBaseline,
            opennessRatioThreshold: applied.opennessRatioThreshold,
            marThreshold: applied.marThreshold,
            spectaclesCompensation: payload.poseProfile.activeGlassesMode === 'withGlasses',
          },
        });
      }
      window.setTimeout(() => {
        applyingRemoteSyncRef.current = false;
      }, 50);
    });
  }, [dispatch, state.settings, state.vehicle]);

  // Publish from /admin whenever settings, vehicle, roadConfig, meshState, or online state changes
  useEffect(() => {
    if (routeMode !== 'admin' || applyingRemoteSyncRef.current) return;
    const ts = publishSharedConfig({
      source: 'admin',
      settings: state.settings,
      vehicle: state.vehicle,
      isOnline: state.isOnline,
      roadConfig: {
        imuFilterEnabled: state.road.imuFilterEnabled,
        ttcWarningThresholdSec: state.road.ttcWarningThresholdSec,
        overspeedLimitKmh: state.road.overspeedLimitKmh,
        duskSim: state.road.duskSim,
      },
      meshState: {
        hazards: state.mesh.hazards,
        spoofsBlocked: state.mesh.spoofsBlocked,
      },
    });
    setSyncedAt(ts);
  }, [
    routeMode,
    state.settings,
    state.vehicle,
    state.isOnline,
    state.road.imuFilterEnabled,
    state.road.ttcWarningThresholdSec,
    state.road.overspeedLimitKmh,
    state.road.duskSim,
    state.mesh.hazards,
    state.mesh.spoofsBlocked,
  ]);

  // Keep latest state ref for eventBus bridge
  const stateRef = useRef(state);
  stateRef.current = state;

  // Bridge Module 2 (Road Vision) -> Module 3A (V2V/V2I Mesh)
  useEffect(() => {
    return eventBus.on('road:stalled-vehicle', (payload) => {
      const cur = stateRef.current;
      const result = queueOrPublishPing(
        cur.isOnline,
        cur.mesh.hazards,
        cur.mesh.queuedMessages,
        {
          type: 'Stalled Vehicle',
          distanceM: Math.round(payload.distanceM),
          token: 'EGO-SWIFT-01',
          gridCell: payload.gridCell || 'MUM-POWAI-G14',
          timestamp: payload.timestamp,
        },
      );
      dispatch({
        type: 'UPDATE_MESH',
        payload: {
          hazards: result.hazards,
          queuedMessages: result.queuedMessages,
          mqttLog: [result.mqttEntry, ...cur.mesh.mqttLog].slice(0, 40),
        },
      });
      dispatch({
        type: 'PUSH_EVENT',
        payload: {
          timestamp: payload.timestamp,
          module: 'MESH',
          severity: cur.isOnline ? 'CHIME' : 'INFO',
          title: cur.isOnline ? 'V2V Stalled Vehicle Ping' : 'V2V Ping Queued Offline',
          detail: cur.isOnline
            ? `Auto-published Stalled Vehicle (${Math.round(payload.distanceM)} m) to V2V Mesh`
            : `Offline: queued Stalled Vehicle ping (${Math.round(payload.distanceM)} m) for V2V sync`,
          latencyMs: null,
          suppressedByFilter: false,
        },
      });
    });
  }, [dispatch]);

  // Flush queued V2V pings when network is restored (false -> true)
  const prevOnlineRef = useRef(state.isOnline);
  useEffect(() => {
    const wasOnline = prevOnlineRef.current;
    prevOnlineRef.current = state.isOnline;
    if (!wasOnline && state.isOnline && state.mesh.queuedMessages.length > 0) {
      const flushed = flushQueuedPings(state.mesh.hazards, state.mesh.queuedMessages);
      const approachingCount = flushed.hazards.filter(
        (h) => h.status === 'VERIFIED' && h.distanceM <= 500,
      ).length;
      dispatch({
        type: 'UPDATE_MESH',
        payload: {
          hazards: flushed.hazards,
          queuedMessages: [],
          mqttLog: [...flushed.mqttEntries, ...state.mesh.mqttLog].slice(0, 40),
          signalMode: computeAdaptiveSignalMode(approachingCount),
        },
      });
      dispatch({
        type: 'PUSH_EVENT',
        payload: {
          timestamp: Date.now(),
          module: 'MESH',
          severity: 'CHIME',
          title: 'V2V Queue Flushed',
          detail: `Network restored — ${flushed.flushedCount} queued V2V pings flushed`,
          latencyMs: null,
          suppressedByFilter: false,
        },
      });
    }
  }, [state.isOnline, state.mesh.queuedMessages, state.mesh.hazards, state.mesh.mqttLog, dispatch]);

  const handleUpdatePoseProfile = useCallback(
    (next: PersonalPoseProfile) => {
      setPoseProfile(next);
      const applied = applyPersonalPoseProfile(next);
      dispatch({
        type: 'UPDATE_SETTINGS',
        payload: {
          leftEarBaseline: applied.leftEarBaseline,
          rightEarBaseline: applied.rightEarBaseline,
          opennessRatioThreshold: applied.opennessRatioThreshold,
          marThreshold: applied.marThreshold,
          spectaclesCompensation: next.activeGlassesMode === 'withGlasses',
        },
      });
      const ts = publishSharedConfig({
        source: 'admin',
        poseProfile: next,
        settings: {
          leftEarBaseline: applied.leftEarBaseline,
          rightEarBaseline: applied.rightEarBaseline,
          opennessRatioThreshold: applied.opennessRatioThreshold,
          marThreshold: applied.marThreshold,
          spectaclesCompensation: next.activeGlassesMode === 'withGlasses',
        },
      });
      setSyncedAt(ts);
    },
    [dispatch],
  );

  // Sync PrivacyGuard blocked-save counter into EdgeContext
  useEffect(() => {
    const syncCount = (count: number) => {
      dispatch({ type: 'UPDATE_METRICS', payload: { framesSavedToDisk: count } });
    };
    syncCount(PrivacyGuard.getFramesSavedToDisk());
    return PrivacyGuard.subscribe(syncCount);
  }, [dispatch]);

  const handleBenchmarkSample = useCallback(
    (s: {
      timestampMs: number;
      ear: number;
      mar: number;
      yaw: number;
      pitch: number;
      latencyMs: number;
      driverState: DriverState;
    }) => {
      if (!benchRecordingRef.current) return;
      benchSamplesRef.current.push({
        ...s,
        groundTruth: benchGtRef.current,
      });
    },
    [],
  );

  const {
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
  } = useDmsLoop({
    started: demoStarted,
    videoRef,
    overlayCanvasRef,
    landmarkerRef,
    handLandmarkerRef,
    backupSignalRef,
    coughActiveNow: coughStatus.coughActiveNow,
    audioLatencyMs: coughStatus.audioLatencyMs,
    poseProfile,
    onDarkModeChange: updateDarkFrameRate,
    onBenchmarkSample: handleBenchmarkSample,
  });

  const startLivePipeline = useCallback(async () => {
    setErrorBanner(null);
    dispatch({ type: 'UPDATE_SETTINGS', payload: { backupMode: false } });
    backupSignalRef.current.active = false;

    const [camOk, delegate] = await Promise.all([
      startCamera(),
      initLandmarker(),
      initHandLandmarker(),
    ]);

    if (delegate) {
      dispatch({ type: 'SET_DELEGATE', payload: delegate });
    }

    if (!camOk || !delegate) {
      const reason =
        cameraError ||
        modelError ||
        (!camOk
          ? 'Camera unavailable. Switched to Demo Backup Mode.'
          : 'FaceLandmarker model failed to load. Switched to Demo Backup Mode.');
      setErrorBanner(reason);
      dispatch({ type: 'UPDATE_SETTINGS', payload: { backupMode: true } });
      dispatch({ type: 'SET_DELEGATE', payload: 'SIMULATED' });
      backupSignalRef.current.active = true;

      dispatch({
        type: 'PUSH_EVENT',
        payload: {
          module: 'SYSTEM',
          severity: 'INFO',
          title: 'Auto-switched to Demo Backup Mode',
          detail: reason,
          latencyMs: null,
          suppressedByFilter: false,
        },
      });
    } else {
      dispatch({
        type: 'PUSH_EVENT',
        payload: {
          module: 'DMS',
          severity: 'INFO',
          title: `Live Cabin DMS active (${delegate} delegate)`,
          detail: 'Local MediaPipe FaceLandmarker warmed up and running in RAM',
          latencyMs: null,
          suppressedByFilter: false,
        },
      });
    }
  }, [cameraError, dispatch, initHandLandmarker, initLandmarker, modelError, startCamera]);

  const handleStartDemo = useCallback(() => {
    AlertEngine.unlock();
    // On Main Driver View (/), enable Cabin Audio Awareness (Cough Detection) ON by default
    if (routeMode === 'driver') {
      dispatch({ type: 'UPDATE_SETTINGS', payload: { audioCoughEnabled: true } });
    }
    setDemoStarted(true);
    void startLivePipeline();
  }, [dispatch, routeMode, startLivePipeline]);

  const handleRunTestLadder = useCallback(() => {
    AlertEngine.runTestLadder(
      state.settings.voiceAlertsOn,
      state.settings.masterVolume,
      (level, message) => {
        setTestLadderTier(level);
        dispatch({
          type: 'SET_ALERT',
          payload: {
            level,
            message,
            source: 'Test Escalation Ladder',
            timestamp: Date.now(),
            isTest: true,
          },
        });
        dispatch({
          type: 'PUSH_EVENT',
          payload: {
            module: 'DMS',
            severity: level,
            title: message,
            detail: 'Test Escalation Ladder (excluded from Safety Score)',
            latencyMs: 0,
            suppressedByFilter: false,
            isTest: true,
          },
        });
      },
      () => {
        setTestLadderTier(null);
        dispatch({ type: 'CLEAR_ALERT' });
      },
    );
  }, [dispatch, state.settings.masterVolume, state.settings.voiceAlertsOn]);

  const handleToggleOffline = useCallback(() => {
    const nextOnline = !state.isOnline;
    dispatch({ type: 'SET_ONLINE', payload: nextOnline });
    eventBus.emit('system:network-change', { isOnline: nextOnline, timestamp: Date.now() });
    dispatch({
      type: 'PUSH_EVENT',
      payload: {
        module: 'SYSTEM',
        severity: 'INFO',
        title: nextOnline
          ? 'Network restored — queued items flushed [SIMULATED]'
          : 'Rural No-Network Mode active — Offline Core running [SIMULATED]',
        detail: nextOnline
          ? '4G link recovered; V2V/V2I mesh queue synced'
          : '4G dropped; Cabin DMS & local alerts continue at full on-device speed',
        latencyMs: null,
        suppressedByFilter: false,
      },
    });
  }, [dispatch, state.isOnline]);

  const handleToggleBackup = useCallback(() => {
    const next = !state.settings.backupMode;
    dispatch({ type: 'UPDATE_SETTINGS', payload: { backupMode: next } });
    backupSignalRef.current.active = next;
    if (next) {
      dispatch({ type: 'SET_DELEGATE', payload: 'SIMULATED' });
    }
  }, [dispatch, state.settings.backupMode]);

  const handleToggleFullscreen = useCallback(() => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen().catch(() => {});
    } else {
      void document.exitFullscreen().catch(() => {});
    }
  }, []);

  useHotkeys({
    enabled: demoStarted,
    activeTab,
    onTestLadder: handleRunTestLadder,
    onToggleVoice: () =>
      dispatch({
        type: 'UPDATE_SETTINGS',
        payload: { voiceAlertsOn: !state.settings.voiceAlertsOn },
      }),
    onToggleLandmarks: () =>
      dispatch({
        type: 'UPDATE_SETTINGS',
        payload: { showLandmarks: !state.settings.showLandmarks },
      }),
    onToggleOffline: handleToggleOffline,
    onToggleBackupMode: handleToggleBackup,
    onToggleDiagnostics: () => {
      if (routeMode === 'admin') {
        dispatch({
          type: 'UPDATE_SETTINGS',
          payload: { diagnosticsOpen: !state.settings.diagnosticsOpen },
        });
      }
    },
    onToggleReverse: () =>
      dispatch({
        type: 'UPDATE_VEHICLE',
        payload: { gear: state.vehicle.gear === 'REVERSE' ? 'DRIVE' : 'REVERSE' },
      }),
    onTogglePark: () =>
      dispatch({
        type: 'UPDATE_VEHICLE',
        payload: { gear: state.vehicle.gear === 'PARK' ? 'DRIVE' : 'PARK' },
      }),
    onSpeedDelta: (delta) => {
      if (state.vehicle.gear === 'PARK') return; // Realistic: speed locked at 0 in Park gear
      dispatch({
        type: 'UPDATE_VEHICLE',
        payload: {
          speedKmh: Math.max(0, Math.min(120, state.vehicle.speedKmh + delta)),
        },
      });
    },
    onSwitchTab: setActiveTab,
    onToggleFullscreen: handleToggleFullscreen,
  });

  useEffect(() => {
    backupSignalRef.current.active = state.settings.backupMode;
  }, [state.settings.backupMode]);

  useEffect(() => {
    speechEngine.setLanguage(state.settings.voiceLanguage ?? 'en-IN');
  }, [state.settings.voiceLanguage]);

  return (
    <UrgentFrame>
      <Header
        onOpenPrivacy={() => setPrivacyOpen(true)}
        routeMode={routeMode}
        syncedAt={syncedAt}
        onStartGuidedDemo={() => {
          if (!demoStarted) void handleStartDemo();
          setGuidedDemoOpen(true);
        }}
      />
      <TabBar activeTab={activeTab} onSelectTab={setActiveTab} />
      <PrivacyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      <main className="flex-1 pb-20">
        <div className={activeTab === 'dms' ? '' : 'hidden'}>
          <TabErrorBoundary tabName="Cabin DMS">
            <div className="max-w-[1920px] mx-auto p-4 lg:p-6">
                {!demoStarted ? (
                <StartGate
                  onStart={handleStartDemo}
                  onStartGuidedDemo={() => {
                    void handleStartDemo();
                    setGuidedDemoOpen(true);
                  }}
                />
              ) : routeMode === 'driver' ? (
              /* === MAIN DRIVER VIEW (/) — Clean Automotive OEM Cockpit === */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-8 space-y-4">
                  <DriverCameraStage
                    videoRef={videoRef}
                    overlayCanvasRef={overlayCanvasRef}
                    hud={hud}
                    modelStage={modelStage}
                    modelProgress={modelProgress}
                    backupSignalRef={backupSignalRef}
                  />
                  <DriverAlertBanner />
                </div>

                <div className="lg:col-span-4 space-y-4">
                  <DriverStageSimpleCard />
                  <DriverDetectionsSimple hud={hud} coughStatus={coughStatus} />
                  <AttentionBar hud={hud} />
                  <DriverVehicleBar />
                </div>
              </div>
            ) : (
              /* === ADMIN / TESTING LAB VIEW (/admin) — Full Engineering Console === */
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                <div className="lg:col-span-8 space-y-4">
                  <CameraStage
                    videoRef={videoRef}
                    overlayCanvasRef={overlayCanvasRef}
                    hud={hud}
                    modelStage={modelStage}
                    modelProgress={modelProgress}
                    errorBanner={errorBanner}
                    onRetryCamera={() => void startLivePipeline()}
                    backupSignalRef={backupSignalRef}
                    backupScenario={backupScenario}
                  />

                  <AlertBanner />
                  <DiagnosticsPanel
                    hud={hud}
                    samplesRef={sparklineRef}
                    cameraCapabilities={capabilitiesReport}
                  />
                  <Sparklines samplesRef={sparklineRef} />
                  <RobustnessMatrixPanel
                    hud={hud}
                    activeAlertTimestamp={state.activeCabinAlert?.timestamp ?? null}
                  />
                </div>

                <div className="lg:col-span-4 space-y-4">
                  <DriverStateCard hud={hud} />

                  <DetectionsChips
                    hud={hud}
                    audioEnabled={state.settings.audioCoughEnabled}
                    coughStatus={coughStatus}
                  />

                  <BackupControls
                    active={state.settings.backupMode}
                    scenario={backupScenario}
                    onTriggerScenario={triggerScenario}
                    onSimulateCough={simulateCough}
                  />

                  <PoseTrainingStudio
                    profile={poseProfile}
                    latestFeatureRef={latestFeatureRef}
                    onUpdateProfile={handleUpdatePoseProfile}
                  />

                  <CalibrationPanel
                    eyeWizardStep={eyeWizardStep}
                    eyeCalWarning={eyeCalWarning}
                    mouthWizardStep={mouthWizardStep}
                    poseCalibrating={poseCalibrating}
                    glareDetected={hud.glareDetected}
                    coughStatus={coughStatus}
                    onCalibrateEyesGuided={startGuidedEyeCalibration}
                    onCalibrateMouthGuided={startGuidedMouthCalibration}
                    onCalibratePose={startPoseCalibration}
                    testLadderActiveTier={testLadderTier}
                    onRunTestLadder={handleRunTestLadder}
                  />

                  <BenchmarkRecorder
                    samplesRef={benchSamplesRef}
                    recordingRef={benchRecordingRef}
                    groundTruthRef={benchGtRef}
                  />

                  <PreFlightCheck />
                  <WhyIrCard />
                  <ModelLicenseCard />
                  <PitchCheatSheet />
                  <EventLog />
                </div>
              </div>
            )}
            </div>
          </TabErrorBoundary>
        </div>

        {activeTab === 'road' && (
          <TabErrorBoundary tabName="Road Vision">
            <Suspense fallback={<TabLoadingSkeleton label="Road Vision" />}>
              <RoadVisionTab routeMode={routeMode} />
            </Suspense>
          </TabErrorBoundary>
        )}
        {activeTab === 'mesh' && (
          <TabErrorBoundary tabName="V2V / V2I Mesh">
            <Suspense fallback={<TabLoadingSkeleton label="V2V / V2I Mesh" />}>
              <MeshTab routeMode={routeMode} />
            </Suspense>
          </TabErrorBoundary>
        )}
        {activeTab === 'companion' && (
          <TabErrorBoundary tabName="Companion & Benchmarks">
            <Suspense fallback={<TabLoadingSkeleton label="Companion & Benchmarks" />}>
              <CompanionTab />
            </Suspense>
          </TabErrorBoundary>
        )}
      </main>
      <GuidedDemoOverlay
        active={guidedDemoOpen}
        onClose={() => setGuidedDemoOpen(false)}
        onSelectTab={setActiveTab}
        onTriggerBackupScenario={(s) => triggerScenario(s, 3200)}
      />
    </UrgentFrame>
  );
};

export default function App() {
  return (
    <EdgeProvider>
      <EdgeCockpit />
    </EdgeProvider>
  );
}
