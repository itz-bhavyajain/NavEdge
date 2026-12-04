import React from 'react';
import { Sliders, Volume2, VolumeX, Crosshair, Glasses, PlayCircle, Mic, Terminal, AlertTriangle, RotateCcw, Gauge } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import { getScaledDistractionTimings, getScaledEyeClosureTiers } from '../../engine/thresholds';
import type { AlertLevel, DistractionSensitivity } from '../../types/edge';
import type { EyeWizardStep, MouthWizardStep } from '../../hooks/useDmsLoop';
import type { CoughStatus } from '../../hooks/useAudioCough';

interface CalibrationPanelProps {
  eyeWizardStep: EyeWizardStep;
  eyeCalWarning: string | null;
  mouthWizardStep: MouthWizardStep;
  poseCalibrating: boolean;
  glareDetected: boolean;
  coughStatus: CoughStatus;
  onCalibrateEyesGuided: () => void;
  onCalibrateMouthGuided: () => void;
  onCalibratePose: () => void;
  testLadderActiveTier: AlertLevel | null;
  onRunTestLadder: () => void;
}

const EYE_STEP_TEXT: Record<Exclude<EyeWizardStep, 'idle'>, string> = {
  open: 'Step 1/3: Look at screen with eyes open (3 s)...',
  blink: 'Step 2/3: Blink 3 times normally...',
  closed: 'Step 3/3: Keep eyes gently closed (2 s)...',
};

const MOUTH_STEP_TEXT: Record<Exclude<MouthWizardStep, 'idle'>, string> = {
  neutral: 'Step 1/2: Neutral mouth (2 s)...',
  yawn: 'Step 2/2: Open mouth wide like a yawn (2 s)...',
};

