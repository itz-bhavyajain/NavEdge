import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { LiveTelemetrySnapshot, SparklineSample } from '../../hooks/useDmsLoop';
import type { CameraCapabilitiesReport } from '../../hooks/useCamera';
import type { EyeFusionMode } from '../../types/edge';
import type { EnhancementMode } from '../../vision/lowLightEnhance';
import { LIGHTING_STRESS_LABELS, type LightingStressMode } from '../../vision/lightingStress';

interface DiagnosticsPanelProps {
  hud: LiveTelemetrySnapshot;
  samplesRef: React.RefObject<SparklineSample[]>;
  cameraCapabilities?: CameraCapabilitiesReport;
}

const FUSION_MODES: Array<{ value: EyeFusionMode; label: string }> = [
  { value: 'AND', label: 'AND (Default)' },
  { value: 'OR', label: 'OR' },
  { value: 'BLENDSHAPE_ONLY', label: 'BLENDSHAPE-ONLY' },
  { value: 'EAR_ONLY', label: 'EAR-ONLY' },
];

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({
  hud,
  samplesRef,
  cameraCapabilities,
}) => {
  const { state, dispatch } = useEdge();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const threshold = state.settings.opennessRatioThreshold;
  const [stressOffSnapshot, setStressOffSnapshot] = useState<LiveTelemetrySnapshot['stressStats'] | null>(null);
  const [stressOnSnapshot, setStressOnSnapshot] = useState<LiveTelemetrySnapshot['stressStats'] | null>(null);

  useEffect(() => {
    if (!state.settings.diagnosticsOpen) return;

    const id = window.setInterval(() => {
      const canvas = canvasRef.current;
      const samples = samplesRef.current;
      if (!canvas || !samples) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Threshold horizontal dashed line (openness ratio range 0.2 .. 1.3)
      const normThresh = Math.max(0, Math.min(1, (threshold - 0.2) / 1.1));
      const threshY = h - normThresh * (h - 8) - 4;
      ctx.strokeStyle = '#EF4444';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, threshY);
      ctx.lineTo(w, threshY);
      ctx.stroke();
      ctx.setLineDash([]);

      if (samples.length < 2) return;
      const now = samples[samples.length - 1]!.t;
      const start = now - 10_000;
      const recent = samples.filter((s) => s.t >= start);
      if (recent.length < 2) return;

      ctx.strokeStyle = '#06B6D4';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      recent.forEach((s, idx) => {
        const x = Math.max(0, Math.min(w, ((s.t - start) / 10_000) * w));
        const norm = Math.max(0, Math.min(1, (s.opennessRatio - 0.2) / 1.1));
        const y = h - norm * (h - 8) - 4;
        if (idx === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    }, 100);

    return () => clearInterval(id);
  }, [state.settings.diagnosticsOpen, samplesRef, threshold]);

  if (!state.settings.diagnosticsOpen) return null;

  return (
    <div className="cockpit-card-active p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-cockpit-cyan">
          <Terminal className="w-4 h-4" />
          <span>Live DMS Diagnostics [D]</span>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          <span className="text-cockpit-muted">Fusion:</span>
          {FUSION_MODES.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() =>
                dispatch({ type: 'UPDATE_SETTINGS', payload: { fusionMode: m.value } })
              }
              className={`px-2 py-0.5 rounded border font-mono text-[11px] ${
                state.settings.fusionMode === m.value
                  ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                  : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
        <div className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-[10px] text-cockpit-muted">Raw EAR (L / R)</div>
          <div>
            {hud.rawLeftEar.toFixed(3)} / {hud.rawRightEar.toFixed(3)}
          </div>
        </div>
        <div className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-[10px] text-cockpit-muted">Smoothed EAR</div>
          <div className="text-cockpit-cyan">{hud.avgEar.toFixed(3)}</div>
        </div>
        <div className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-[10px] text-cockpit-muted">Openness (EAR/Base)</div>
          <div className={hud.opennessRatio < threshold ? 'text-cockpit-coral' : 'text-cockpit-emerald'}>
            {hud.opennessRatio.toFixed(2)} (thr {threshold.toFixed(2)})
          </div>
        </div>
        <div className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-[10px] text-cockpit-muted">Blink Blend (L / R)</div>
          <div>
            {hud.eyeBlinkLeft.toFixed(2)} / {hud.eyeBlinkRight.toFixed(2)}
          </div>
        </div>
        <div className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-[10px] text-cockpit-muted">eyeClosed / Timer</div>
          <div className={hud.eyeClosed ? 'text-cockpit-coral' : 'text-cockpit-emerald'}>
            {String(hud.eyeClosed).toUpperCase()} • {hud.eyeClosureSec.toFixed(2)}s
          </div>
        </div>
        <div className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-[10px] text-cockpit-muted">jawOpen / MAR</div>
          <div>
            {hud.jawOpen.toFixed(2)} / {hud.mar.toFixed(2)}
          </div>
        </div>
        <div className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-[10px] text-cockpit-muted">mouthOccluded / Yawn</div>
          <div>
            {String(hud.mouthOccluded)} • {hud.yawnOpenSec.toFixed(2)}s
          </div>
        </div>
        <div className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-[10px] text-cockpit-muted">Hand / Glare / Hand ms</div>
          <div>
            {String(hud.handDetected)} / {String(hud.glareDetected)} /{' '}
            {hud.handLatencyMs.toFixed(1)}ms
          </div>
        </div>
      </div>

      {/* Performance Profiler */}
      <div className="p-3 rounded-xl bg-cockpit-bg/80 border border-cockpit-border space-y-2 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-cockpit-text">Performance Breakdown</span>
          <span className="font-mono text-cockpit-cyan">{hud.perf.bottleneckVerdict}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-[11px] tabular-nums">
          <div>Face: {hud.perf.faceMs} ms</div>
          <div>Hand: {hud.perf.handMs} ms</div>
          <div>Audio: {hud.perf.audioMs} ms</div>
          <div>Overlay: {hud.perf.overlayMs} ms</div>
          <div>Glare: {hud.perf.glareMs} ms</div>
          <div>Enhance: {hud.perf.enhanceMs} ms</div>
          <div>React Sync: {hud.perf.reactSyncMs} ms</div>
          <div>Total Frame: {hud.perf.totalFrameMs} ms</div>
          <div>Real FPS (2s): {hud.perf.realFps}</div>
        </div>
        <div className="flex flex-wrap justify-between gap-2 text-[11px] font-mono text-cockpit-muted">
          <span>
            Last gap &gt;400ms:{' '}
            {hud.trace.lastFrameGapMs !== null ? `${hud.trace.lastFrameGapMs} ms` : 'None'}
          </span>
          <span>Adjusting glasses: {hud.trace.lastAdjustingGlassesDebug}</span>
        </div>
      </div>

      {/* Part 1, 2, 4: Vision Quality, Camera Capabilities & Enhancement A/B */}
      <div className="p-2.5 rounded-lg bg-cockpit-bg/70 border border-cockpit-border space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-cockpit-cyan">
            Vision Quality &amp; Low-Light Pipeline [LIVE AI]
          </span>
          <span className="font-mono text-[11px] text-cockpit-muted">
            Level: <strong className="text-cockpit-text">{hud.monitoringLevel}</strong> • Condition:{' '}
            {hud.activeConditionKey.replace('__', ' + ')} • Adapt Base:{' '}
            {hud.adaptiveEarBaseline.toFixed(3)}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
          <div>
            Light: <strong className="text-cockpit-text">{hud.visionQuality.lightLevel}</strong>
          </div>
          <div>
            Score: <strong className="text-cockpit-text">{hud.visionQuality.qualityScore.toFixed(2)}</strong> ({hud.visionQuality.qualityLabel})
          </div>
          <div>
            EyeQ: <strong className="text-cockpit-text">{hud.visionQuality.eyeRegionQuality.toFixed(2)}</strong>
          </div>
          <div>
            MouthQ: <strong className="text-cockpit-text">{hud.visionQuality.mouthRegionQuality.toFixed(2)}</strong>
          </div>
          <div>
            Lum: {hud.visionQuality.frameStats.meanLuminance.toFixed(0)} • Contrast:{' '}
            {hud.visionQuality.frameStats.contrast.toFixed(0)}
          </div>
          <div>
            Stability: {hud.visionQuality.landmarkStability.toFixed(2)}
          </div>
          <div>
            Enhance: {hud.enhancementActive ? 'ACTIVE' : 'BYPASS'}
          </div>
          <div>
            Cam FPS floor: {cameraCapabilities?.darkFloorActive ? '15 (DARK)' : '24'}
          </div>
        </div>
        {cameraCapabilities && (
          <div className="text-[11px] font-mono text-cockpit-muted">
            Camera caps applied: exp={cameraCapabilities.exposureModeApplied ?? 'n/a'}, comp=
            {cameraCapabilities.exposureCompensationApplied ?? 'n/a'}, wb=
            {cameraCapabilities.whiteBalanceApplied ?? 'n/a'}, fps=
            {cameraCapabilities.frameRateApplied ?? 'n/a'}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="text-cockpit-muted">Enhancement A/B:</span>
          {(['auto', 'off', 'force'] as EnhancementMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => dispatch({ type: 'UPDATE_SETTINGS', payload: { enhancementMode: mode } })}
              className={`px-2 py-0.5 rounded border font-mono uppercase ${
                (state.settings.enhancementMode ?? 'auto') === mode
                  ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                  : 'border-cockpit-border text-cockpit-muted'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Part 5: Lighting Stress Test [SIMULATED] */}
      <div className="p-2.5 rounded-lg bg-cockpit-bg/70 border border-cockpit-amber/40 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-cockpit-amber">
            Lighting Stress Test [SIMULATED]
          </span>
          <span className="text-[10px] font-mono text-cockpit-muted">
            Simulated low light via software degradation — production uses 940 nm cabin IR [PROPOSED]
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            aria-label="Lighting stress mode"
            value={state.settings.lightingStressMode ?? 'NORMAL'}
            onChange={(e) =>
              dispatch({
                type: 'UPDATE_SETTINGS',
                payload: { lightingStressMode: e.target.value as LightingStressMode },
              })
            }
            className="bg-cockpit-card border border-cockpit-border rounded-lg px-2 py-1 text-xs text-cockpit-text"
          >
            {(Object.keys(LIGHTING_STRESS_LABELS) as LightingStressMode[]).map((m) => (
              <option key={m} value={m}>
                {LIGHTING_STRESS_LABELS[m]}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-[11px] text-cockpit-text cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(state.settings.lightingStressGlare)}
              onChange={(e) =>
                dispatch({
                  type: 'UPDATE_SETTINGS',
                  payload: { lightingStressGlare: e.target.checked },
                })
              }
            />
            <span>Eyewear glare overlay</span>
          </label>
          <button
            type="button"
            onClick={() => setStressOffSnapshot(hud.stressStats)}
            className="px-2 py-0.5 rounded border border-cockpit-border text-[11px] font-mono text-cockpit-muted hover:text-white"
          >
            Capture Enh OFF
          </button>
          <button
            type="button"
            onClick={() => setStressOnSnapshot(hud.stressStats)}
            className="px-2 py-0.5 rounded border border-cockpit-cyan/50 text-[11px] font-mono text-cockpit-cyan hover:bg-cockpit-cyan/10"
          >
            Capture Enh ON
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono tabular-nums">
          <div>Face-found: {hud.stressStats.faceFoundRate}%</div>
          <div>EAR noise: {hud.stressStats.meanEarNoise.toFixed(4)}</div>
          <div>Blend agree: {hud.stressStats.blendshapeAgreement}%</div>
          <div>Model lat: {hud.stressStats.avgLatencyMs} ms</div>
        </div>
        {(stressOffSnapshot || stressOnSnapshot) && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono pt-1 border-t border-cockpit-border/50">
            <div className="text-cockpit-muted">
              Enh OFF:{' '}
              {stressOffSnapshot
                ? `Face ${stressOffSnapshot.faceFoundRate}% · Noise ${stressOffSnapshot.meanEarNoise.toFixed(4)} · Agree ${stressOffSnapshot.blendshapeAgreement}% · ${stressOffSnapshot.avgLatencyMs} ms`
                : 'Not captured'}
            </div>
            <div className="text-cockpit-emerald">
              Enh ON:{' '}
              {stressOnSnapshot
                ? `Face ${stressOnSnapshot.faceFoundRate}% · Noise ${stressOnSnapshot.meanEarNoise.toFixed(4)} · Agree ${stressOnSnapshot.blendshapeAgreement}% · ${stressOnSnapshot.avgLatencyMs} ms`
                : 'Not captured'}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-1">
        <div className="flex justify-between text-[11px] text-cockpit-muted">
          <span>10-Second Openness Ratio (Cyan) vs Threshold (Red Dashed)</span>
          <span className="font-mono">
            {hud.landmarksUnreliable ? 'UNRELIABLE EAR JUMP -> BLENDSHAPE' : 'OK'} •{' '}
            <span
              className={
                hud.voiceStatus === 'FAILED'
                  ? 'text-cockpit-coral'
                  : hud.voiceStatus === 'OK'
                    ? 'text-cockpit-emerald'
                    : 'text-cockpit-muted'
              }
              title={hud.voiceDetail}
            >
              Voice: {hud.voiceStatus}
              {hud.voiceStartLatencyMs !== null ? ` (${hud.voiceStartLatencyMs} ms)` : ''}
            </span>
          </span>
        </div>
        <canvas
          ref={canvasRef}
          width={640}
          height={72}
          className="w-full h-[72px] rounded-lg bg-cockpit-bg border border-cockpit-border"
        />
      </div>

      {/* Alert Decision Trace */}
      <div className="pt-2 border-t border-cockpit-border/70 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-cockpit-text">Alert Decision Trace</span>
          <span className="font-mono text-[11px] text-cockpit-muted">
            Face: {hud.trace.faceFound ? 'FOUND' : 'LOST'} ({hud.trace.timeSinceLastFaceSec.toFixed(1)}s)
            {' • '}Last Pose: yaw {hud.trace.lastKnownYawDeg.toFixed(0)}°, pitch{' '}
            {hud.trace.lastKnownPitchDeg.toFixed(0)}°
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-[11px] font-mono tabular-nums text-left border-collapse">
            <thead>
              <tr className="text-cockpit-muted border-b border-cockpit-border">
                <th className="py-1 pr-2">Detector</th>
                <th className="py-1 pr-2">Value</th>
                <th className="py-1 pr-2">Timer / Next</th>
                <th className="py-1">Status Reason</th>
              </tr>
            </thead>
            <tbody>
              {hud.trace.detectors.map((d) => (
                <tr key={d.name} className="border-b border-cockpit-border/40">
                  <td className="py-1 pr-2 text-cockpit-text">{d.name}</td>
                  <td className="py-1 pr-2 text-cockpit-muted">{d.value}</td>
                  <td className="py-1 pr-2 text-cockpit-cyan">
                    {d.timerSec.toFixed(1)}s / {d.nextThresholdSec !== null ? `${d.nextThresholdSec.toFixed(1)}s` : '--'}
                  </td>
                  <td
                    className={`py-1 ${
                      d.statusReason.startsWith('FIRED')
                        ? 'text-cockpit-coral font-bold'
                        : d.statusReason.startsWith('BLOCKED')
                          ? 'text-cockpit-amber'
                          : d.statusReason.startsWith('Waiting')
                            ? 'text-cockpit-cyan'
                            : 'text-cockpit-muted'
                    }`}
                  >
                    {d.statusReason}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {hud.trace.recentDecisions.length > 0 && (
          <div className="max-h-24 overflow-y-auto rounded-lg bg-cockpit-bg/80 border border-cockpit-border p-2 space-y-0.5 text-[11px] font-mono text-cockpit-muted">
            {hud.trace.recentDecisions.map((line, idx) => (
              <div key={idx}>{line}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
