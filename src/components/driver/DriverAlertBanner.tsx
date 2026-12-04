import React from 'react';
import { Bell, Volume2, AlertOctagon, CheckCircle2 } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';

/**
 * Clean Cabin Alert Banner for Main Driver View (no raw timer/latency debug text).
 */
export const DriverAlertBanner: React.FC = () => {
  const { state } = useEdge();
  const alert = state.activeCabinAlert;

  if (!alert) {
    return (
      <div className="cockpit-card px-4 py-3.5 flex items-center gap-3 text-sm text-cockpit-emerald">
        <CheckCircle2 className="w-5 h-5 shrink-0" />
        <span className="font-medium">Cabin Safety Status: Clear — Monitoring Active</span>
      </div>
    );
  }

  const styles =
    alert.level === 'URGENT'
      ? 'bg-cockpit-coral/25 border-cockpit-coral text-white animate-pulse'
      : alert.level === 'VOICE'
        ? 'bg-cockpit-amber/20 border-cockpit-amber text-white'
        : 'bg-cockpit-amber/10 border-cockpit-amber/60 text-cockpit-amber';

  const Icon =
    alert.level === 'URGENT' ? AlertOctagon : alert.level === 'VOICE' ? Volume2 : Bell;

  return (
    <div
      role="alert"
      className={`rounded-card border px-4 py-3.5 flex items-center gap-3 transition-colors ${styles}`}
    >
      <Icon className="w-6 h-6 shrink-0" />
      <span className="font-bold text-base">{alert.message}</span>
    </div>
  );
};
