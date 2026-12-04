import React, { useEffect, useRef } from 'react';
import { Terminal } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { LiveTelemetrySnapshot, SparklineSample } from '../../hooks/useDmsLoop';
import type { EyeFusionMode } from '../../types/edge';

interface DiagnosticsPanelProps {
  hud: LiveTelemetrySnapshot;
  samplesRef: React.RefObject<SparklineSample[]>;
}

const FUSION_MODES: Array<{ value: EyeFusionMode; label: string }> = [
  { value: 'AND', label: 'AND (Default)' },
  { value: 'OR', label: 'OR' },
  { value: 'BLENDSHAPE_ONLY', label: 'BLENDSHAPE-ONLY' },
  { value: 'EAR_ONLY', label: 'EAR-ONLY' },
];

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({ hud, samplesRef }) => {
  const { state, dispatch } = useEdge();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const threshold = state.settings.opennessRatioThreshold;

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
