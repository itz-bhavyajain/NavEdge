import React from 'react';
import { ShieldCheck, Activity, ShieldAlert, AlertTriangle, EyeOff, Award } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { DriverState } from '../../types/edge';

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

export const DriverStageSimpleCard: React.FC = () => {
  const { state } = useEdge();
  const cfg = STATE_CONFIG[state.driverState];
  const Icon = cfg.icon;

  return (
    <div className="cockpit-card p-5 flex items-center justify-between gap-4">
      <div
        className={`flex items-center gap-3.5 px-4 py-3 rounded-xl border ${cfg.bg} ${cfg.border}`}
      >
        <Icon className={`w-8 h-8 ${cfg.color}`} />
        <div>
          <div className="text-xs uppercase tracking-wider text-cockpit-muted">
            Current Driver Stage
          </div>
          <div className={`text-2xl font-bold tracking-tight ${cfg.color}`}>{cfg.title}</div>
        </div>
      </div>

      <div className="text-right px-4 py-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
        <div className="flex items-center justify-end gap-1.5 text-xs text-cockpit-muted">
          <Award className="w-4 h-4 text-cockpit-emerald" />
          <span>In-Cabin Score</span>
        </div>
        <div className="text-3xl font-mono font-bold tabular-nums text-cockpit-emerald">
          {Math.round(state.cabinScore)}
          <span className="text-xs text-cockpit-muted font-normal">/100</span>
        </div>
        <div className="text-[11px] text-cockpit-muted">Reward-only</div>
      </div>
    </div>
  );
};
