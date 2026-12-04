import React from 'react';
import { Loader2, CheckCircle2 } from 'lucide-react';
import type { ModelLoadStage } from '../../hooks/useFaceLandmarker';

interface LoadingOverlayProps {
  stage: ModelLoadStage;
  progressPercent: number;
}

const STAGES: Array<{ key: ModelLoadStage; label: string }> = [
  { key: 'wasm', label: 'Loading WASM' },
  { key: 'model', label: 'Loading model' },
  { key: 'warmup', label: 'Warming up (3 dummy inferences)' },
  { key: 'ready', label: 'Ready' },
];

export const LoadingOverlay: React.FC<LoadingOverlayProps> = ({ stage, progressPercent }) => {
  if (stage === 'idle' || stage === 'ready' || stage === 'error') return null;

  const currentIdx = STAGES.findIndex((s) => s.key === stage);

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-cockpit-bg/90 backdrop-blur-sm p-6">
      <div className="max-w-md w-full cockpit-card p-6 space-y-4">
        <div className="flex items-center gap-3">
          <Loader2 className="w-6 h-6 text-cockpit-cyan animate-spin shrink-0" />
          <div>
            <div className="text-sm font-semibold text-cockpit-text">
              Initializing Local Edge-AI Pipeline
            </div>
            <div className="text-xs text-cockpit-muted">
              Loading offline assets from /wasm &amp; /models
            </div>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex justify-between text-xs font-mono tabular-nums">
            <span className="text-cockpit-cyan">
              {STAGES[currentIdx]?.label ?? 'Initializing...'}
            </span>
            <span className="text-cockpit-text">{progressPercent}%</span>
          </div>
          <div className="h-2.5 w-full rounded-full bg-cockpit-bg border border-cockpit-border overflow-hidden">
            <div
              className="h-full bg-cockpit-cyan transition-all duration-200"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 pt-1">
          {STAGES.map((s, idx) => {
            const done = idx < currentIdx;
            const active = idx === currentIdx;
            return (
              <div
                key={s.key}
                className={`flex items-center gap-1.5 text-xs ${
                  done
                    ? 'text-cockpit-emerald'
                    : active
                      ? 'text-cockpit-cyan font-medium'
                      : 'text-cockpit-muted/60'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{s.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
