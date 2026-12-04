import React from 'react';
import { Eye, EyeOff, Hand, Mic, MessageSquareWarning, Smile, PhoneCall, Compass } from 'lucide-react';
import type { LiveTelemetrySnapshot } from '../../hooks/useDmsLoop';
import type { CoughStatus } from '../../hooks/useAudioCough';

interface DetectionsChipsProps {
  hud: LiveTelemetrySnapshot;
  audioEnabled: boolean;
  coughStatus: CoughStatus;
}

export const DetectionsChips: React.FC<DetectionsChipsProps> = ({
  hud,
  audioEnabled,
  coughStatus,
}) => {
  return (
    <div className="cockpit-card p-3 space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-cockpit-muted">
        Live Detections
      </div>
      <div className="flex flex-wrap gap-1.5 text-xs">
        <span
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border ${
            hud.eyeClosed
              ? 'bg-cockpit-coral/15 border-cockpit-coral/60 text-cockpit-coral'
              : 'bg-cockpit-emerald/10 border-cockpit-emerald/40 text-cockpit-emerald'
          }`}
        >
          <Eye className="w-3.5 h-3.5" />
          <span>Eyes: {hud.eyeClosed ? 'Closed' : 'Open'}</span>
        </span>

        {hud.eyesOccluded && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-cockpit-coral/20 border-cockpit-coral text-cockpit-coral font-medium">
            <EyeOff className="w-3.5 h-3.5" />
            <span>Eyes covered ({hud.eyesCoveredSec.toFixed(1)}s)</span>
          </span>
        )}

        <span
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border ${
            hud.isYawning || hud.yawnDetecting
              ? 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Smile className="w-3.5 h-3.5" />
          <span>
            Yawn:{' '}
            {hud.isYawning
              ? 'Confirmed'
              : hud.yawnDetecting
                ? `${Math.round(hud.yawnProgress * 100)}%`
                : 'Clear'}
          </span>
        </span>

        <span
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border ${
            hud.mouthOccluded
              ? 'bg-cockpit-cyan/15 border-cockpit-cyan/50 text-cockpit-cyan'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <MessageSquareWarning className="w-3.5 h-3.5" />
          <span>
            {hud.mouthOcclusionClass === 'YAWN_PROBABLE'
              ? 'Probable Yawn'
              : hud.mouthOcclusionClass === 'COUGH'
                ? 'Cough (Covered)'
                : hud.mouthOccluded
                  ? 'Mouth covered'
                  : 'Mouth clear'}
          </span>
        </span>

        <span
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border ${
            hud.handNearFace
              ? 'bg-cockpit-amber/15 border-cockpit-amber/50 text-cockpit-amber'
              : 'bg-cockpit-bg border-cockpit-border text-cockpit-muted'
          }`}
        >
          <Hand className="w-3.5 h-3.5" />
          <span>Hand near face: {hud.handNearFace ? 'Yes' : 'No'}</span>
        </span>

        {hud.phoneCallSec >= 0.3 && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-cockpit-amber/20 border-cockpit-amber text-cockpit-amber font-medium">
            <PhoneCall className="w-3.5 h-3.5" />
            <span>Phone posture ({hud.phoneCallSec.toFixed(1)}s)</span>
          </span>
        )}

        {hud.lookingAwayFaceLost && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-cockpit-coral/20 border-cockpit-coral text-cockpit-coral font-medium">
            <Compass className="w-3.5 h-3.5" />
            <span>Looking away (face lost)</span>
          </span>
        )}

        {hud.lowSpeedRelaxed && (
          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-cockpit-cyan/15 border-cockpit-cyan/40 text-cockpit-cyan font-medium">
            <span>Low-speed maneuver: relaxed monitoring</span>
          </span>
        )}

        {audioEnabled && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border ${
              coughStatus.coughActiveNow
                ? 'bg-cockpit-amber/20 border-cockpit-amber text-cockpit-amber'
                : 'bg-cockpit-emerald/10 border-cockpit-emerald/40 text-cockpit-emerald'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>
              Cough: {coughStatus.coughActiveNow ? 'Detected' : `${coughStatus.coughsInWindow}/2m`}
            </span>
          </span>
        )}
      </div>
    </div>
  );
};
