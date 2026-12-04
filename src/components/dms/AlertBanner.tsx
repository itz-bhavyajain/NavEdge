import React, { useEffect, useState } from 'react';
import { Bell, Volume2, AlertOctagon, CheckCircle2 } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';

export const AlertBanner: React.FC = () => {
  const { state } = useEdge();
  const alert = state.activeCabinAlert;
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    if (!alert) {
      setElapsedSec(0);
      return;
    }
    const update = () => setElapsedSec((Date.now() - alert.timestamp) / 1000);
    update();
    const id = window.setInterval(update, 200);
    return () => clearInterval(id);
  }, [alert]);

  if (!alert) {
    return (
      <div className="cockpit-card px-4 py-3 flex items-center justify-between text-sm">
        <div className="flex items-center gap-2.5 text-cockpit-emerald">
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span className="font-medium">Cabin Alert Status: Clear — Monitoring Active</span>
        </div>
        <span className="text-xs text-cockpit-muted font-mono">
          Resets after 3.0 s normal driving
        </span>
      </div>
    );
  }

  const styles =
    alert.level === 'URGENT'
      ? 'bg-cockpit-coral/20 border-cockpit-coral text-white animate-pulse'
      : alert.level === 'VOICE'
        ? 'bg-cockpit-amber/20 border-cockpit-amber text-white'
        : 'bg-cockpit-amber/10 border-cockpit-amber/60 text-cockpit-amber';

  const Icon =
    alert.level === 'URGENT' ? AlertOctagon : alert.level === 'VOICE' ? Volume2 : Bell;

  return (
    <div
      role="alert"
      className={`rounded-card border px-4 py-3 flex items-center justify-between gap-4 transition-colors ${styles}`}
    >
      <div className="flex items-center gap-3">
        <Icon className="w-6 h-6 shrink-0" />
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-black/35 font-mono text-xs font-bold uppercase">
              TIER {alert.level === 'CHIME' ? '1 • CHIME' : alert.level === 'VOICE' ? '2 • VOICE' : '3 • URGENT'}
            </span>
            {alert.isTest && (
              <span className="px-1.5 py-0.5 rounded bg-cockpit-cyan/25 text-cockpit-cyan text-[10px] font-mono">
                TEST
              </span>
            )}
            <span className="font-bold text-base">{alert.message}</span>
          </div>
          <div className="text-xs opacity-90 mt-0.5">Source: {alert.source}</div>
        </div>
      </div>

      <div className="text-right shrink-0">
        <div className="font-mono text-sm font-bold tabular-nums">{elapsedSec.toFixed(1)} s</div>
        <div className="text-[11px] opacity-80">Active</div>
      </div>
    </div>
  );
};
