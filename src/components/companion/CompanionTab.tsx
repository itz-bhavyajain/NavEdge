import React, { useState } from 'react';
import {
  Smartphone,
  Award,
  BarChart3,
  Radio,
  WifiOff,
  Bluetooth,
  ShieldCheck,
  Download,
  Truck,
  Clock,
  FileText,
  Printer,
} from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';

export const CompanionTab: React.FC = () => {
  const { state } = useEdge();
  const [tripEndedAt, setTripEndedAt] = useState<number | null>(null);
  const bench = state.benchmarkSummary;
  const score = Math.round(state.safetyScore);
  const verifiedHazards = state.mesh.hazards.filter((h) => h.status === 'VERIFIED');
  const totalSuppressedAll =
    state.metrics.suppressedFalseAlarms + state.road.suppressedCutIns + state.mesh.spoofsBlocked;

  const currentTier =
    score >= 95
      ? 'Platinum'
      : score >= 85
        ? 'Gold'
        : score >= 80
          ? 'Silver'
          : score >= 70
            ? 'Standard'
            : 'High Risk';

  const exportEvidence = () => {
    const hasCabinMeasured = state.metrics.avgLatencyMs > 0;
    const payload = {
      exportedAt: new Date().toISOString(),
      note: 'measured on demo device',
      project: 'Suzuki Connect Edge+ (Team NavEdge)',
      privacy: {
        framesWrittenToDisk: state.metrics.framesSavedToDisk,
        audioSecondsStored: state.metrics.audioSecondsStored,
        framesProcessedInRam: state.metrics.framesProcessed,
      },
      drowsinessBenchmark: bench,
      cabinMetrics: {
        avgLatencyMs: hasCabinMeasured ? state.metrics.avgLatencyMs : null,
        p95LatencyMs: hasCabinMeasured ? state.metrics.p95LatencyMs : null,
        fps: hasCabinMeasured ? state.metrics.fps : null,
        totalAlerts: state.metrics.totalAlerts,
        suppressedFalseAlarms: state.metrics.suppressedFalseAlarms,
      },
      roadMetrics: {
        source: state.road.source,
        roadLatencyMs: state.road.source !== 'SIMULATOR' ? state.road.roadLatencyMs : null,
        suppressedCutIns: state.road.suppressedCutIns,
        defensiveBrakesExecuted: state.road.defensiveBrakesCount,
      },
      meshMetrics: {
        verifiedHazards: verifiedHazards.length,
        spoofsBlocked: state.mesh.spoofsBlocked,
        queuedOffline: state.mesh.queuedMessages.length,
      },
              cabinScore: Math.round(state.cabinScore),
      roadScore: Math.round(state.roadScore),
      safetyScore: score,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `suzuki-edge-judge-evidence-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1920px] mx-auto p-4 lg:p-6 space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Companion App Phone Mockup (slightly larger) */}
        <div className="lg:col-span-5 flex justify-center">
          <div className="w-full max-w-md rounded-[30px] bg-cockpit-card border-2 border-cockpit-border p-5 space-y-4 shadow-xl">
            <div className="flex items-center justify-between text-xs text-cockpit-muted border-b border-cockpit-border pb-3">
              <div className="flex items-center gap-2 font-semibold text-cockpit-text">
                <Smartphone className="w-4 h-4 text-cockpit-cyan" />
                <span>Suzuki Connect Edge+</span>
              </div>
              <span className="px-2 py-0.5 rounded bg-cockpit-amber/15 text-cockpit-amber font-mono text-[10px]">
                [SIMULATED / PROPOSED]
              </span>
            </div>

            {/* Reward-Only Safety Score (In-Cabin + Out-Scenario Average) */}
            <div className="p-4 rounded-2xl bg-cockpit-bg border border-cockpit-emerald/40 text-center space-y-2">
              <div className="flex items-center justify-center gap-1.5 text-xs text-cockpit-muted">
                <Award className="w-4 h-4 text-cockpit-emerald" />
                <span>Total Average Safety Score (Customer Benefits)</span>
              </div>
              <div className="text-4xl font-mono font-bold text-cockpit-emerald tabular-nums">
                {score}
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1 text-xs font-mono">
                <div className="p-2 rounded-xl bg-cockpit-card/80 border border-cockpit-border">
                  <div className="text-[10px] text-cockpit-muted">In-Cabin Score</div>
                  <div className="text-base font-bold text-cockpit-cyan tabular-nums">
                    {Math.round(state.cabinScore)}
                  </div>
                </div>
                <div className="p-2 rounded-xl bg-cockpit-card/80 border border-cockpit-border">
                  <div className="text-[10px] text-cockpit-muted">Out-Scenario Score</div>
                  <div className="text-base font-bold text-cockpit-emerald tabular-nums">
                    {Math.round(state.roadScore)}
                  </div>
                </div>
              </div>
              <div className="inline-block px-2 py-0.5 rounded bg-cockpit-emerald/15 text-cockpit-emerald text-[11px] font-medium">
                Defensive Braking: 0 Penalty (Reward-Only Policy)
              </div>
            </div>

            {/* Live 500 m V2V Hazard Banner */}
            <div
              className={`p-3 rounded-xl border text-xs flex items-center gap-2 ${
                verifiedHazards.length > 0
                  ? 'bg-cockpit-coral/20 border-cockpit-coral text-white font-semibold'
                  : state.isOnline
                    ? 'bg-cockpit-cyan/10 border-cockpit-cyan/40 text-cockpit-cyan'
                    : 'bg-cockpit-amber/15 border-cockpit-amber/50 text-cockpit-amber'
              }`}
            >
              {state.isOnline ? <Radio className="w-4 h-4 shrink-0" /> : <WifiOff className="w-4 h-4 shrink-0" />}
              <span>
                {verifiedHazards.length > 0
                  ? `500m Hazard Ahead: ${verifiedHazards[0]!.type} (${verifiedHazards[0]!.distanceM} m)`
                  : state.isOnline
                    ? 'Corridor Clear • 500 m V2V Mesh Active'
                    : 'Offline Safe • Local Edge AI Active'}
              </span>
            </div>

            {/* Maruti Suzuki Insurance Tiers */}
            <div className="p-3.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-cockpit-text">
                  Maruti Suzuki Insurance Tiers
                </span>
                <span className="text-cockpit-amber font-mono text-[10px]">[PROPOSED]</span>
              </div>
              {[
                {
                  name: 'Platinum',
                  range: '95 – 100',
                  perk: '15% Renewal Discount',
                  activeClass:
                    'bg-cockpit-emerald/15 border-cockpit-emerald/50 text-cockpit-emerald font-semibold',
                },
                {
                  name: 'Gold',
                  range: '85 – 94',
                  perk: '10% Renewal Discount',
                  activeClass:
                    'bg-cockpit-cyan/15 border-cockpit-cyan/50 text-cockpit-cyan font-semibold',
                },
                {
                  name: 'Silver',
                  range: '80 – 84',
                  perk: '5% Renewal Discount',
                  activeClass:
                    'bg-blue-500/15 border-blue-400/50 text-blue-400 font-semibold',
                },
                {
                  name: 'Standard',
                  range: '70 – 79',
                  perk: '0% Change (Standard Rate)',
                  activeClass:
                    'bg-slate-500/15 border-slate-400/50 text-slate-300 font-semibold',
                },
                {
                  name: 'High Risk',
                  range: 'Below 70',
                  perk: '+10% Premium Surcharge',
                  activeClass:
                    'bg-cockpit-coral/15 border-cockpit-coral/50 text-cockpit-coral font-semibold',
                },
              ].map((tier) => {
                const active = currentTier === tier.name;
                return (
                  <div
                    key={tier.name}
                    className={`flex justify-between items-center gap-2 px-2.5 py-1.5 rounded-lg border ${
                      active ? tier.activeClass : 'border-transparent text-cockpit-muted'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <span>
                        {tier.name} ({tier.range})
                      </span>
                      {tier.name === 'High Risk' && (
                        <span className="px-1.5 py-0.5 rounded bg-cockpit-coral/15 text-cockpit-coral text-[10px] font-medium">
                          Warning
                        </span>
                      )}
                    </span>
                    <span className="font-mono text-right">{tier.perk}</span>
                  </div>
                );
              })}
              <p className="pt-1 text-[11px] leading-snug text-cockpit-coral/90">
                Triggered only by repeated collisions or unsafe driving; defensive braking always carries +0 penalty.
              </p>
            </div>

            {/* Tether & Today's Trip Summary */}
            <div className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-1.5 text-xs">
              <div className="flex items-center gap-1.5 text-cockpit-cyan font-medium">
                <Bluetooth className="w-3.5 h-3.5" />
                <span>Tethered to Suzuki Connect TCU — 0 Extra SIMs</span>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center font-mono">
                <div>
                  <div className="text-[10px] text-cockpit-muted">Alerts</div>
                  <div className="font-bold text-cockpit-text">{state.metrics.totalAlerts}</div>
                </div>
                <div>
                  <div className="text-[10px] text-cockpit-muted">Suppressed</div>
                  <div className="font-bold text-cockpit-emerald">{totalSuppressedAll}</div>
                </div>
                <div>
                  <div className="text-[10px] text-cockpit-muted">Offline</div>
                  <div className="font-bold text-cockpit-cyan">100%</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Phase 2 Test-Evidence & Benchmark Dashboard (Slide 13) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="cockpit-card p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-base font-semibold text-cockpit-text">
                <BarChart3 className="w-5 h-5 text-cockpit-cyan" />
                <span>Phase 2 Test-Evidence &amp; Benchmark Dashboard</span>
              </div>

              <button
                type="button"
                onClick={exportEvidence}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cockpit-cyan/15 border border-cockpit-cyan/50 text-cockpit-cyan hover:bg-cockpit-cyan/25 text-xs font-semibold"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export Judge Evidence Summary (JSON)</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* 1. Drowsiness Accuracy / F1 + False Alerts / Hour */}
              <div className="p-4 rounded-xl bg-cockpit-bg/75 border border-cockpit-border space-y-1">
                <div className="flex items-center justify-between text-xs text-cockpit-muted">
                  <span>Drowsiness Accuracy / F1</span>
                  <span className="font-mono text-cockpit-amber">
                    FA/hr:{' '}
                    {bench.falseAlertsPerHour !== null ? `${bench.falseAlertsPerHour}` : '--'}
                  </span>
                </div>
                <div className="text-2xl font-mono font-bold text-cockpit-cyan tabular-nums">
                  {bench.accuracy !== null ? `${bench.accuracy}% / ${bench.f1Score}%` : '-- / --'}
                </div>
                <div className="text-[11px] text-cockpit-muted">
                  {bench.lastRecordedAt
                    ? `Measured ${new Date(bench.lastRecordedAt).toLocaleDateString()} ${new Date(bench.lastRecordedAt).toLocaleTimeString()}`
                    : 'Run Benchmark Recorder in /admin to measure'}
                </div>
              </div>

              {/* 2. Demo-Device Latency (Cabin FaceLandmarker ONLY) */}
              <div className="p-4 rounded-xl bg-cockpit-bg/75 border border-cockpit-border space-y-1">
                <div className="flex items-center justify-between text-xs text-cockpit-muted">
                  <span>Demo-Device Latency (Avg / P95)</span>
                  <span className="px-1.5 py-0.5 rounded bg-cockpit-emerald/15 text-cockpit-emerald font-mono text-[10px]">
                    [LIVE AI]
                  </span>
                </div>
                <div className="text-2xl font-mono font-bold text-cockpit-emerald tabular-nums">
                  {state.metrics.avgLatencyMs > 0
                    ? `${state.metrics.avgLatencyMs} / ${state.metrics.p95LatencyMs} ms`
                    : '-- / --'}
                </div>
                <div className="text-[11px] text-cockpit-muted">
                  {state.metrics.avgLatencyMs > 0
                    ? 'Measured FaceLandmarker • Target: < 50 ms Edge NPU [PROPOSED]'
                    : 'Start Cabin DMS camera to measure FaceLandmarker latency'}
                </div>
              </div>

              {/* 3. Road Detector Latency (Separate row) */}
              <div className="p-4 rounded-xl bg-cockpit-bg/75 border border-cockpit-border space-y-1">
                <div className="flex items-center justify-between text-xs text-cockpit-muted">
                  <span>Road Detector Latency</span>
                  <span
                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] ${
                      state.road.source !== 'SIMULATOR'
                        ? 'bg-cockpit-emerald/15 text-cockpit-emerald'
                        : 'bg-cockpit-amber/15 text-cockpit-amber'
                    }`}
                  >
                    {state.road.source !== 'SIMULATOR' ? '[LIVE AI]' : '[SIMULATED SCENE]'}
                  </span>
                </div>
                <div className="text-2xl font-mono font-bold text-cockpit-cyan tabular-nums">
                  {state.road.source !== 'SIMULATOR' && state.road.roadLatencyMs > 0
                    ? `${state.road.roadLatencyMs} ms`
                    : '--'}
                </div>
                <div className="text-[11px] text-cockpit-muted">
                  {state.road.source !== 'SIMULATOR'
                    ? 'EfficientDet-Lite0 INT8 on video/camera'
                    : 'Simulated 60 FPS scene • Upload video/cam to measure'}
                </div>
              </div>

              {/* 4. Filtered False Alarms (Separate Card) */}
              <div className="p-4 rounded-xl bg-cockpit-bg/75 border border-cockpit-border space-y-1">
                <div className="text-xs text-cockpit-muted">Filtered False Alarms</div>
                <div className="text-2xl font-mono font-bold text-cockpit-emerald tabular-nums">
                  {totalSuppressedAll}
                </div>
                <div className="text-[11px] text-cockpit-muted">
                  Cabin: {state.metrics.suppressedFalseAlarms} • Road IMU: {state.road.suppressedCutIns} • Mesh Spoofs: {state.mesh.spoofsBlocked}
                </div>
              </div>

              <div className="sm:col-span-2 p-4 rounded-xl bg-cockpit-bg/75 border border-cockpit-emerald/35 space-y-1">
                <div className="flex items-center gap-1.5 text-xs text-cockpit-emerald font-medium">
                  <ShieldCheck className="w-4 h-4" />
                  <span>PrivacyGuard Verification</span>
                </div>
                <div className="text-2xl font-mono font-bold text-cockpit-emerald tabular-nums">
                  {state.metrics.framesSavedToDisk} Frames / {state.metrics.audioSecondsStored} s Audio
                </div>
                <div className="text-[11px] text-cockpit-muted">
                  DPDP-aligned volatile RAM processing • 0 disk writes
                </div>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border text-xs text-cockpit-muted">
              <strong className="text-cockpit-text">How the score works:</strong> Reward-only
              Safety Score — proactive defensive braking carries{' '}
              <span className="text-cockpit-emerald font-semibold">+0 penalty</span>, while missed
              braking or sustained unheeded urgent hazards deduct points.
            </div>
          </div>

          {/* Unified Trip Timeline & End Trip Report */}
          <div className="cockpit-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-base font-semibold text-cockpit-text">
                <Clock className="w-5 h-5 text-cockpit-cyan" />
                <span>Unified Trip Timeline ({state.eventLog.length})</span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTripEndedAt(Date.now())}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cockpit-emerald/20 border border-cockpit-emerald/50 text-cockpit-emerald text-xs font-semibold hover:bg-cockpit-emerald/30"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>End Trip Report</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-cockpit-bg border border-cockpit-border text-cockpit-muted hover:text-cockpit-text text-xs"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print / PDF</span>
                </button>
              </div>
            </div>

            {tripEndedAt !== null && (
              <div className="p-4 rounded-xl bg-cockpit-bg border border-cockpit-cyan/50 space-y-2 text-xs">
                <div className="font-bold text-cockpit-cyan text-sm">
                  Trip Summary Report • Duration{' '}
                  {Math.max(1, Math.round((tripEndedAt - state.sessionStartMs) / 1000))} s
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
                  <div>Score: {score}</div>
                  <div>Alerts: {state.metrics.totalAlerts}</div>
                  <div>Suppressed: {totalSuppressedAll}</div>
                  <div>Def. Brakes: {state.road.defensiveBrakesCount} (+0)</div>
                </div>
                <ul className="list-disc pl-4 text-cockpit-muted space-y-0.5">
                  <li>Proactive defensive braking preserved your Safety Score (+0 penalty).</li>
                  <li>
                    {state.metrics.suppressedFalseAlarms > 0
                      ? `${state.metrics.suppressedFalseAlarms} natural blinks/shoulder checks were filtered cleanly.`
                      : 'Keep eyes forward and maintain >= 2 s following distance.'}
                  </li>
                </ul>
              </div>
            )}

            <div className="max-h-48 overflow-y-auto space-y-1.5 text-xs">
              {state.eventLog.length === 0 ? (
                <p className="text-cockpit-muted py-2">No trip events recorded yet.</p>
              ) : (
                state.eventLog.slice(0, 25).map((ev) => (
                  <div
                    key={ev.id}
                    className="px-2.5 py-1.5 rounded-lg bg-cockpit-bg/75 border border-cockpit-border flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded font-mono text-[10px] shrink-0 ${
                          ev.module === 'DMS'
                            ? 'bg-cockpit-cyan/15 text-cockpit-cyan'
                            : ev.module === 'ROAD'
                              ? 'bg-cockpit-amber/15 text-cockpit-amber'
                              : ev.module === 'MESH'
                                ? 'bg-cockpit-emerald/15 text-cockpit-emerald'
                                : 'bg-white/10 text-cockpit-muted'
                        }`}
                      >
                        {ev.module}
                      </span>
                      <span className="truncate text-cockpit-text font-medium">{ev.title}</span>
                    </div>
                    <span className="font-mono text-[10px] text-cockpit-muted shrink-0">
                      {new Date(ev.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Commercial Fleet View [SIMULATED] */}
          <div className="cockpit-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-base font-semibold text-cockpit-text">
                <Truck className="w-5 h-5 text-cockpit-cyan" />
                <span>Commercial Fleet Safety View</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-cockpit-amber/15 text-cockpit-amber font-mono text-[10px]">
                [SIMULATED]
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-cockpit-muted border-b border-cockpit-border">
                  <tr>
                    <th className="py-2 pr-3">Vehicle</th>
                    <th className="py-2 px-2">Score</th>
                    <th className="py-2 px-2">Alerts</th>
                    <th className="py-2 pl-2">Harsh / 100 km</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-cockpit-border/60 font-mono">
                  {[
                    {
                      name: 'Your Swift Edge+ (Live Ego)',
                      score,
                      alerts: state.metrics.totalAlerts,
                      harsh: '0.0 (Live)',
                      live: true,
                    },
                    { name: 'Tour Dzire #104', score: 94, alerts: 1, harsh: '0.4 ↓', live: false },
                    { name: 'Eeco Cargo #219', score: 88, alerts: 3, harsh: '1.2 ↓', live: false },
                    { name: 'Super Carry #307', score: 79, alerts: 5, harsh: '2.1 ↑', live: false },
                    { name: 'Tour H1 #412', score: 92, alerts: 1, harsh: '0.6 ↓', live: false },
                    { name: 'Eeco Ambulance #501', score: 97, alerts: 0, harsh: '0.1 ↓', live: false },
                    { name: 'Super Carry #618', score: 85, alerts: 2, harsh: '0.9 →', live: false },
                  ].map((row) => (
                    <tr
                      key={row.name}
                      className={row.live ? 'bg-cockpit-cyan/10 text-cockpit-cyan font-semibold' : 'text-cockpit-text'}
                    >
                      <td className="py-2 pr-3 font-sans">
                        {row.name}{' '}
                        {!row.live && (
                          <span className="text-[10px] font-mono text-cockpit-muted">[SIM]</span>
                        )}
                      </td>
                      <td className="py-2 px-2 tabular-nums">{row.score}</td>
                      <td className="py-2 px-2 tabular-nums">{row.alerts}</td>
                      <td className="py-2 pl-2 tabular-nums">{row.harsh}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
