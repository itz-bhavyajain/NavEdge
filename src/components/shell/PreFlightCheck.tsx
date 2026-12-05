import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, RefreshCw, Activity } from 'lucide-react';
import { AlertEngine } from '../../audio/AlertEngine';

export type CheckStatus = 'pending' | 'pass' | 'warn' | 'fail';

export interface PreFlightItem {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
  hint?: string;
}

async function checkLocalAsset(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD' });
    return res.ok;
  } catch {
    return false;
  }
}

function measureFpsFor3Sec(): Promise<number> {
  return new Promise((resolve) => {
    let frames = 0;
    const start = performance.now();
    const step = (now: number) => {
      frames += 1;
      if (now - start >= 3000) {
        const sec = (now - start) / 1000;
        resolve(Math.round(frames / Math.max(0.5, sec)));
        return;
      }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}

export const PreFlightCheck: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const [items, setItems] = useState<PreFlightItem[]>([]);
  const [running, setRunning] = useState(false);

  const runChecks = useCallback(async () => {
    setRunning(true);
    AlertEngine.unlock();

    // 1. Camera permission / device check
    let camStatus: CheckStatus = 'warn';
    let camDetail = 'Permission prompt pending';
    let camHint: string | undefined = 'Click Allow when browser prompts for camera.';
    try {
      if (navigator.permissions?.query) {
        const perm = await navigator.permissions.query({
          name: 'camera' as PermissionName,
        });
        if (perm.state === 'granted') {
          camStatus = 'pass';
          camDetail = 'Camera permission granted';
          camHint = undefined;
        } else if (perm.state === 'denied') {
          camStatus = 'fail';
          camDetail = 'Camera permission blocked';
          camHint = 'Enable camera in browser site settings or use Demo Backup Mode [B].';
        }
      } else if (navigator.mediaDevices?.enumerateDevices) {
        const devs = await navigator.mediaDevices.enumerateDevices();
        const hasCam = devs.some((d) => d.kind === 'videoinput');
        camStatus = hasCam ? 'pass' : 'warn';
        camDetail = hasCam ? 'Camera device detected' : 'No camera detected';
      }
    } catch {
      camStatus = 'warn';
      camDetail = 'Camera check requires user start';
    }

    // 2. Face & Hand models
    const [faceOk, handOk] = await Promise.all([
      checkLocalAsset('/models/face_landmarker.task'),
      checkLocalAsset('/models/hand_landmarker.task'),
    ]);

    // 3. Audio unlock & Speech voice
    let audioOk = false;
    try {
      const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (Ctx) {
        audioOk = true;
      }
    } catch {
      audioOk = false;
    }

    const voices =
      typeof window !== 'undefined' && 'speechSynthesis' in window
        ? window.speechSynthesis.getVoices()
        : [];

    // 4. Service worker status
    let swStatus: CheckStatus = 'warn';
    let swDetail = 'Dev mode (SW disabled)';
    let swHint: string | undefined = 'Run npm run build && npm run preview for offline SW.';
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg?.active) {
        swStatus = 'pass';
        swDetail = 'Offline cache active';
        swHint = undefined;
      } else {
        swStatus = 'warn';
        swDetail = 'SW registering — reload once for offline';
      }
    }

    // 5. Microphone (optional)
    let micStatus: CheckStatus = 'warn';
    let micDetail = 'Optional (cough detector)';
    try {
      if (navigator.permissions?.query) {
        const micPerm = await navigator.permissions.query({
          name: 'microphone' as PermissionName,
        });
        if (micPerm.state === 'granted') {
          micStatus = 'pass';
          micDetail = 'Microphone granted';
        } else if (micPerm.state === 'denied') {
          micStatus = 'warn';
          micDetail = 'Denied (optional cough detector off)';
        }
      }
    } catch {
      micStatus = 'warn';
    }

    setItems([
      { id: 'cam', label: 'Camera', status: camStatus, detail: camDetail, hint: camHint },
      {
        id: 'face',
        label: 'Face Model',
        status: faceOk ? 'pass' : 'fail',
        detail: faceOk ? 'Local face_landmarker.task ready' : 'Missing face_landmarker.task',
        hint: faceOk ? undefined : 'Run npm run setup:models',
      },
      {
        id: 'hand',
        label: 'Hand Model',
        status: handOk ? 'pass' : 'fail',
        detail: handOk ? 'Local hand_landmarker.task ready' : 'Missing hand_landmarker.task',
        hint: handOk ? undefined : 'Run npm run setup:models',
      },
      {
        id: 'audio',
        label: 'Audio Synth',
        status: audioOk ? 'pass' : 'fail',
        detail: audioOk ? 'WebAudio unlocked' : 'WebAudio unavailable',
      },
      {
        id: 'voice',
        label: 'Speech Voice',
        status: voices.length > 0 ? 'pass' : 'warn',
        detail: voices.length > 0 ? `${voices.length} OS voices available` : 'Using fallback chime',
        hint: voices.length > 0 ? undefined : 'OS TTS voices loading or unavailable; chime fallback active.',
      },
      { id: 'sw', label: 'Service Worker', status: swStatus, detail: swDetail, hint: swHint },
      { id: 'mic', label: 'Microphone (Opt.)', status: micStatus, detail: micDetail },
      {
        id: 'fps',
        label: 'Display FPS (3s)',
        status: 'pending',
        detail: 'Measuring 3 s render rate...',
      },
    ]);

    const fps = await measureFpsFor3Sec();
    setItems((prev) =>
      prev.map((it) =>
        it.id === 'fps'
          ? {
              ...it,
              status: fps >= 15 ? 'pass' : 'warn',
              detail: `${fps} FPS (>= 15 required)`,
              hint: fps >= 15 ? undefined : 'Close heavy background tabs for smoother inference.',
            }
          : it,
      ),
    );
    setRunning(false);
  }, []);

  useEffect(() => {
    void runChecks();
  }, [runChecks]);

  return (
    <div className="cockpit-card p-4 space-y-3 text-left">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-cockpit-text">
          <Activity className="w-4 h-4 text-cockpit-cyan" />
          <span>Pre-Flight System Check</span>
        </div>
        <button
          type="button"
          onClick={() => void runChecks()}
          disabled={running}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cockpit-bg border border-cockpit-border hover:border-cockpit-cyan/50 text-xs text-cockpit-cyan disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${running ? 'animate-spin' : ''}`} />
          <span>{running ? 'Checking...' : 'Re-check'}</span>
        </button>
      </div>

      <div className={`grid gap-2 ${compact ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-2'}`}>
        {items.map((item) => {
          const Icon =
            item.status === 'pass'
              ? CheckCircle2
              : item.status === 'fail'
                ? XCircle
                : AlertTriangle;
          const color =
            item.status === 'pass'
              ? 'text-cockpit-emerald border-cockpit-emerald/35 bg-cockpit-emerald/10'
              : item.status === 'fail'
                ? 'text-cockpit-coral border-cockpit-coral/40 bg-cockpit-coral/10'
                : 'text-cockpit-amber border-cockpit-amber/35 bg-cockpit-amber/10';
          return (
            <div key={item.id} className={`p-2 rounded-xl border text-xs space-y-0.5 ${color}`}>
              <div className="flex items-center gap-1.5 font-semibold">
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{item.label}</span>
              </div>
              <div className="text-[11px] opacity-90 truncate" title={item.detail}>
                {item.detail}
              </div>
              {item.hint && !compact && (
                <div className="text-[10px] opacity-80">{item.hint}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
