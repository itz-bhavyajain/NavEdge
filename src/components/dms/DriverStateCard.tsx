import React from 'react';
import {
  ShieldCheck,
  Activity,
  ShieldAlert,
  AlertTriangle,
  EyeOff,
  Filter,
  Award,
} from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { LiveTelemetrySnapshot } from '../../hooks/useDmsLoop';
import type { DriverState } from '../../types/edge';

interface DriverStateCardProps {
  hud: LiveTelemetrySnapshot;
}

const STATE_CONFIG: Record<
  DriverState,
  {
    title: string;
    color: string;
    bg: string;
    border: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  ALERT: {
    title: 'ALERT',
    color: 'text-cockpit-emerald',
    bg: 'bg-cockpit-emerald/15',
    border: 'border-cockpit-emerald/50',
    icon: ShieldCheck,
  },
  FATIGUED: {
    title: 'FATIGUED',
    color: 'text-cockpit-amber',
    bg: 'bg-cockpit-amber/15',
    border: 'border-cockpit-amber/50',
    icon: Activity,
  },
  DROWSY: {
    title: 'DROWSY',
    color: 'text-cockpit-coral',
    bg: 'bg-cockpit-coral/15',
    border: 'border-cockpit-coral/60',
    icon: ShieldAlert,
  },
  DISTRACTED: {
    title: 'DISTRACTED',
    color: 'text-cockpit-coral',
    bg: 'bg-cockpit-coral/15',
    border: 'border-cockpit-coral/60',
    icon: AlertTriangle,
  },
  NO_FACE: {
    title: 'NO FACE',
    color: 'text-cockpit-muted',
    bg: 'bg-white/5',
    border: 'border-cockpit-border',
    icon: EyeOff,
  },
};

