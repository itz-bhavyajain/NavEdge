import React from 'react';
import { ShieldCheck, Cpu } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { LiveTelemetrySnapshot, BackupSignalInput } from '../../hooks/useDmsLoop';
import type { ModelLoadStage } from '../../hooks/useFaceLandmarker';
import { LoadingOverlay } from '../dms/LoadingOverlay';
import { BackupSimulatorCanvas } from '../dms/BackupSimulator';

interface DriverCameraStageProps {
  videoRef: React.RefObject<HTMLVideoElement>;
  overlayCanvasRef: React.RefObject<HTMLCanvasElement>;
  hud: LiveTelemetrySnapshot;
  modelStage: ModelLoadStage;
  modelProgress: number;
  backupSignalRef: React.MutableRefObject<BackupSignalInput>;
}

export const DriverCameraStage: React.FC<DriverCameraStageProps> = ({
  videoRef,
  overlayCanvasRef,
  hud,
  modelStage,
  modelProgress,
  backupSignalRef,
}) => {
  const { state } = useEdge();
  const isBackup = state.settings.backupMode;

  return (
    <div className="relative aspect-video w-full rounded-[16px] overflow-hidden bg-cockpit-card border border-cockpit-cyan/50 shadow-cyan-glow">
      {/* Subtle status pill (no FPS / latency debug numbers) */}
      <div className="absolute top-3 left-3 z-20 flex items-center gap-2">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-cockpit-bg/80 backdrop-blur-md border border-cockpit-cyan/40 text-cockpit-cyan">
          <Cpu className="w-3.5 h-3.5" />
          <span>{isBackup ? 'DEMO BACKUP' : 'LIVE AI • ON-DEVICE'}</span>
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-cockpit-bg/80 backdrop-blur-md border border-cockpit-emerald/40 text-cockpit-emerald">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>RAM-ONLY</span>
        </span>
      </div>

      {/* Tinted Sunglasses Warning */}
      {!isBackup && hud.faceDetected && hud.sunglassesDetected && (
        <div className="absolute bottom-3 left-3 right-3 z-20 px-3.5 py-2 rounded-xl bg-cockpit-bg/90 border border-cockpit-amber text-amber-200 text-xs font-semibold backdrop-blur-md shadow-lg">
          Tinted sunglasses detected — Eye tracking and drowsiness alerts may not be accurate. Kindly
          make sure the eyes are visible.
        </div>
      )}

      {/* Framing Hint (only when off-centre) */}
      {!isBackup && hud.faceDetected && hud.faceOffCenter && (
        <div className="absolute top-3 right-3 z-20 px-3 py-1 rounded-lg bg-cockpit-bg/85 border border-cockpit-cyan/60 text-cockpit-cyan text-xs font-medium pointer-events-none">
          Centre your face for best accuracy
        </div>
      )}

      <video
        ref={videoRef}
        playsInline
        muted
        className={`w-full h-full object-cover -scale-x-100 ${
          isBackup ? 'hidden' : 'block'
        } ${state.settings.nightIrSim ? 'night-ir-filter' : ''}`}
      />

      <canvas
        ref={overlayCanvasRef}
        width={640}
        height={480}
        className={`pointer-events-none absolute inset-0 w-full h-full ${
          isBackup ? 'hidden' : 'block'
        }`}
      />

      <BackupSimulatorCanvas
        active={isBackup}
        scenario="NORMAL"
        signalRef={backupSignalRef}
        nightIrSim={state.settings.nightIrSim}
      />

      {!isBackup && modelStage === 'ready' && state.driverState === 'NO_FACE' && (
        <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 flex justify-center pointer-events-none z-10">
          <div className="px-4 py-2 rounded-xl bg-cockpit-bg/85 border border-cockpit-amber/60 text-cockpit-amber text-sm font-semibold">
            Driver not detected — please face the cabin camera
          </div>
        </div>
      )}

      {!isBackup && <LoadingOverlay stage={modelStage} progressPercent={modelProgress} />}
    </div>
  );
};
