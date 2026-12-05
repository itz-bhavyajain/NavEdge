import React, { useEffect, useRef, useState } from 'react';
import { Play, Square, Download, CheckCircle2 } from 'lucide-react';
import type { LiveTelemetrySnapshot } from '../../hooks/useDmsLoop';
import type { MonitoringLevel } from '../../engine/degradationLadder';
import {
  aggregateMatrixCell,
  exportMatrixCsv,
  loadRobustnessMatrix,
  MATRIX_TASKS,
  saveRobustnessMatrixCell,
  type MatrixEyewear,
  type MatrixLighting,
  type MatrixTaskId,
  type MatrixTrialSample,
  type RobustnessMatrixSummary,
} from '../../engine/robustnessMatrix';

interface RobustnessMatrixPanelProps {
  hud: LiveTelemetrySnapshot;
  activeAlertTimestamp: number | null;
}

const LIGHTING_OPTIONS: MatrixLighting[] = ['Normal', 'Dusk', 'Dark', 'Backlit', 'Glare'];
const EYEWEAR_OPTIONS: MatrixEyewear[] = ['None', 'Glasses'];

export const RobustnessMatrixPanel: React.FC<RobustnessMatrixPanelProps> = ({
  hud,
  activeAlertTimestamp,
}) => {
  const [lighting, setLighting] = useState<MatrixLighting>('Normal');
  const [eyewear, setEyewear] = useState<MatrixEyewear>('None');
  const [taskId, setTaskId] = useState<MatrixTaskId>('eyes_closed_2_5s');
  const [running, setRunning] = useState(false);
  const [remainingSec, setRemainingSec] = useState(0);
  const [summary, setSummary] = useState<RobustnessMatrixSummary>(() => loadRobustnessMatrix());

  const trialRef = useRef<{
    startedAt: number;
    endAt: number;
    alertCount: number;
    firstAlertMs: number | null;
    lastSeenAlertTs: number | null;
    faceFrames: number;
    totalFrames: number;
    fpsSum: number;
    latSum: number;
    levelCounts: Partial<Record<MonitoringLevel, number>>;
  } | null>(null);

  const taskSpec = MATRIX_TASKS.find((t) => t.id === taskId) ?? MATRIX_TASKS[0]!;

  useEffect(() => {
    if (!running || !trialRef.current) return;
    const t = trialRef.current;
    t.totalFrames += 1;
    if (hud.faceDetected) t.faceFrames += 1;
    t.fpsSum += hud.fps;
    t.latSum += hud.latencyMs;
    t.levelCounts[hud.monitoringLevel] = (t.levelCounts[hud.monitoringLevel] ?? 0) + 1;

    if (activeAlertTimestamp && activeAlertTimestamp !== t.lastSeenAlertTs) {
      t.lastSeenAlertTs = activeAlertTimestamp;
      t.alertCount += 1;
      if (t.firstAlertMs === null) {
        t.firstAlertMs = Date.now() - t.startedAt;
      }
    }
  }, [running, hud, activeAlertTimestamp]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const t = trialRef.current;
      if (!t) return;
      const left = Math.max(0, Math.ceil((t.endAt - Date.now()) / 1000));
      setRemainingSec(left);
      if (Date.now() >= t.endAt) {
        setRunning(false);
        const passed = taskSpec.expectsAlert ? t.alertCount > 0 : t.alertCount === 0;
        const sample: MatrixTrialSample = {
          passed,
          falseAlerts: taskSpec.expectsAlert ? 0 : t.alertCount,
          timeToAlertMs: taskSpec.expectsAlert ? t.firstAlertMs : null,
          faceFoundPct: t.totalFrames > 0 ? Math.round((t.faceFrames / t.totalFrames) * 100) : 0,
          avgFps: t.totalFrames > 0 ? t.fpsSum / t.totalFrames : 0,
          avgLatencyMs: t.totalFrames > 0 ? t.latSum / t.totalFrames : 0,
          levelCounts: t.levelCounts,
        };
        const key = `${lighting}__${eyewear}__${taskId}`;
        const prev = summary.cells[key];
        const cell = aggregateMatrixCell(lighting, eyewear, taskId, [sample]);
        if (prev && prev.trials > 0) {
          const totalTrials = prev.trials + 1;
          cell.trials = totalTrials;
          cell.passRatePct = Math.round(
            (prev.passRatePct * prev.trials + (sample.passed ? 100 : 0)) / totalTrials,
          );
          cell.falseAlerts = prev.falseAlerts + sample.falseAlerts;
        }
        const nextSummary = saveRobustnessMatrixCell(cell);
        setSummary(nextSummary);
        trialRef.current = null;
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [running, lighting, eyewear, taskId, taskSpec, summary.cells]);

  const handleStart = () => {
    const now = Date.now();
    trialRef.current = {
      startedAt: now,
      endAt: now + taskSpec.durationSec * 1000,
      alertCount: 0,
      firstAlertMs: null,
      lastSeenAlertTs: activeAlertTimestamp,
      faceFrames: 0,
      totalFrames: 0,
      fpsSum: 0,
      latSum: 0,
      levelCounts: {},
    };
    setRemainingSec(taskSpec.durationSec);
    setRunning(true);
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(summary, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `navedge-robustness-matrix-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    const csv = exportMatrixCsv(summary);
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `navedge-robustness-matrix-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="cockpit-card p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-cockpit-text">
            Robustness Matrix Runner (Measured Evidence)
          </h3>
          <p className="text-[11px] text-cockpit-muted">
            Measures pass rate, false alerts, time-to-alert, face-found % &amp; FPS per lighting × eyewear
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleExportJson}
            className="flex items-center gap-1 px-2 py-1 rounded border border-cockpit-border text-[11px] text-cockpit-muted hover:text-white"
          >
            <Download className="w-3 h-3" />
            <span>JSON</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="flex items-center gap-1 px-2 py-1 rounded border border-cockpit-border text-[11px] text-cockpit-muted hover:text-white"
          >
            <Download className="w-3 h-3" />
            <span>CSV</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <select
          aria-label="Matrix lighting"
          value={lighting}
          onChange={(e) => setLighting(e.target.value as MatrixLighting)}
          disabled={running}
          className="bg-cockpit-bg border border-cockpit-border rounded-lg px-2 py-1.5 text-xs text-cockpit-text"
        >
          {LIGHTING_OPTIONS.map((l) => (
            <option key={l} value={l}>
              Lighting: {l}
            </option>
          ))}
        </select>
        <select
          aria-label="Matrix eyewear"
          value={eyewear}
          onChange={(e) => setEyewear(e.target.value as MatrixEyewear)}
          disabled={running}
          className="bg-cockpit-bg border border-cockpit-border rounded-lg px-2 py-1.5 text-xs text-cockpit-text"
        >
          {EYEWEAR_OPTIONS.map((ey) => (
            <option key={ey} value={ey}>
              Eyewear: {ey}
            </option>
          ))}
        </select>
        <select
          aria-label="Matrix task"
          value={taskId}
          onChange={(e) => setTaskId(e.target.value as MatrixTaskId)}
          disabled={running}
          className="bg-cockpit-bg border border-cockpit-border rounded-lg px-2 py-1.5 text-xs text-cockpit-text"
        >
          {MATRIX_TASKS.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-cockpit-bg/80 border border-cockpit-border">
        <span className="text-cockpit-cyan font-medium">
          {running ? `Now (${remainingSec}s): ${taskSpec.prompt}` : `Prompt: ${taskSpec.prompt}`}
        </span>
        {!running ? (
          <button
            type="button"
            onClick={handleStart}
            className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cockpit-cyan/20 border border-cockpit-cyan text-cockpit-cyan font-semibold"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run Cell ({taskSpec.durationSec}s)</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setRunning(false)}
            className="flex items-center gap-1.5 px-3 py-1 rounded-lg bg-cockpit-coral/20 border border-cockpit-coral text-cockpit-coral font-semibold"
          >
            <Square className="w-3.5 h-3.5" />
            <span>Stop</span>
          </button>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-[11px] font-mono tabular-nums text-left border-collapse">
          <thead>
            <tr className="text-cockpit-muted border-b border-cockpit-border">
              <th className="py-1 pr-2">Condition</th>
              {MATRIX_TASKS.map((t) => (
                <th key={t.id} className="py-1 px-1.5">
                  {t.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LIGHTING_OPTIONS.flatMap((l) =>
              EYEWEAR_OPTIONS.map((ey) => {
                const cond = `${l}__${ey}`;
                const hasAny = MATRIX_TASKS.some((t) => Boolean(summary.cells[`${cond}__${t.id}`]));
                if (!hasAny) return null;
                return (
                  <tr key={cond} className="border-b border-cockpit-border/40">
                    <td className="py-1 pr-2 text-cockpit-text font-semibold">
                      {l} · {ey}
                    </td>
                    {MATRIX_TASKS.map((t) => {
                      const c = summary.cells[`${cond}__${t.id}`];
                      return (
                        <td key={t.id} className="py-1 px-1.5 text-cockpit-muted">
                          {c
                            ? `${c.passRatePct}%${
                                c.medianTimeToAlertMs !== null
                                  ? ` (${(c.medianTimeToAlertMs / 1000).toFixed(1)}s)`
                                  : ''
                              }`
                            : '—'}
                        </td>
                      );
                    })}
                  </tr>
                );
              }),
            )}
          </tbody>
        </table>
      </div>

      <div className="p-2.5 rounded-xl bg-cockpit-bg/60 border border-cockpit-border space-y-1 text-[11px]">
        <div className="flex items-center gap-1.5 text-cockpit-text font-semibold">
          <CheckCircle2 className="w-3.5 h-3.5 text-cockpit-cyan" />
          <span>{summary.weakestSummary}</span>
        </div>
        {summary.knownLimits.map((lim) => (
          <div key={lim} className="text-cockpit-muted font-mono">
            • {lim}
          </div>
        ))}
      </div>
    </div>
  );
};