export const DriverStateCard: React.FC<DriverStateCardProps> = ({ hud }) => {
  const { state } = useEdge();
  const cfg = STATE_CONFIG[state.driverState];
  const Icon = cfg.icon;
  const perclos = Math.min(100, Math.max(0, hud.perclosPercent));
  const perclosBarColor =
    perclos > 30 ? 'bg-cockpit-coral' : perclos >= 15 ? 'bg-cockpit-amber' : 'bg-cockpit-emerald';

  return (
    <div className="cockpit-card p-4 space-y-4">
      {/* Big State Label + Safety Score */}
      <div className="flex items-center justify-between gap-3">
        <div
          className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border ${cfg.bg} ${cfg.border}`}
        >
          <Icon className={`w-7 h-7 ${cfg.color}`} />
          <div>
            <div className="text-[11px] uppercase tracking-wider text-cockpit-muted">
              Driver State
            </div>
            <div className={`text-xl font-bold tracking-tight ${cfg.color}`}>{cfg.title}</div>
          </div>
        </div>

        <div className="text-right px-3 py-2 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
          <div className="flex items-center justify-end gap-1 text-[11px] text-cockpit-muted">
            <Award className="w-3.5 h-3.5 text-cockpit-emerald" />
            <span>Safety Score</span>
          </div>
          <div className="text-2xl font-mono font-bold tabular-nums text-cockpit-emerald">
            {Math.round(state.safetyScore)}
            <span className="text-xs text-cockpit-muted font-normal">/100</span>
          </div>
          <div className="text-[10px] text-cockpit-muted">Reward-only (no brake penalty)</div>
        </div>
      </div>

      {/* PERCLOS Bar with 15% and 30% ticks */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-cockpit-muted font-medium">PERCLOS (30 s rolling)</span>
          <span className="font-mono text-base font-bold tabular-nums text-cockpit-text">
            {perclos.toFixed(1)}%
          </span>
        </div>
        <div className="relative h-3 w-full rounded-full bg-cockpit-bg border border-cockpit-border overflow-hidden">
          <div
            className={`h-full transition-all duration-150 ${perclosBarColor}`}
            style={{ width: `${perclos}%` }}
          />
          {/* 15% tick */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-cockpit-amber/80"
            style={{ left: '15%' }}
            title="15% Fatigued threshold"
          />
          {/* 30% tick */}
          <div
            className="absolute top-0 bottom-0 w-0.5 bg-cockpit-coral/90"
            style={{ left: '30%' }}
            title="30% Drowsy threshold"
          />
        </div>
        <div className="flex justify-between text-[10px] font-mono text-cockpit-muted">
          <span>0%</span>
          <span className="text-cockpit-amber">15% Fatigued</span>
          <span className="text-cockpit-coral">30% Drowsy</span>
          <span>100%</span>
        </div>
      </div>

      {/* Yawn detecting progress bar */}
      {(hud.yawnDetecting || hud.isYawning) && (
        <div className="p-2.5 rounded-xl bg-cockpit-amber/10 border border-cockpit-amber/40 space-y-1.5">
          <div className="flex items-center justify-between text-xs text-cockpit-amber font-medium">
            <span>{hud.isYawning ? 'Yawn confirmed' : 'Yawn detecting…'}</span>
            <span className="font-mono tabular-nums">
              {hud.yawnOpenSec.toFixed(1)}s ({Math.round(hud.yawnProgress * 100)}%)
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-cockpit-bg overflow-hidden">
            <div
              className="h-full bg-cockpit-amber transition-all duration-100"
              style={{ width: `${Math.round(hud.yawnProgress * 100)}%` }}
            />
          </div>
        </div>
      )}

      {/* Telemetry Grid (20px+ monospace numerics) */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="p-2.5 rounded-xl bg-cockpit-bg/60 border border-cockpit-border">
          <div className="text-[11px] text-cockpit-muted">Eye Closure</div>
          <div className="text-xl font-mono font-bold tabular-nums text-cockpit-text">
            {hud.eyeClosureSec.toFixed(1)}
            <span className="text-xs text-cockpit-muted ml-0.5">s</span>
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-cockpit-bg/60 border border-cockpit-border">
          <div className="text-[11px] text-cockpit-muted">Blink Rate</div>
          <div className="text-xl font-mono font-bold tabular-nums text-cockpit-cyan">
            {hud.blinksPerMin}
            <span className="text-xs text-cockpit-muted ml-0.5">/m</span>
          </div>
        </div>
        <div className="p-2.5 rounded-xl bg-cockpit-bg/60 border border-cockpit-border">
          <div className="text-[11px] text-cockpit-muted">Yawns</div>
          <div className="text-xl font-mono font-bold tabular-nums text-cockpit-amber">
            {state.metrics.yawnEvents}
          </div>
        </div>
      </div>

      {/* Suppressed False Alarms Counter & Breakdown */}
      <div className="p-3 rounded-xl bg-cockpit-bg/70 border border-cockpit-border space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-semibold text-cockpit-text">
            <Filter className="w-4 h-4 text-cockpit-cyan" />
            <span>Suppressed False Alarms</span>
          </div>
          <span className="text-xl font-mono font-bold tabular-nums text-cockpit-emerald">
            {state.metrics.suppressedFalseAlarms}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-cockpit-muted">
          <div className="flex justify-between">
            <span>Natural blinks (&lt;0.4s)</span>
            <span className="font-mono tabular-nums text-cockpit-text">
              {state.suppressionBreakdown.naturalBlink}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Shoulder checks (&lt;1.2s)</span>
            <span className="font-mono tabular-nums text-cockpit-text">
              {state.suppressionBreakdown.shoulderCheck}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Brief look-down (&lt;1.0s)</span>
            <span className="font-mono tabular-nums text-cockpit-text">
              {state.suppressionBreakdown.briefLookDown}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Jitter / Talking</span>
            <span className="font-mono tabular-nums text-cockpit-text">
              {state.suppressionBreakdown.landmarkJitter + state.suppressionBreakdown.talkingFilter}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Eye closure during yawn</span>
            <span className="font-mono tabular-nums text-cockpit-text">
              {state.suppressionBreakdown.eyeClosureDuringYawn}
            </span>
          </div>
          <div className="flex justify-between">
            <span>Adjusting glasses</span>
            <span className="font-mono tabular-nums text-cockpit-text">
              {state.suppressionBreakdown.adjustingGlasses}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
