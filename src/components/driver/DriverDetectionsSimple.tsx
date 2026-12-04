import React from 'react';
import { Eye, Smile, MessageSquareWarning, PhoneCall, Compass, Mic } from 'lucide-react';
import type { LiveTelemetrySnapshot } from '../../hooks/useDmsLoop';
import type { CoughStatus } from '../../hooks/useAudioCough';
import { useEdge } from '../../state/EdgeContext';

interface DriverDetectionsSimpleProps {
  hud: LiveTelemetrySnapshot;
  coughStatus: CoughStatus;
}

export const DriverDetectionsSimple: React.FC<DriverDetectionsSimpleProps> = ({
  hud,
  coughStatus,
}) => {
  const { state } = useEdge();
  const eyesClosedOrCovered = hud.eyeClosed || hud.eyesOccluded;
  const handYawn = hud.mouthOccluded && hud.mouthOcclusionClass === 'YAWN_PROBABLE';
  const phoneOnEar = hud.phoneCallSec >= 0.8;
  const phoneUse = hud.phoneUseSec >= 0.8;
  const lookingDown = hud.downwardLookSec >= 0.8;
  const lookingAway = hud.distractionSec >= 1.5 || hud.lookingAwayFaceLost;

  return (
    <div className="cockpit-card p-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-wider text-cockpit-muted">
          Live Detections
        </span>
        {state.settings.audioCoughEnabled && (
          <span className="text-[11px] font-mono text-cockpit-emerald">
            MIC: RAM-ONLY • 0 s STORED
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-2 text-xs font-medium">
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
            eyesClosedOrCovered
              ? 'bg-cockpit-coral/15 border-cockpit-coral/60 text-cockpit-coral'
              : 'bg-cockpit-emerald/10 border-cockpit-emerald/40 text-cockpit-emerald'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>{eyesClosedOrCovered ? 'Eyes Closed' : 'Eyes OK'}</span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
            hud.isYawning || hud.yawnDetecting
              ? 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Smile className="w-3.5 h-3.5" />
          <span>Yawn</span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
            handYawn
              ? 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <MessageSquareWarning className="w-3.5 h-3.5" />
          <span>Hand-Yawn</span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
            phoneOnEar
              ? 'bg-cockpit-coral/15 border-cockpit-coral/60 text-cockpit-coral'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <PhoneCall className="w-3.5 h-3.5" />
          <span>Phone on Ear</span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
            phoneUse
              ? 'bg-cockpit-coral/15 border-cockpit-coral/60 text-cockpit-coral'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <PhoneCall className="w-3.5 h-3.5" />
          <span>Phone Use</span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
            lookingDown
              ? 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          <span>Looking Down</span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
            lookingAway
              ? 'bg-cockpit-coral/15 border-cockpit-coral/60 text-cockpit-coral'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Compass className="w-3.5 h-3.5" />
          <span>Looking Away</span>
        </span>

        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border ${
            coughStatus.coughActiveNow
              ? 'bg-cockpit-amber/20 border-cockpit-amber text-cockpit-amber'
              : coughStatus.active
                ? 'bg-cockpit-emerald/10 border-cockpit-emerald/40 text-cockpit-emerald'
                : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Mic className="w-3.5 h-3.5" />
          <span>Cough {coughStatus.active ? '(Active)' : '(Off)'}</span>
        </span>
      </div>
    </div>
  );
};
