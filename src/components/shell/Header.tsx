import React, { useEffect, useState } from 'react';
import { Activity, AlertTriangle, EyeOff, ShieldAlert, ShieldCheck, ExternalLink, CheckCircle2, Monitor, Play, Languages } from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import { speechEngine } from '../../audio/speech';
import { StatusPills } from './StatusPills';
import type { DriverState } from '../../types/edge';

interface HeaderProps {
  onOpenPrivacy: () => void;
  routeMode: 'driver' | 'admin';
  syncedAt: number | null;
  onStartGuidedDemo?: () => void;
}

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const STATE_STYLES: Record<
  DriverState,
  { label: string; classes: string; icon: React.ComponentType<{ className?: string }> }
> = {
  ALERT: {
    label: 'ALERT',
    classes: 'bg-cockpit-emerald/15 border-cockpit-emerald/50 text-cockpit-emerald',
    icon: ShieldCheck,
  },
  FATIGUED: {
    label: 'FATIGUED',
    classes: 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber',
    icon: Activity,
  },
  DROWSY: {
    label: 'DROWSY',
    classes: 'bg-cockpit-coral/20 border-cockpit-coral/70 text-cockpit-coral',
    icon: ShieldAlert,
  },
  DISTRACTED: {
    label: 'DISTRACTED',
    classes: 'bg-cockpit-coral/20 border-cockpit-coral/70 text-cockpit-coral',
    icon: AlertTriangle,
  },
  NO_FACE: {
    label: 'NO FACE',
    classes: 'bg-white/5 border-cockpit-border text-cockpit-muted',
    icon: EyeOff,
  },
};

export const Header: React.FC<HeaderProps> = ({
  onOpenPrivacy,
  routeMode,
  syncedAt,
  onStartGuidedDemo,
}) => {
  const { state, dispatch } = useEdge();
  const [now, setNow] = useState(() => Date.now());
  const voiceLang = state.settings.voiceLanguage ?? 'en-IN';
  const hasHi = speechEngine.hasHindiVoice();

  const toggleVoiceLang = () => {
    const next = voiceLang === 'en-IN' ? 'hi-IN' : 'en-IN';
    speechEngine.setLanguage(next);
    dispatch({ type: 'UPDATE_SETTINGS', payload: { voiceLanguage: next } });
  };

  const [offlineReady, setOfflineReady] = useState(false);
  const [projectorMode, setProjectorMode] = useState(false);

  const toggleProjector = () => {
    setProjectorMode((prev) => {
      const next = !prev;
      if (typeof document !== 'undefined') {
        document.documentElement.classList.toggle('projector-mode', next);
      }
      return next;
    });
  };

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (routeMode !== 'admin' || !('serviceWorker' in navigator)) return;
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        setOfflineReady(Boolean(import.meta.env.PROD && reg?.active));
      })
      .catch(() => setOfflineReady(false));
  }, [routeMode]);

  const clockStr = new Date(now).toLocaleTimeString('en-IN', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const sessionStr = formatDuration(now - state.sessionStartMs);

  const isCameraIdle =
    state.driverState === 'NO_FACE' &&
    state.metrics.framesProcessed === 0 &&
    !state.settings.backupMode;
  const chip = isCameraIdle
    ? {
        label: 'Camera idle',
        classes: 'bg-white/5 border-cockpit-border text-cockpit-muted',
        icon: EyeOff,
      }
    : STATE_STYLES[state.driverState];
  const ChipIcon = chip.icon;

  return (
    <header className="sticky top-0 z-40 bg-cockpit-bg/95 backdrop-blur-md border-b border-cockpit-border px-4 lg:px-6 py-3">
      <div className="max-w-[1920px] mx-auto flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-5">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-block w-2.5 h-2.5 rounded-full bg-cockpit-cyan shadow-cyan-glow" />
              <h1 className="text-lg font-bold tracking-tight text-cockpit-text">
                Suzuki Connect Edge+
              </h1>
            </div>
            <p className="text-xs text-cockpit-muted">
              Offline-First Edge-AI Safety &amp; V2I Mesh • Team NavEdge
            </p>
          </div>

          {routeMode === 'admin' && <StatusPills onOpenPrivacy={onOpenPrivacy} />}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start xl:self-auto">
          {onStartGuidedDemo && (
            <button
              type="button"
              onClick={onStartGuidedDemo}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-cockpit-cyan/15 border border-cockpit-cyan/50 text-xs font-semibold text-cockpit-cyan hover:bg-cockpit-cyan/25"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Guided Demo</span>
            </button>
          )}
          <button
            type="button"
            onClick={toggleVoiceLang}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-medium ${
              voiceLang === 'hi-IN'
                ? 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber'
                : 'bg-cockpit-card border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
            }`}
            title={
              hasHi
                ? 'Voice language: English (India) / Hindi'
                : 'Hindi OS voice unavailable — falls back to English'
            }
          >
            <Languages className="w-3.5 h-3.5" />
            <span>{voiceLang === 'hi-IN' ? 'HI' : 'EN'}</span>
          </button>
          <button
            type="button"
            onClick={toggleProjector}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium ${
              projectorMode
                ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
                : 'bg-cockpit-card border-cockpit-border text-cockpit-muted hover:text-cockpit-text'
            }`}
            title="Larger text & higher contrast for projector display"
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>Projector</span>
          </button>
          {routeMode === 'admin' && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-xs font-medium ${
                offlineReady
                  ? 'bg-cockpit-emerald/15 border-cockpit-emerald/40 text-cockpit-emerald'
                  : 'bg-white/5 border-cockpit-border text-cockpit-muted'
              }`}
              title={
                offlineReady
                  ? 'Production Service Worker active'
                  : 'Run npm run build && npm run preview for offline SW'
              }
            >
              <span>{offlineReady ? 'Offline ready' : 'Dev (SW off)'}</span>
            </span>
          )}
          {routeMode === 'admin' && syncedAt !== null && (
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-cockpit-emerald/15 border border-cockpit-emerald/40 text-cockpit-emerald text-xs font-medium">
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Synced with Admin</span>
            </span>
          )}

          {routeMode === 'driver' ? (
            <a
              href="/admin"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-cockpit-card border border-cockpit-border hover:border-cockpit-cyan/50 text-xs text-cockpit-muted hover:text-cockpit-cyan transition-colors"
            >
              <span>Admin Lab</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          ) : (
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cockpit-cyan/15 border border-cockpit-cyan/50 text-xs font-semibold text-cockpit-cyan hover:bg-cockpit-cyan/25 transition-colors"
            >
              <span>Open Main Driver View (/)</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          <div className="px-3 py-1.5 rounded-xl bg-cockpit-card border border-cockpit-border text-xs">
            <span className="text-cockpit-muted mr-1.5">CLOCK</span>
            <span className="font-mono font-semibold tabular-nums text-cockpit-text">
              {clockStr}
            </span>
          </div>
          <div className="px-3 py-1.5 rounded-xl bg-cockpit-card border border-cockpit-border text-xs">
            <span className="text-cockpit-muted mr-1.5">SESSION</span>
            <span className="font-mono font-semibold tabular-nums text-cockpit-cyan">
              {sessionStr}
            </span>
          </div>
          <div
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold ${chip.classes}`}
          >
            <ChipIcon className="w-4 h-4" />
            <span>{chip.label}</span>
          </div>
        </div>
      </div>
    </header>
  );
};
