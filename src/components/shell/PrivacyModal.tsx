import React from 'react';
import { ShieldCheck, X, ArrowRight, Cpu, Camera, Bell, Trash2 } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';

interface PrivacyModalProps {
  open: boolean;
  onClose: () => void;
}

export const PrivacyModal: React.FC<PrivacyModalProps> = ({ open, onClose }) => {
  const { state } = useEdge();

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="privacy-modal-title"
    >
      <div className="cockpit-card-active max-w-2xl w-full p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-cockpit-emerald/15 border border-cockpit-emerald/40 text-cockpit-emerald">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 id="privacy-modal-title" className="text-lg font-semibold text-cockpit-text">
                Privacy by Design — DPDP-Aligned RAM-Only Processing
              </h2>
              <p className="text-sm text-cockpit-muted">
                Zero video frames recorded, written to disk, or uploaded to any server.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-cockpit-muted hover:text-cockpit-text hover:bg-white/5 transition-colors"
            aria-label="Close privacy modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 rounded-xl bg-cockpit-bg/80 border border-cockpit-border">
          <div className="text-xs font-medium uppercase tracking-wider text-cockpit-muted mb-3">
            Volatile RAM Pipeline
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cockpit-card border border-cockpit-border">
              <Camera className="w-4 h-4 text-cockpit-cyan" />
              <span>Camera</span>
            </div>
            <ArrowRight className="w-4 h-4 text-cockpit-muted" />
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cockpit-card border border-cockpit-cyan/40">
              <Cpu className="w-4 h-4 text-cockpit-cyan" />
              <span>RAM Buffer</span>
            </div>
            <ArrowRight className="w-4 h-4 text-cockpit-muted" />
            <div className="px-3 py-2 rounded-lg bg-cockpit-card border border-cockpit-border">
              Landmarks (478 pts)
            </div>
            <ArrowRight className="w-4 h-4 text-cockpit-muted" />
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cockpit-card border border-cockpit-amber/40">
              <Bell className="w-4 h-4 text-cockpit-amber" />
              <span>Alert</span>
            </div>
            <ArrowRight className="w-4 h-4 text-cockpit-muted" />
            <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-cockpit-card border border-cockpit-emerald/40 text-cockpit-emerald">
              <Trash2 className="w-4 h-4" />
              <span>Discard</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-cockpit-bg/60 border border-cockpit-emerald/30">
            <div className="text-xs text-cockpit-muted uppercase tracking-wider">
              Frames Written to Disk
            </div>
            <div className="mt-1 text-2xl font-mono font-bold tabular-nums text-cockpit-emerald">
              {state.metrics.framesSavedToDisk}
            </div>
            <div className="mt-1 text-xs text-cockpit-muted">
              Monitored live by PrivacyGuard (toBlob, toDataURL, MediaRecorder blocked)
            </div>
          </div>
          <div className="p-4 rounded-xl bg-cockpit-bg/60 border border-cockpit-cyan/30">
            <div className="text-xs text-cockpit-muted uppercase tracking-wider">
              Frames Processed in RAM
            </div>
            <div className="mt-1 text-2xl font-mono font-bold tabular-nums text-cockpit-cyan">
              {state.metrics.framesProcessed.toLocaleString()}
            </div>
            <div className="mt-1 text-xs text-cockpit-muted">
              Discarded immediately after landmark extraction
            </div>
          </div>
          <div className="p-4 rounded-xl bg-cockpit-bg/60 border border-cockpit-emerald/30">
            <div className="text-xs text-cockpit-muted uppercase tracking-wider">
              Audio Seconds Stored
            </div>
            <div className="mt-1 text-2xl font-mono font-bold tabular-nums text-cockpit-emerald">
              {state.metrics.audioSecondsStored} s
            </div>
            <div className="mt-1 text-xs text-cockpit-muted">
              YAMNet classifies in volatile RAM; zero audio recorded or transcribed
            </div>
          </div>
        </div>

        <p className="text-sm text-cockpit-muted leading-relaxed">
          In production, Suzuki Connect Edge+ processes cabin video strictly in volatile NPU/RAM
          buffers with DPDP-aligned opt-in consent. Only anonymised safety telemetry and threshold
          events leave the device—never raw imagery.
        </p>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-cockpit-cyan/20 border border-cockpit-cyan text-cockpit-cyan hover:bg-cockpit-cyan/30 font-medium text-sm transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
