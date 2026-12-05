import React from 'react';
import { Play, ShieldCheck, Cpu, Volume2, Keyboard } from 'lucide-react';
import { PreFlightCheck } from '../shell/PreFlightCheck';

interface StartGateProps {
  onStart: () => void;
  onStartGuidedDemo?: () => void;
}

export const StartGate: React.FC<StartGateProps> = ({ onStart, onStartGuidedDemo }) => {
  return (
    <div className="cockpit-card-active p-8 lg:p-12 max-w-3xl mx-auto my-8 text-center space-y-6">
      <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cockpit-cyan/15 border border-cockpit-cyan/40 text-cockpit-cyan text-xs font-semibold uppercase tracking-wider">
        <Cpu className="w-3.5 h-3.5" />
        <span>On-Device Edge AI • Cabin DMS [LIVE AI]</span>
      </div>

      <div className="space-y-2">
        <h2 className="text-2xl lg:text-3xl font-bold text-cockpit-text">
          Suzuki Connect Edge+ — Cabin Driver Monitoring
        </h2>
        <p className="text-sm lg:text-base text-cockpit-muted max-w-xl mx-auto">
          Click below to start the cabin camera, load the local MediaPipe FaceLandmarker model, and
          unlock the voice-first escalating alert engine.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left text-xs">
        <div className="p-3.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
          <div className="flex items-center gap-2 text-cockpit-emerald font-semibold mb-1">
            <ShieldCheck className="w-4 h-4" />
            <span>RAM-Only Privacy</span>
          </div>
          <p className="text-cockpit-muted">
            Landmarks processed in volatile RAM and discarded each frame. Zero video saved.
          </p>
        </div>
        <div className="p-3.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
          <div className="flex items-center gap-2 text-cockpit-cyan font-semibold mb-1">
            <Cpu className="w-4 h-4" />
            <span>Offline-First Core</span>
          </div>
          <p className="text-cockpit-muted">
            100% local WASM &amp; model assets. Runs with zero network and &lt;50 ms target.
          </p>
        </div>
        <div className="p-3.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
          <div className="flex items-center gap-2 text-cockpit-amber font-semibold mb-1">
            <Volume2 className="w-4 h-4" />
            <span>Voice-First Escalation</span>
          </div>
          <p className="text-cockpit-muted">
            3-tier Chime → Voice → Urgent warning with blink &amp; shoulder-check filtering.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-center gap-3">
        <button
          type="button"
          onClick={onStart}
          className="inline-flex items-center gap-3 px-8 py-4 rounded-2xl bg-cockpit-cyan text-cockpit-bg font-bold text-base hover:bg-cyan-400 active:scale-[0.99] transition-all shadow-cyan-glow"
        >
          <Play className="w-5 h-5 fill-current" />
          <span>START DEMO</span>
        </button>
        {onStartGuidedDemo && (
          <button
            type="button"
            onClick={onStartGuidedDemo}
            className="inline-flex items-center gap-2 px-6 py-4 rounded-2xl bg-cockpit-bg border border-cockpit-cyan/50 text-cockpit-cyan font-semibold text-sm hover:bg-cockpit-cyan/15"
          >
            <span>Start Guided Demo (3 min)</span>
          </button>
        )}
      </div>

      <PreFlightCheck compact />

      <div className="pt-2 border-t border-cockpit-border/70 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-xs text-cockpit-muted">
        <span className="inline-flex items-center gap-1.5 text-cockpit-text font-medium">
          <Keyboard className="w-3.5 h-3.5 text-cockpit-cyan" />
          Shortcuts:
        </span>
        <span>[T] Test Ladder</span>
        <span>[V] Voice On/Off</span>
        <span>[M] Landmarks</span>
        <span>[O] Offline Sim</span>
        <span>[B] Backup Mode</span>
        <span>[1-4] Tabs</span>
        <span>[F] Fullscreen</span>
      </div>
    </div>
  );
};
