import React, { useMemo, useRef, useState } from 'react';
import { CircleDot, Square, Download, ClipboardCheck } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { DriverState } from '../../types/edge';

export type GroundTruthClass = 'NORMAL' | 'DROWSY' | 'YAWN' | 'DISTRACTED';

export interface BenchmarkSample {
  timestampMs: number;
  ear: number;
  mar: number;
  yaw: number;
  pitch: number;
  latencyMs: number;
  driverState: DriverState;
  groundTruth: GroundTruthClass;
}

interface BenchmarkRecorderProps {
  onGroundTruthChange?: (gt: GroundTruthClass) => void;
  samplesRef: React.MutableRefObject<BenchmarkSample[]>;
  recordingRef: React.MutableRefObject<boolean>;
  groundTruthRef: React.MutableRefObject<GroundTruthClass>;
}

const GT_LABELS: Array<{ key: GroundTruthClass; label: string }> = [
  { key: 'NORMAL', label: 'Normal driving' },
  { key: 'DROWSY', label: 'Eyes truly closed' },
  { key: 'YAWN', label: 'Truly yawning' },
  { key: 'DISTRACTED', label: 'Truly distracted' },
];

export const BenchmarkRecorder: React.FC<BenchmarkRecorderProps> = ({
  samplesRef,
  recordingRef,
  groundTruthRef,
}) => {
  const { state, dispatch } = useEdge();
  const [isRecording, setIsRecording] = useState(false);
  const [activeGt, setActiveGt] = useState<GroundTruthClass>('NORMAL');
  const [sampleCount, setSampleCount] = useState(0);
  const startAlertsRef = useRef(0);
  const [results, setResults] = useState<{
    accuracy: number;
    f1: number;
    falseAlertsPerHour: number;
    durationSec: number;
  } | null>(null);

  const toggleRecording = () => {
    if (!isRecording) {
      samplesRef.current = [];
      recordingRef.current = true;
      startAlertsRef.current = state.metrics.totalAlerts;
      setResults(null);
      setIsRecording(true);
      setSampleCount(0);
    } else {
      recordingRef.current = false;
      setIsRecording(false);
      const samples = samplesRef.current;
      setSampleCount(samples.length);

      if (samples.length > 0) {
        const firstTs = samples[0]!.timestampMs;
        const lastTs = samples[samples.length - 1]!.timestampMs;
        const durationSec = Math.max(1, (lastTs - firstTs) / 1000);
        const sessionHours = durationSec / 3600;

        // Compute binary/macro metrics: Positive = (DROWSY / YAWN / DISTRACTED), Negative = NORMAL
        let tp = 0;
        let fp = 0;
        let fn = 0;
        let tn = 0;

        for (const s of samples) {
          const gtPositive = s.groundTruth !== 'NORMAL';
          const predPositive =
            s.driverState === 'DROWSY' ||
            s.driverState === 'FATIGUED' ||
            s.driverState === 'DISTRACTED';

          if (gtPositive && predPositive) tp += 1;
          else if (!gtPositive && predPositive) fp += 1;
          else if (gtPositive && !predPositive) fn += 1;
          else tn += 1;
        }

        const accuracy = ((tp + tn) / samples.length) * 100;
        const precision = tp + fp > 0 ? tp / (tp + fp) : 1;
        const recall = tp + fn > 0 ? tp / (tp + fn) : 1;
        const f1 =
          precision + recall > 0 ? ((2 * precision * recall) / (precision + recall)) * 100 : 0;

        const alertsDuringRun = Math.max(0, state.metrics.totalAlerts - startAlertsRef.current);
        const falseAlertsPerHour =
          fp > 0 ? Number((fp / Math.max(1, samples.length) * (alertsDuringRun / sessionHours)).toFixed(1)) : 0;

        const computed = {
          accuracy: Number(accuracy.toFixed(1)),
          f1: Number(f1.toFixed(1)),
          falseAlertsPerHour,
          durationSec: Number(durationSec.toFixed(1)),
        };
        setResults(computed);

        dispatch({
          type: 'SET_BENCHMARK_SUMMARY',
          payload: {
            f1Score: computed.f1,
            accuracy: computed.accuracy,
            falseAlertsPerHour: computed.falseAlertsPerHour,
            avgLatencyMs: state.metrics.avgLatencyMs,
            p95LatencyMs: state.metrics.p95LatencyMs,
            lastRecordedAt: Date.now(),
          },
        });
      }
    }
  };

  const selectGt = (gt: GroundTruthClass) => {
    setActiveGt(gt);
    groundTruthRef.current = gt;
  };

  const exportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      note: 'Telemetry numbers only — zero images or video frames',
      summary: results,
      samples: samplesRef.current,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `suzuki-edge-benchmark-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const displayCount = useMemo(
    () => (isRecording ? samplesRef.current.length : sampleCount),
    [isRecording, sampleCount, samplesRef],
  );

  return (
    <div className="cockpit-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-cockpit-text">
          <ClipboardCheck className="w-4 h-4 text-cockpit-cyan" />
          <span>Session Benchmark Recorder</span>
        </div>

        <button
          type="button"
          onClick={toggleRecording}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
            isRecording
              ? 'bg-cockpit-coral/20 border-cockpit-coral text-cockpit-coral animate-pulse'
              : 'bg-cockpit-cyan/15 border-cockpit-cyan/50 text-cockpit-cyan hover:bg-cockpit-cyan/25'
          }`}
        >
          {isRecording ? <Square className="w-3.5 h-3.5 fill-current" /> : <CircleDot className="w-3.5 h-3.5" />}
          <span>{isRecording ? 'Stop & Score' : 'Record Test Session'}</span>
        </button>
      </div>

      <p className="text-[11px] text-cockpit-muted">
        Logs telemetry numbers only (never images). Mark ground truth while recording to compute
        Accuracy, F1 &amp; False Alerts/hr.
      </p>

      <div className="grid grid-cols-2 gap-1.5 text-xs">
        {GT_LABELS.map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => selectGt(item.key)}
            className={`px-2.5 py-1.5 rounded-lg border text-left transition-colors ${
              activeGt === item.key
                ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-text font-medium'
                : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {results && (
        <div className="p-3 rounded-xl bg-cockpit-bg/75 border border-cockpit-emerald/40 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-cockpit-emerald">
              Benchmark Results ({results.durationSec}s, {displayCount} samples)
            </span>
            <button
              type="button"
              onClick={exportJson}
              className="flex items-center gap-1 text-cockpit-cyan hover:underline"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </button>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="p-2 rounded-lg bg-cockpit-card border border-cockpit-border">
              <div className="text-[10px] text-cockpit-muted">Accuracy</div>
              <div className="font-mono text-base font-bold text-cockpit-text">
                {results.accuracy}%
              </div>
            </div>
            <div className="p-2 rounded-lg bg-cockpit-card border border-cockpit-border">
              <div className="text-[10px] text-cockpit-muted">F1 Score</div>
              <div className="font-mono text-base font-bold text-cockpit-cyan">{results.f1}%</div>
            </div>
            <div className="p-2 rounded-lg bg-cockpit-card border border-cockpit-border">
              <div className="text-[10px] text-cockpit-muted">False Alerts/hr</div>
              <div className="font-mono text-base font-bold text-cockpit-emerald">
                {results.falseAlertsPerHour}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
