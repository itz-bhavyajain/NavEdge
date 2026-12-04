import React, { useCallback, useEffect, useRef, useState } from 'react';
import { EdgeProvider, useEdge } from './state/EdgeContext';
import { eventBus } from './state/eventBus';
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
import { BackupControls, useBackupScenario } from './components/dms/BackupSimulator';
import {
  BenchmarkRecorder,
  type BenchmarkSample,
  type GroundTruthClass,
} from './components/dms/BenchmarkRecorder';
import { RoadVisionShell } from './components/placeholders/RoadVisionShell';
import { MeshShell } from './components/placeholders/MeshShell';
import { CompanionShell } from './components/placeholders/CompanionShell';
import type { AlertLevel, AppTab, DriverState } from './types/edge';

const EdgeCockpit: React.FC = () => {
  const { state, dispatch } = useEdge();
  const [activeTab, setActiveTab] = useState<AppTab>('dms');
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [demoStarted, setDemoStarted] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [testLadderTier, setTestLadderTier] = useState<AlertLevel | null>(null);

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

  // Benchmark recorder refs
  const benchSamplesRef = useRef<BenchmarkSample[]>([]);
  const benchRecordingRef = useRef(false);
  const benchGtRef = useRef<GroundTruthClass>('NORMAL');

  const { videoRef, errorMessage: cameraError, startCamera } = useCamera();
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
    setDemoStarted(true);
    void startLivePipeline();
  }, [startLivePipeline]);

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
    onToggleDiagnostics: () =>
      dispatch({
        type: 'UPDATE_SETTINGS',
        payload: { diagnosticsOpen: !state.settings.diagnosticsOpen },
      }),
    onSwitchTab: setActiveTab,
    onToggleFullscreen: handleToggleFullscreen,
  });

  // Sync backupSignalRef.active when user toggles backupMode pill
  useEffect(() => {
    backupSignalRef.current.active = state.settings.backupMode;
  }, [state.settings.backupMode]);

  return (
    <UrgentFrame>
      <Header onOpenPrivacy={() => setPrivacyOpen(true)} />
      <TabBar activeTab={activeTab} onSelectTab={setActiveTab} />
      <PrivacyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      <main className="flex-1">
        {activeTab === 'dms' && (
          <div className="max-w-[1920px] mx-auto p-4 lg:p-6">
            {!demoStarted ? (
              <StartGate onStart={handleStartDemo} />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* Left Column (65% -> 8/12) */}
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
                  <DiagnosticsPanel hud={hud} samplesRef={sparklineRef} />
                  <Sparklines samplesRef={sparklineRef} />
                </div>

                {/* Right Column (35% -> 4/12) */}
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

                  <EventLog />
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'road' && <RoadVisionShell />}
        {activeTab === 'mesh' && <MeshShell />}
        {activeTab === 'companion' && <CompanionShell />}
      </main>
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
