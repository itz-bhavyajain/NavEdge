import React from 'react';
import { Eye, Moon, Bot, RefreshCw, AlertTriangle, Sun } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { LiveTelemetrySnapshot, BackupSignalInput } from '../../hooks/useDmsLoop';
import type { ModelLoadStage } from '../../hooks/useFaceLandmarker';
import { LoadingOverlay } from './LoadingOverlay';
import { HudStrip } from './HudStrip';
import { BackupSimulatorCanvas } from './BackupSimulator';

interface CameraStageProps {
  videoRef: React.RefObject<HTMLVideoElement>;
  overlayCanvasRef: React.RefObject<HTMLCanvasElement>;
  hud: LiveTelemetrySnapshot;
  modelStage: ModelLoadStage;
  modelProgress: number;
  errorBanner: string | null;
  onRetryCamera: () => void;
  backupSignalRef: React.MutableRefObject<BackupSignalInput>;
  backupScenario:
    | 'NORMAL'
    | 'MICROSLEEP'
    | 'EYES_COVERED'
    | 'YAWN'
    | 'YAWN_HAND_OVER_MOUTH'
    | 'COUGH'
    | 'PHONE_ON_EAR'
    | 'PHONE_LOOK_DOWN'
    | 'LOOK_AWAY_FACE_LOST'
    | 'SHOULDER_CHECK'
    | 'NORMAL_BLINK';
}

