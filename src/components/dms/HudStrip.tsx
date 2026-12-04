import React from 'react';
import type { DelegateType } from '../../types/edge';
import type { LiveTelemetrySnapshot } from '../../hooks/useDmsLoop';

interface HudStripProps {
  hud: LiveTelemetrySnapshot;
  delegate: DelegateType;
  isBackupMode: boolean;
  framesSavedToDisk: number;
}

export const HudStrip: React.FC<HudStripProps> = ({
  hud,
  delegate,
  isBackupMode,
  framesSavedToDisk,
}) => {
  const lat = hud.latencyMs;
  const latColor = isBackupMode
    ? 'text-cockpit-amber'
    : lat < 50
      ? 'text-cockpit-emerald'
      : lat <= 80
        ? 'text-cockpit-amber'
        : 'text-cockpit-coral';

  return (
    <div className="absolute bottom-2 left-2 right-2 z-10 rounded-xl bg-cockpit-bg/85 backdrop-blur-md border border-cockpit-border/90 px-3 py-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <div>
          <span className="text-cockpit-muted mr-1">EAR (L/R/Avg)</span>
          <span className="font-mono font-semibold tabular-nums text-cockpit-text">
            {hud.leftEar.toFixed(2)} / {hud.rightEar.toFixed(2)} /{' '}
            <span className={hud.eyeClosed ? 'text-cockpit-coral' : 'text-cockpit-cyan'}>
              {hud.avgEar.toFixed(2)}
            </span>
          </span>
        </div>

        <div>
          <span className="text-cockpit-muted mr-1">MAR</span>
          <span
            className={`font-mono font-semibold tabular-nums ${
              hud.isYawning ? 'text-cockpit-amber' : 'text-cockpit-text'
            }`}
          >
            {hud.mar.toFixed(2)}
          </span>
        </div>

        <div>
          <span className="text-cockpit-muted mr-1">Yaw / Pitch</span>
          <span className="font-mono font-semibold tabular-nums text-cockpit-text">
            {hud.yawDeg.toFixed(0)}° / {hud.pitchDeg.toFixed(0)}°
          </span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <div title="Demo-device latency (browser, not NPU)">
          <span className="text-cockpit-muted mr-1">Latency</span>
          <span className={`font-mono font-semibold tabular-nums ${latColor}`}>
            {isBackupMode ? 'SIMULATED' : `${lat.toFixed(1)} ms`}
          </span>
          <span className="hidden md:inline text-[10px] text-cockpit-muted ml-1">
            (browser, not NPU)
          </span>
        </div>

        <div>
          <span className="text-cockpit-muted mr-1">FPS</span>
          <span className="font-mono font-semibold tabular-nums text-cockpit-cyan">
            {isBackupMode ? 'SIM 30' : hud.fps}
          </span>
        </div>

        <span className="px-2 py-0.5 rounded bg-cockpit-card border border-cockpit-border font-mono text-[11px] text-cockpit-text">
          {isBackupMode ? 'SIMULATED' : delegate}
        </span>

        <span className="px-2 py-0.5 rounded bg-cockpit-emerald/15 border border-cockpit-emerald/35 font-mono text-[11px] text-cockpit-emerald">
          RAM-ONLY • {framesSavedToDisk} B SAVED
        </span>
      </div>
    </div>
  );
};
