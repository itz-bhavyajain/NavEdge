import React from 'react';
import { Gauge } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import type { VehicleGear } from '../../types/edge';

export const DriverVehicleBar: React.FC = () => {
  const { state, dispatch } = useEdge();
  const { speedKmh, gear } = state.vehicle;
  const isParked = gear === 'PARK';

  const statusNote = isParked
    ? 'Park Gear (P) — Speed locked at 0 km/h • Safety alerts on standby'
    : gear === 'REVERSE'
      ? 'Reverse Gear (R) — Side & back look alerts ignored'
      : speedKmh < 25
        ? 'Low-Speed (< 25 km/h) — Side looks chime once'
        : 'Drive Gear (D) — Full safety monitoring active';

  const setGear = (nextGear: VehicleGear) => {
    dispatch({ type: 'UPDATE_VEHICLE', payload: { gear: nextGear } });
  };

  return (
    <div className="cockpit-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cockpit-muted">
          <Gauge className="w-4 h-4 text-cockpit-cyan" />
          <span>Vehicle Gear &amp; Speed</span>
        </div>

        <div className="flex items-center gap-1 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setGear('PARK')}
            title="Shortcut [P]: Park Gear (disables speed & pauses alerts)"
            className={`px-2.5 py-1 rounded-lg border transition-colors ${
              gear === 'PARK'
                ? 'bg-cockpit-emerald/20 border-cockpit-emerald text-cockpit-emerald'
                : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
            }`}
          >
            P [P]
          </button>
          <button
            type="button"
            onClick={() => setGear('REVERSE')}
            title="Shortcut [R]: Reverse Gear (ignores side/back looks)"
            className={`px-2.5 py-1 rounded-lg border transition-colors ${
              gear === 'REVERSE'
                ? 'bg-cockpit-amber/20 border-cockpit-amber text-cockpit-amber'
                : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
            }`}
          >
            R [R]
          </button>
          <button
            type="button"
            onClick={() => setGear('DRIVE')}
            className={`px-2.5 py-1 rounded-lg border transition-colors ${
              gear === 'DRIVE'
                ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
            }`}
          >
            D
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-cockpit-muted">
            Speed{' '}
            <kbd className="px-1 py-0.5 rounded bg-cockpit-bg border border-cockpit-border font-mono text-[10px]">
              ←
            </kbd>{' '}
            <kbd className="px-1 py-0.5 rounded bg-cockpit-bg border border-cockpit-border font-mono text-[10px]">
              →
            </kbd>
          </span>
          <span
            className={`font-mono text-lg font-bold tabular-nums ${
              isParked ? 'text-cockpit-muted' : 'text-cockpit-cyan'
            }`}
          >
            {speedKmh} <span className="text-xs font-normal text-cockpit-muted">km/h</span>
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={120}
          step={5}
          disabled={isParked}
          value={speedKmh}
          onChange={(e) =>
            dispatch({
              type: 'UPDATE_VEHICLE',
              payload: { speedKmh: Number(e.target.value) },
            })
          }
          className="w-full accent-cyan-400 disabled:opacity-40 disabled:cursor-not-allowed"
        />
      </div>

      <div
        className={`text-xs font-medium ${
          isParked
            ? 'text-cockpit-emerald'
            : gear === 'REVERSE'
              ? 'text-cockpit-amber'
              : speedKmh < 25
                ? 'text-cockpit-cyan'
                : 'text-cockpit-muted'
        }`}
      >
        {statusNote}
      </div>
    </div>
  );
};