export const CalibrationPanel: React.FC<CalibrationPanelProps> = ({
  eyeWizardStep,
  eyeCalWarning,
  mouthWizardStep,
  poseCalibrating,
  glareDetected,
  coughStatus,
  onCalibrateEyesGuided,
  onCalibrateMouthGuided,
  onCalibratePose,
  testLadderActiveTier,
  onRunTestLadder,
}) => {
  const { state, dispatch } = useEdge();
  const { settings, vehicle } = state;
  const tiers = getScaledEyeClosureTiers(settings.microsleepHoldSec);
  const distTiers = getScaledDistractionTimings(
    settings.distractionSensitivity,
    vehicle.speedKmh,
    vehicle.parkingMode,
  );

  return (
    <div className="cockpit-card p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-cockpit-text">
          <Sliders className="w-4 h-4 text-cockpit-cyan" />
          <span>Sensitivity &amp; India Robustness</span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: { diagnosticsOpen: !settings.diagnosticsOpen },
              })
            }
            title="Shortcut [D]: Toggle Live Diagnostics"
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition-colors ${
              settings.diagnosticsOpen
                ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                : 'bg-white/5 border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Diag [D]</span>
          </button>

          <button
            type="button"
            onClick={() =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: { voiceAlertsOn: !settings.voiceAlertsOn },
              })
            }
            title="Shortcut [V]: Toggle Voice Alerts"
            className={`flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium border transition-colors ${
              settings.voiceAlertsOn
                ? 'bg-cockpit-cyan/15 border-cockpit-cyan/50 text-cockpit-cyan'
                : 'bg-white/5 border-cockpit-border text-cockpit-muted'
            }`}
          >
            {settings.voiceAlertsOn ? (
              <Volume2 className="w-3.5 h-3.5" />
            ) : (
              <VolumeX className="w-3.5 h-3.5" />
            )}
            <span>Voice: {settings.voiceAlertsOn ? 'ON' : 'OFF'}</span>
          </button>
        </div>
      </div>

      {/* Sliders */}
      <div className="space-y-3 text-xs">
        <div>
          <div className="flex justify-between mb-1 gap-2">
            <span className="text-cockpit-muted">
              Eye-closure sensitivity: <span className="text-cockpit-text">Less sensitive ← → More sensitive</span>
            </span>
            <span className="font-mono font-semibold tabular-nums text-cockpit-cyan shrink-0">
              {settings.opennessRatioThreshold.toFixed(2)}
            </span>
          </div>
          <input
            type="range"
            min={0.45}
            max={0.78}
            step={0.01}
            value={settings.opennessRatioThreshold}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: { opennessRatioThreshold: Number(e.target.value) },
              })
            }
            className="w-full accent-cyan-400"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-cockpit-muted">Microsleep Hold (Tier 1 / 2 / 3)</span>
            <span className="font-mono font-semibold tabular-nums text-cockpit-cyan">
              {tiers.tier1Chime}s / {tiers.tier2Voice}s / {tiers.tier3Urgent}s
            </span>
          </div>
          <input
            type="range"
            min={1.4}
            max={3.5}
            step={0.1}
            value={settings.microsleepHoldSec}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: { microsleepHoldSec: Number(e.target.value) },
              })
            }
            className="w-full accent-cyan-400"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-cockpit-muted">Alert Master Volume</span>
            <span className="font-mono font-semibold tabular-nums text-cockpit-text">
              {Math.round(settings.masterVolume * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.1}
            max={1.0}
            step={0.05}
            value={settings.masterVolume}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: { masterVolume: Number(e.target.value) },
              })
            }
            className="w-full accent-cyan-400"
          />
        </div>

        <div>
          <div className="flex justify-between mb-1">
            <span className="text-cockpit-muted">Distraction Sensitivity</span>
            <span className="font-mono font-semibold text-cockpit-cyan">
              {settings.distractionSensitivity}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(['Relaxed', 'Balanced', 'Strict'] as DistractionSensitivity[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() =>
                  dispatch({
                    type: 'UPDATE_SETTINGS',
                    payload: { distractionSensitivity: lvl },
                  })
                }
                className={`py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                  settings.distractionSensitivity === lvl
                    ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                    : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
                }`}
              >
                {lvl}
              </button>
            ))}
          </div>
          <div className="mt-1 text-[11px] font-mono text-cockpit-muted">
            Side: {distTiers.side.tier1Chime}s / {distTiers.side.tier2Voice}s /{' '}
            {distTiers.side.tier3Urgent}s • Down: {distTiers.down.tier1Chime}s /{' '}
            {distTiers.down.tier2Voice}s / {distTiers.down.tier3Urgent}s
          </div>
        </div>

        {/* Driving Context [SIMULATED] */}
        <div className="p-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-2">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-medium text-cockpit-text">
              <Gauge className="w-3.5 h-3.5 text-cockpit-cyan" />
              <span>Driving Context [SIMULATED]</span>
            </span>
            <button
              type="button"
              onClick={() =>
                dispatch({
                  type: 'UPDATE_VEHICLE',
                  payload: { parkingMode: !vehicle.parkingMode },
                })
              }
              className={`px-2 py-0.5 rounded border text-[11px] font-medium ${
                vehicle.parkingMode
                  ? 'bg-cockpit-amber/20 border-cockpit-amber text-cockpit-amber'
                  : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
              }`}
            >
              Parking / Reversing: {vehicle.parkingMode ? 'ON' : 'OFF'}
            </button>
          </div>
          <div>
            <div className="flex justify-between mb-0.5 text-[11px]">
              <span className="text-cockpit-muted">
                Vehicle speed (simulated OBD — production: OBD-II / TCU [PROPOSED])
              </span>
              <span className="font-mono font-semibold text-cockpit-cyan shrink-0 ml-2">
                {vehicle.speedKmh} km/h
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={120}
              step={2}
              value={vehicle.speedKmh}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_VEHICLE',
                  payload: { speedKmh: Number(e.target.value) },
                })
              }
              className="w-full accent-cyan-400"
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => dispatch({ type: 'RESET_THRESHOLDS' })}
          className="w-full flex items-center justify-center gap-1.5 py-1.5 rounded-xl bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan/50 text-xs text-cockpit-muted hover:text-cockpit-text transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset thresholds to defaults</span>
        </button>
      </div>

      {/* Guided Calibration Wizards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <button
          type="button"
          onClick={onCalibrateEyesGuided}
          disabled={eyeWizardStep !== 'idle'}
          className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan/60 text-xs font-medium text-cockpit-text disabled:opacity-60 transition-colors"
        >
          <Crosshair className="w-3.5 h-3.5 text-cockpit-cyan shrink-0" />
          <span>{eyeWizardStep !== 'idle' ? 'Calibrating...' : 'Calibrate Eyes (guided)'}</span>
        </button>

        <button
          type="button"
          onClick={onCalibrateMouthGuided}
          disabled={mouthWizardStep !== 'idle'}
          className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan/60 text-xs font-medium text-cockpit-text disabled:opacity-60 transition-colors"
        >
          <Crosshair className="w-3.5 h-3.5 text-cockpit-amber shrink-0" />
          <span>{mouthWizardStep !== 'idle' ? 'Calibrating...' : 'Calibrate Mouth (guided)'}</span>
        </button>

        <button
          type="button"
          onClick={onCalibratePose}
          disabled={poseCalibrating}
          className="flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-xl bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan/60 text-xs font-medium text-cockpit-text disabled:opacity-60 transition-colors"
        >
          <Crosshair className="w-3.5 h-3.5 text-cockpit-emerald shrink-0" />
          <span>{poseCalibrating ? 'Calibrating...' : 'Neutral Pose (3 s)'}</span>
        </button>
      </div>

      {eyeWizardStep !== 'idle' && (
        <div className="p-2.5 rounded-xl bg-cockpit-cyan/15 border border-cockpit-cyan/50 text-xs text-cockpit-cyan font-medium">
          {EYE_STEP_TEXT[eyeWizardStep]}
        </div>
      )}
      {eyeCalWarning && (
        <div className="p-2.5 rounded-xl bg-cockpit-amber/15 border border-cockpit-amber/50 text-xs text-cockpit-amber flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{eyeCalWarning}</span>
        </div>
      )}
      {mouthWizardStep !== 'idle' && (
        <div className="p-2.5 rounded-xl bg-cockpit-amber/15 border border-cockpit-amber/50 text-xs text-cockpit-amber font-medium">
          {MOUTH_STEP_TEXT[mouthWizardStep]}
        </div>
      )}

      {/* Spectacles / Glare Compensation */}
      <div className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-2 text-xs">
        <label className="flex items-center justify-between gap-2 cursor-pointer">
          <span className="flex items-center gap-2 font-medium text-cockpit-text">
            <Glasses className="w-4 h-4 text-cockpit-cyan" />
            <span>Spectacles / Glare Compensation</span>
          </span>
          <input
            type="checkbox"
            checked={settings.spectaclesCompensation}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: { spectaclesCompensation: e.target.checked },
              })
            }
            className="w-4 h-4 accent-cyan-400"
          />
        </label>
        {settings.spectaclesCompensation && glareDetected && (
          <p className="text-[11px] text-cockpit-amber font-medium">
            Glare detected — using blendshape-weighted detection
          </p>
        )}
        {settings.spectaclesCompensation && (
          <p className="text-[11px] text-cockpit-cyan">
            Median-of-3 spike rejection + asymmetric reopen smoothing — validated against Indian
            driver interviews <span className="font-mono">[PROPOSED further field validation]</span>
          </p>
        )}
        <p className="text-[11px] text-cockpit-muted">
          Sunglasses: Eyes occluded → falls back to head-pose-only monitoring; production uses
          940nm IR <span className="font-mono">[PROPOSED]</span>.
        </p>
      </div>

      {/* Optional Cabin Audio Awareness (Cough Detection) */}
      <div className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-2 text-xs">
        <div className="flex items-center justify-between gap-2">
          <label
            className="flex items-center gap-2 font-medium text-cockpit-text cursor-pointer"
            title="Uses local MediaPipe YAMNet in volatile RAM only. Never records, stores, or transcribes audio."
          >
            <Mic className="w-4 h-4 text-cockpit-cyan" />
            <span>Cabin Audio Awareness (cough detection)</span>
            <span className="px-1.5 py-0.5 rounded bg-cockpit-emerald/15 text-cockpit-emerald text-[10px] font-mono">
              [LIVE AI]
            </span>
          </label>
          <input
            type="checkbox"
            checked={settings.audioCoughEnabled}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: { audioCoughEnabled: e.target.checked },
              })
            }
            className="w-4 h-4 accent-cyan-400"
          />
        </div>

        {settings.audioCoughEnabled && (
          <div className="space-y-2 pt-1">
            <div className="flex items-center justify-between">
              <span className="px-2 py-0.5 rounded bg-cockpit-emerald/15 border border-cockpit-emerald/40 font-mono text-[11px] text-cockpit-emerald">
                MIC: RAM-ONLY • {state.metrics.audioSecondsStored} s STORED
              </span>
              <span className="text-[11px] font-mono text-cockpit-muted">
                {coughStatus.lastLabel ? `${coughStatus.lastLabel} (${coughStatus.lastScore.toFixed(2)})` : 'Listening...'}
              </span>
            </div>
            <div>
              <div className="flex justify-between mb-0.5 text-[11px]">
                <span className="text-cockpit-muted">Cough Score Threshold</span>
                <span className="font-mono text-cockpit-cyan">{settings.coughSensitivity.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.25}
                max={0.85}
                step={0.05}
                value={settings.coughSensitivity}
                onChange={(e) =>
                  dispatch({
                    type: 'UPDATE_SETTINGS',
                    payload: { coughSensitivity: Number(e.target.value) },
                  })
                }
                className="w-full accent-cyan-400"
              />
            </div>
            {coughStatus.error && (
              <p className="text-[11px] text-cockpit-amber">{coughStatus.error}</p>
            )}
          </div>
        )}

        <p className="text-[11px] text-cockpit-muted">
          Audio signals are advisory only and never trigger URGENT alerts. Production: dedicated
          cabin microphone <span className="font-mono">[PROPOSED]</span>.
        </p>
      </div>

      {/* Test Escalation Ladder */}
      <div className="pt-1 border-t border-cockpit-border/70 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onRunTestLadder}
            title="Shortcut [T]: Test Escalation Ladder"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-cockpit-cyan/15 border border-cockpit-cyan/50 text-cockpit-cyan hover:bg-cockpit-cyan/25 text-xs font-semibold transition-colors"
          >
            <PlayCircle className="w-4 h-4" />
            <span>Test Escalation Ladder [T]</span>
          </button>

          <div className="flex items-center gap-1 text-[10px] font-mono">
            {(['CHIME', 'VOICE', 'URGENT'] as AlertLevel[]).map((lvl, idx) => {
              const active = testLadderActiveTier === lvl;
              return (
                <span
                  key={lvl}
                  className={`px-2 py-1 rounded border transition-all ${
                    active
                      ? lvl === 'URGENT'
                        ? 'bg-cockpit-coral text-white border-cockpit-coral font-bold'
                        : 'bg-cockpit-amber text-cockpit-bg border-cockpit-amber font-bold'
                      : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
                  }`}
                >
                  {idx + 1}.{lvl}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
