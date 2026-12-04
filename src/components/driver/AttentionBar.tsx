import React from 'react';
import { useEdge } from '../../state/EdgeContext';
import type { LiveTelemetrySnapshot } from '../../hooks/useDmsLoop';

interface AttentionBarProps {
  hud: LiveTelemetrySnapshot;
}

/**
 * Clean visual attention/threshold bar for Main Driver View (zero ms/sec numbers).
 */
export const AttentionBar: React.FC<AttentionBarProps> = ({ hud }) => {
  const { state } = useEdge();

  // Compute normalized attention risk 0..100 without exposing raw seconds
  let risk = 10;
  if (state.vehicle.gear === 'PARK') risk = 0;
  else if (state.driverState === 'NO_FACE') risk = 0;
  else if (state.driverState === 'DROWSY' || state.driverState === 'DISTRACTED') risk = 88;
  else if (state.driverState === 'FATIGUED') risk = 55;
  else if (hud.eyeClosed || hud.eyesOccluded || hud.phoneCallSec >= 0.8 || hud.phoneUseSec >= 0.8) risk = 48;
  else if (hud.yawnDetecting || hud.distractionSec > 1.0 || hud.downwardLookSec > 1.0) risk = 35;

  const barColor =
    risk >= 70 ? 'bg-cockpit-coral' : risk >= 40 ? 'bg-cockpit-amber' : 'bg-cockpit-emerald';

  let statusText = 'Attention steady — keep eyes on the road';
  if (state.vehicle.gear === 'PARK') {
    statusText = 'Park gear engaged — safety alerts paused';
  } else if (state.driverState === 'NO_FACE') {
    statusText = 'Waiting for driver face alignment';
  } else if (hud.phoneCallSec >= 1.5 || hud.phoneUseSec >= 1.5) {
    statusText = 'Phone posture detected — focus on the road';
  } else if (state.driverState === 'DISTRACTED') {
    statusText = 'Distraction detected — eyes on the road';
  } else if (state.driverState === 'DROWSY' || state.driverState === 'FATIGUED' || hud.isYawning) {
    statusText = 'Fatigue detected — consider a short break';
  }

  return (
    <div className="cockpit-card p-5 space-y-3">
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-cockpit-muted">
        <span>Driver Attention Gauge</span>
        <span className="text-cockpit-text">
          {state.driverState === 'NO_FACE'
            ? 'Standby'
            : risk >= 70
              ? 'Alert'
              : risk >= 40
                ? 'Caution'
                : 'Normal'}
        </span>
      </div>

      <div className="relative h-4 w-full rounded-full bg-cockpit-bg border border-cockpit-border overflow-hidden">
        <div
          className={`h-full transition-all duration-200 ${barColor}`}
          style={{ width: `${risk}%` }}
        />
        <div className="absolute top-0 bottom-0 w-0.5 bg-cockpit-amber/70" style={{ left: '40%' }} />
        <div className="absolute top-0 bottom-0 w-0.5 bg-cockpit-coral/80" style={{ left: '70%' }} />
      </div>

      <div className="flex justify-between text-[11px] text-cockpit-muted">
        <span>Normal</span>
        <span className="text-cockpit-amber">Caution</span>
        <span className="text-cockpit-coral">Alert</span>
      </div>

      <p className="text-sm font-medium text-cockpit-text pt-1">{statusText}</p>
    </div>
  );
};
