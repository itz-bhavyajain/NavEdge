import React, { useMemo, useState } from 'react';
import { Bell, Volume2, AlertOctagon, Filter, Info, Trash2, Download } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { EventSeverity } from '../../types/edge';

type LogFilter = 'ALL' | 'ALERTS' | 'SUPPRESSED';

const SEVERITY_STYLE: Record<
  EventSeverity,
  { badge: string; icon: React.ComponentType<{ className?: string }> }
> = {
  INFO: { badge: 'text-cockpit-cyan bg-cockpit-cyan/10 border-cockpit-cyan/30', icon: Info },
  CHIME: { badge: 'text-cockpit-amber bg-cockpit-amber/15 border-cockpit-amber/40', icon: Bell },
  VOICE: { badge: 'text-cockpit-amber bg-cockpit-amber/20 border-cockpit-amber/60', icon: Volume2 },
  URGENT: { badge: 'text-cockpit-coral bg-cockpit-coral/20 border-cockpit-coral/60', icon: AlertOctagon },
  SUPPRESSED: { badge: 'text-cockpit-emerald bg-cockpit-emerald/10 border-cockpit-emerald/30', icon: Filter },
};

export const EventLog: React.FC = () => {
  const { state, dispatch } = useEdge();
  const [filter, setFilter] = useState<LogFilter>('ALL');

  const filtered = useMemo(() => {
    if (filter === 'ALERTS') {
      return state.eventLog.filter(
        (e) => e.severity === 'CHIME' || e.severity === 'VOICE' || e.severity === 'URGENT',
      );
    }
    if (filter === 'SUPPRESSED') {
      return state.eventLog.filter((e) => e.suppressedByFilter);
    }
    return state.eventLog;
  }, [state.eventLog, filter]);

  const exportCsv = () => {
    const header = 'timestamp,module,severity,title,detail,latencyMs,suppressedByFilter,isTest\n';
    const rows = state.eventLog
      .map((e) => {
        const ts = new Date(e.timestamp).toISOString();
        const esc = (s: string) => `"${s.replace(/"/g, '""')}"`;
        return [
          ts,
          e.module,
          e.severity,
          esc(e.title),
          esc(e.detail),
          e.latencyMs ?? '',
          e.suppressedByFilter,
          Boolean(e.isTest),
        ].join(',');
      })
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `suzuki-edge-events-${Date.now()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="cockpit-card p-4 flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-cockpit-text">
          Live Edge Event Log ({filtered.length})
        </h3>

        <div className="flex items-center gap-1.5">
          {(['ALL', 'ALERTS', 'SUPPRESSED'] as LogFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                filter === f
                  ? 'bg-cockpit-cyan/20 border-cockpit-cyan/50 text-cockpit-cyan'
                  : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
              }`}
            >
              {f === 'ALL' ? 'All' : f === 'ALERTS' ? 'Alerts' : 'Suppressed'}
            </button>
          ))}

          <button
            type="button"
            onClick={exportCsv}
            disabled={state.eventLog.length === 0}
            title="Export telemetry event log CSV"
            className="p-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border text-cockpit-muted hover:text-cockpit-text disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => dispatch({ type: 'CLEAR_EVENTS' })}
            disabled={state.eventLog.length === 0}
            title="Clear log"
            className="p-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border text-cockpit-muted hover:text-cockpit-coral disabled:opacity-40"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
        {filtered.length === 0 ? (
          <div className="text-xs text-cockpit-muted py-6 text-center">
            No events recorded yet.
          </div>
        ) : (
          filtered.map((evt) => {
            const st = SEVERITY_STYLE[evt.severity];
            const Icon = st.icon;
            const timeStr = new Date(evt.timestamp).toLocaleTimeString('en-IN', {
              hour12: false,
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            });

            return (
              <div
                key={evt.id}
                className="p-2.5 rounded-xl bg-cockpit-bg/75 border border-cockpit-border flex items-start justify-between gap-2 text-xs"
              >
                <div className="flex items-start gap-2 min-w-0">
                  <span className={`p-1 rounded-lg border shrink-0 mt-0.5 ${st.badge}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-mono text-[11px] text-cockpit-muted">{timeStr}</span>
                      <span className="font-semibold text-cockpit-text truncate">{evt.title}</span>
                      {evt.isTest && (
                        <span className="px-1.5 py-0.5 rounded bg-cockpit-cyan/20 text-cockpit-cyan text-[10px] font-mono">
                          TEST
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-cockpit-muted truncate">{evt.detail}</div>
                  </div>
                </div>

                {evt.latencyMs !== null && (
                  <span className="shrink-0 font-mono text-[11px] text-cockpit-cyan tabular-nums">
                    latency {evt.latencyMs} ms
                  </span>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
