import React from 'react';
import { Smartphone, Award, BarChart3, Radio, Layers, WifiOff } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';

export const CompanionShell: React.FC = () => {
  const { state } = useEdge();
  const bench = state.benchmarkSummary;

  return (
    <div className="max-w-[1920px] mx-auto p-4 lg:p-6 space-y-6">
      <div className="cockpit-card p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <Smartphone className="w-5 h-5 text-cockpit-cyan" />
            <h2 className="text-xl font-bold text-cockpit-text">
              Suzuki Connect Edge+ Companion &amp; Test Benchmarks
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-cockpit-amber/15 border border-cockpit-amber/50 text-cockpit-amber text-xs font-mono">
              [PROPOSED] / [PHASE 2 — MODULE 3]
            </span>
          </div>
          <p className="text-sm text-cockpit-muted max-w-3xl">
            Companion app preview with reward-only Safety Score (never penalising defensive
            braking), insurance perk tiers, and Phase 2 test-evidence benchmarks populated from
            Module 1&apos;s Session Benchmark Recorder.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Phone Mockup */}
        <div className="lg:col-span-5 flex justify-center">
          <div className="w-full max-w-sm rounded-[28px] bg-cockpit-card border-2 border-cockpit-border p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between text-xs text-cockpit-muted border-b border-cockpit-border pb-3">
              <span className="font-semibold text-cockpit-text">Suzuki Connect Edge+</span>
              <span className="px-2 py-0.5 rounded bg-cockpit-cyan/15 text-cockpit-cyan font-mono">
                [PROPOSED]
              </span>
            </div>

            <div className="p-4 rounded-2xl bg-cockpit-bg border border-cockpit-emerald/40 text-center space-y-1">
              <div className="flex items-center justify-center gap-1.5 text-xs text-cockpit-muted">
                <Award className="w-4 h-4 text-cockpit-emerald" />
                <span>Live Trip Safety Score</span>
              </div>
              <div className="text-4xl font-mono font-bold text-cockpit-emerald tabular-nums">
                {Math.round(state.safetyScore)}
              </div>
              <div className="text-[11px] text-cockpit-muted">
                Reward-only model • Zero penalty for defensive braking
              </div>
            </div>

            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                state.isOnline
                  ? 'bg-cockpit-cyan/10 border-cockpit-cyan/40 text-cockpit-cyan'
                  : 'bg-cockpit-amber/15 border-cockpit-amber/50 text-cockpit-amber'
              }`}
            >
              {state.isOnline ? <Radio className="w-4 h-4" /> : <WifiOff className="w-4 h-4" />}
              <span>
                {state.isOnline
                  ? '500 m V2V Hazard Feed: Ready [SIMULATED]'
                  : 'V2V Mesh: Queued / Offline Safe'}
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-2 text-xs">
              <div className="font-semibold text-cockpit-text">
                Insurance Perk Tiers <span className="text-cockpit-amber font-mono">[PROPOSED]</span>
              </div>
              <div className="flex justify-between text-cockpit-muted">
                <span>Gold (90+ Score)</span>
                <span className="text-cockpit-emerald font-mono">Up to 15% renewal perk</span>
              </div>
              <div className="flex justify-between text-cockpit-muted">
                <span>Silver (75–89 Score)</span>
                <span className="text-cockpit-cyan font-mono">Up to 8% renewal perk</span>
              </div>
            </div>
          </div>
        </div>

        {/* Benchmarks Panel */}
        <div className="lg:col-span-7 space-y-4">
          <div className="cockpit-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-base font-semibold text-cockpit-text">
                <BarChart3 className="w-5 h-5 text-cockpit-cyan" />
                <span>Phase 2 Test-Evidence Benchmarks</span>
              </div>
              <span className="text-xs text-cockpit-muted">
                {bench.lastRecordedAt
                  ? `Updated ${new Date(bench.lastRecordedAt).toLocaleTimeString()}`
                  : 'Run Session Benchmark Recorder on Tab 1'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="p-4 rounded-xl bg-cockpit-bg/75 border border-cockpit-border">
                <div className="text-xs text-cockpit-muted">Drowsiness Accuracy / F1</div>
                <div className="mt-1 text-2xl font-mono font-bold text-cockpit-cyan tabular-nums">
                  {bench.accuracy !== null ? `${bench.accuracy}% / ${bench.f1Score}%` : '-- / --'}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-cockpit-bg/75 border border-cockpit-border">
                <div className="text-xs text-cockpit-muted">Demo Device Latency (Avg / P95)</div>
                <div className="mt-1 text-2xl font-mono font-bold text-cockpit-emerald tabular-nums">
                  {state.metrics.avgLatencyMs > 0
                    ? `${state.metrics.avgLatencyMs} / ${state.metrics.p95LatencyMs} ms`
                    : '-- ms'}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-cockpit-bg/75 border border-cockpit-border">
                <div className="text-xs text-cockpit-muted">False Alerts / Hour</div>
                <div className="mt-1 text-2xl font-mono font-bold text-cockpit-text tabular-nums">
                  {bench.falseAlertsPerHour !== null ? bench.falseAlertsPerHour : '--'}
                </div>
              </div>
            </div>
          </div>

          <div className="cockpit-card p-5 space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cockpit-cyan">
              <Layers className="w-4 h-4" />
              <span>Typed Integration Contract</span>
            </div>
            <pre className="text-[11px] font-mono text-cockpit-muted bg-cockpit-bg/80 p-3 rounded-xl overflow-x-auto border border-cockpit-border">
{`EdgeContext.state.app:
  tripScore: number | null
EdgeContext.state.benchmarkSummary:
  { f1Score, accuracy, falseAlertsPerHour, avgLatencyMs, p95LatencyMs }`}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