export const CameraStage: React.FC<CameraStageProps> = ({
  videoRef,
  overlayCanvasRef,
  hud,
  modelStage,
  modelProgress,
  errorBanner,
  onRetryCamera,
  backupSignalRef,
  backupScenario,
}) => {
  const { state, dispatch } = useEdge();
  const { settings } = state;
  const isBackup = settings.backupMode;
  const vq = hud.visionQuality;
  const fillLightOn = Boolean(settings.screenFillLight);

  const vqColor =
    vq.qualityLabel === 'Good'
      ? 'border-cockpit-emerald/50 text-cockpit-emerald'
      : vq.qualityLabel === 'Fair'
        ? 'border-cockpit-amber/60 text-cockpit-amber'
        : 'border-cockpit-coral/70 text-cockpit-coral';

  return (
    <div
      className={`relative aspect-video w-full rounded-[16px] overflow-hidden bg-cockpit-card transition-all ${
        fillLightOn
          ? 'ring-[14px] ring-amber-50/95 border-4 border-white shadow-[0_0_55px_rgba(255,248,230,0.65)]'
          : 'border border-cockpit-cyan/50 shadow-cyan-glow'
      }`}
    >
      {/* Top-Left Pill Toggles */}
      <div className="absolute top-3 left-3 z-20 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'UPDATE_SETTINGS',
              payload: { showLandmarks: !settings.showLandmarks },
            })
          }
          title="Shortcut [M]: Toggle FaceMesh Landmarks"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium backdrop-blur-md border transition-colors ${
            settings.showLandmarks
              ? 'bg-cockpit-cyan/25 border-cockpit-cyan text-white'
              : 'bg-cockpit-bg/75 border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>FaceMesh Landmarks</span>
        </button>

        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'UPDATE_SETTINGS',
              payload: { nightIrSim: !settings.nightIrSim },
            })
          }
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium backdrop-blur-md border transition-colors ${
            settings.nightIrSim
              ? 'bg-cockpit-amber/25 border-cockpit-amber text-cockpit-amber'
              : 'bg-cockpit-bg/75 border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Moon className="w-3.5 h-3.5" />
          <span>Night / IR Sim [SIMULATED]</span>
        </button>

        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'UPDATE_SETTINGS',
              payload: { backupMode: !settings.backupMode },
            })
          }
          title="Shortcut [B]: Toggle Demo Backup Mode"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium backdrop-blur-md border transition-colors ${
            isBackup
              ? 'bg-cockpit-amber/25 border-cockpit-amber text-cockpit-amber'
              : 'bg-cockpit-bg/75 border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Bot className="w-3.5 h-3.5" />
          <span>Demo Backup Mode</span>
        </button>

        <button
          type="button"
          onClick={() =>
            dispatch({
              type: 'UPDATE_SETTINGS',
              payload: { screenFillLight: !fillLightOn },
            })
          }
          title="Soft bright border to illuminate face in a dark room during demos"
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium backdrop-blur-md border transition-colors ${
            fillLightOn
              ? 'bg-amber-100/90 border-white text-slate-900'
              : 'bg-cockpit-bg/75 border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Sun className="w-3.5 h-3.5" />
          <span>Fill-light [DEMO AID]</span>
        </button>

        <span
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-cockpit-bg/85 backdrop-blur-md border ${vqColor}`}
        >
          <span>
            Vision quality: {vq.qualityLabel} · {vq.reason}
          </span>
        </span>

        <span className="px-2 py-1 rounded-full text-[11px] font-mono bg-cockpit-bg/85 border border-cockpit-border text-cockpit-cyan">
          {hud.monitoringLevel}
        </span>

        {hud.needsConditionCalibration && (
          <span className="px-2 py-1 rounded-full text-[11px] font-mono bg-cockpit-amber/20 border border-cockpit-amber text-cockpit-amber">
            Calibrate for {hud.activeConditionKey.replace('__', ' + ')}
          </span>
        )}
      </div>

      {/* Poor quality / IR recommendation banner */}
      {!isBackup && hud.poorQualityBanner && (
        <div className="absolute bottom-14 left-3 right-3 z-20 px-3.5 py-2 rounded-xl bg-cockpit-bg/90 border border-cockpit-amber text-amber-200 text-xs font-semibold backdrop-blur-md shadow-lg">
          {hud.poorQualityBanner}
        </div>
      )}

      {/* Night/IR Production Badge */}
      {settings.nightIrSim && (
        <div className="absolute top-12 left-3 z-20 px-2.5 py-1 rounded-lg bg-cockpit-bg/85 border border-cockpit-amber/50 text-cockpit-amber text-[11px] font-mono">
          Production: 940nm Cabin IR Sensor [SIMULATED]
        </div>
      )}

      {/* Tinted Sunglasses Warning */}
      {!isBackup && hud.faceDetected && hud.sunglassesDetected && (
        <div className="absolute top-12 right-3 z-20 max-w-sm px-3 py-1.5 rounded-xl bg-cockpit-amber/20 border border-cockpit-amber text-cockpit-amber text-xs font-semibold backdrop-blur-md">
          Tinted sunglasses detected — Eye tracking and drowsiness alerts may not be accurate. Kindly
          make sure the eyes are visible.
        </div>
      )}

      {/* Low FPS Warning & Framing Hint */}
      <div className="absolute top-3 right-3 z-20 flex flex-col items-end gap-1.5 pointer-events-none">
        {hud.lowFpsWarning && (
          <div className="px-2.5 py-1 rounded-lg bg-cockpit-amber/20 border border-cockpit-amber text-cockpit-amber text-xs font-semibold">
            Low FPS ({hud.fps}) — detection delayed
          </div>
        )}
        {!isBackup && hud.faceDetected && hud.faceOffCenter && (
          <div className="px-2.5 py-1 rounded-lg bg-cockpit-bg/85 border border-cockpit-cyan/60 text-cockpit-cyan text-xs font-medium">
            Centre your face for best accuracy [LIVE AI]
          </div>
        )}
      </div>

      {/* Error Banner with Retry */}
      {errorBanner && (
        <div className="absolute top-14 right-3 left-3 sm:left-auto sm:max-w-md z-20 p-2.5 rounded-xl bg-cockpit-amber/15 border border-cockpit-amber/60 backdrop-blur-md flex items-center justify-between gap-2 text-xs text-cockpit-amber">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={onRetryCamera}
            className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-lg bg-cockpit-amber text-cockpit-bg font-semibold hover:bg-amber-400"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry live camera</span>
          </button>
        </div>
      )}

      {/* Live Video (mirrored for natural viewing; math stays un-mirrored) */}
      <video
        ref={videoRef}
        playsInline
        muted
        className={`w-full h-full object-cover -scale-x-100 ${
          isBackup ? 'hidden' : 'block'
        } ${settings.nightIrSim ? 'night-ir-filter' : ''}`}
      />

      {/* 2D Overlay Canvas */}
      <canvas
        ref={overlayCanvasRef}
        width={640}
        height={480}
        className={`pointer-events-none absolute inset-0 w-full h-full ${
          isBackup ? 'hidden' : 'block'
        }`}
      />

      {/* Demo Backup Mode Synthetic Avatar */}
      <BackupSimulatorCanvas
        active={isBackup}
        scenario={backupScenario}
        signalRef={backupSignalRef}
        nightIrSim={settings.nightIrSim}
      />

      {/* No Face Banner */}
      {!isBackup && modelStage === 'ready' && state.driverState === 'NO_FACE' && (
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center pointer-events-none z-10">
          <div className="px-4 py-2 rounded-xl bg-cockpit-bg/85 border border-cockpit-amber/60 text-cockpit-amber text-sm font-semibold">
            Driver not detected / camera blocked
          </div>
        </div>
      )}

      {/* Loading Overlay */}
      {!isBackup && <LoadingOverlay stage={modelStage} progressPercent={modelProgress} />}

      {/* Floating Bottom HUD */}
      <HudStrip
        hud={hud}
        delegate={state.delegate}
        isBackupMode={isBackup}
        framesSavedToDisk={state.metrics.framesSavedToDisk}
      />
    </div>
  );
};
