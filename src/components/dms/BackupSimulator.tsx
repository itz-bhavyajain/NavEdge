import React, { useEffect, useRef, useState } from 'react';
import { Bot, RotateCcw } from 'lucide-react';
import type { BackupSignalInput } from '../../hooks/useDmsLoop';

type Scenario =
  | 'NORMAL'
  | 'MICROSLEEP'
  | 'EYES_COVERED'
  | 'YAWN'
  | 'YAWN_HAND_OVER_MOUTH'
  | 'COUGH'
  | 'PHONE_ON_EAR'
  | 'PHONE_LOOK_DOWN'
  | 'LOOK_AWAY_FACE_LOST'
  | 'SHOULDER_CHECK'
  | 'NORMAL_BLINK';

interface BackupSimulatorCanvasProps {
  active: boolean;
  scenario: Scenario;
  signalRef: React.MutableRefObject<BackupSignalInput>;
  nightIrSim: boolean;
}

export const BackupSimulatorCanvas: React.FC<BackupSimulatorCanvasProps> = ({
  active,
  scenario,
  signalRef,
  nightIrSim,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;

    let rafId = 0;
    const scenarioStart = performance.now();

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      const elapsedSec = (now - scenarioStart) / 1000;

      // Compute synthetic signals based on scenario
      let ear = 0.30;
      let blinkBlend = 0.05;
      let mar = 0.12;
      let jawOpen = 0.05;
      let yawDeg = 0;
      let pitchDeg = 0;
      let faceDetected = true;

      if (scenario === 'NORMAL') {
        const cycle = elapsedSec % 3.8;
        if (cycle < 0.18) {
          ear = 0.11;
          blinkBlend = 0.85;
        }
      } else if (scenario === 'MICROSLEEP') {
        ear = 0.09;
        blinkBlend = 0.92;
      } else if (scenario === 'EYES_COVERED') {
        ear = 0.12;
        blinkBlend = 0.2;
      } else if (scenario === 'YAWN') {
        mar = 0.78;
        jawOpen = 0.82;
      } else if (scenario === 'YAWN_HAND_OVER_MOUTH') {
        if (elapsedSec < 0.35) {
          mar = 0.65;
          jawOpen = 0.52;
        } else {
          mar = 0.15;
          jawOpen = 0.10;
        }
      } else if (scenario === 'COUGH') {
        mar = 0.25;
        jawOpen = 0.2;
      } else if (scenario === 'PHONE_ON_EAR') {
        yawDeg = 5;
      } else if (scenario === 'PHONE_LOOK_DOWN') {
        pitchDeg = 30;
      } else if (scenario === 'LOOK_AWAY_FACE_LOST') {
        // First 0.3s turn head 28 deg, then face drops out
        yawDeg = 28;
        if (elapsedSec >= 0.3) {
          faceDetected = false;
        }
      } else if (scenario === 'SHOULDER_CHECK') {
        yawDeg = 36;
      } else if (scenario === 'NORMAL_BLINK') {
        ear = 0.10;
        blinkBlend = 0.88;
      }

      signalRef.current = {
        active: true,
        faceDetected,
        avgEar: ear,
        blinkBlendshape: blinkBlend,
        mar,
        jawOpen,
        yawDeg,
        pitchDeg,
        rollDeg: 0,
        eyesOccluded: scenario === 'EYES_COVERED',
        mouthOccluded: scenario === 'YAWN_HAND_OVER_MOUTH' && elapsedSec >= 0.35,
        handDetected:
          scenario === 'YAWN_HAND_OVER_MOUTH' ||
          scenario === 'COUGH' ||
          scenario === 'EYES_COVERED' ||
          scenario === 'PHONE_ON_EAR',
        handNearEar: scenario === 'PHONE_ON_EAR',
        coughActive: scenario === 'COUGH',
      };

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      // Background cabin silhouette
      ctx.fillStyle = '#0D1522';
      ctx.fillRect(0, 0, w, h);

      const cx = w / 2 + yawDeg * 2.2;
      const cy = h / 2 + pitchDeg * 1.8;

      // Head outline
      ctx.strokeStyle = '#06B6D4';
      ctx.lineWidth = 2.5;
      ctx.fillStyle = '#131C2B';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 88, 112, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Eyes
      const eyeOpenH = Math.max(2, (ear / 0.32) * 14);
      const eyeColor = ear < 0.21 ? '#EF4444' : '#06B6D4';
      ctx.strokeStyle = eyeColor;
      ctx.fillStyle = eyeColor;
      ctx.lineWidth = 2.2;

      [-34, 34].forEach((ox) => {
        ctx.beginPath();
        ctx.ellipse(cx + ox, cy - 22, 18, eyeOpenH, 0, 0, Math.PI * 2);
        ctx.stroke();
        if (eyeOpenH > 5) {
          ctx.beginPath();
          ctx.arc(cx + ox, cy - 22, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      // Nose vector
      ctx.strokeStyle = '#10B981';
      ctx.beginPath();
      ctx.arc(cx, cy + 6, 6, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#06B6D4';
      ctx.beginPath();
      ctx.moveTo(cx, cy + 6);
      ctx.lineTo(cx + yawDeg * 1.6, cy + 6 + pitchDeg * 1.6);
      ctx.stroke();

      // Mouth
      const mouthH = Math.max(3, mar * 28);
      ctx.strokeStyle = mar > 0.5 ? '#F59E0B' : '#06B6D4';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 52, 26, mouthH, 0, 0, Math.PI * 2);
      ctx.stroke();
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [active, scenario, signalRef]);

  if (!active) return null;

  return (
    <div className={`relative w-full h-full ${nightIrSim ? 'night-ir-filter' : ''}`}>
      <canvas ref={canvasRef} width={640} height={360} className="w-full h-full object-cover" />
      <div className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-cockpit-amber/20 border border-cockpit-amber/60 text-cockpit-amber text-xs font-bold tracking-wide">
        SYNTHETIC DRIVER — DEMO BACKUP
      </div>
    </div>
  );
};

interface BackupControlsProps {
  active: boolean;
  scenario: Scenario;
  onTriggerScenario: (s: Scenario, autoResetMs?: number) => void;
  onSimulateCough?: () => void;
}

export const BackupControls: React.FC<BackupControlsProps> = ({
  active,
  scenario,
  onTriggerScenario,
  onSimulateCough,
}) => {
  if (!active) return null;

  return (
    <div className="cockpit-card-active p-4 space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold text-cockpit-amber">
          <Bot className="w-4 h-4" />
          <span>Demo Backup Simulator [SIMULATED]</span>
        </div>
        <span className="font-mono text-xs text-cockpit-cyan">{scenario}</span>
      </div>
      <p className="text-xs text-cockpit-muted">
        Synthetic signals flow through the exact same threshold engine, suppression filter, and
        voice-first alert pipeline.
      </p>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <button
          type="button"
          onClick={() => onTriggerScenario('MICROSLEEP', 3200)}
          className="px-3 py-2 rounded-xl bg-cockpit-coral/15 border border-cockpit-coral/50 text-cockpit-coral hover:bg-cockpit-coral/25 font-medium"
        >
          Simulate Microsleep (3 s)
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('YAWN', 2000)}
          className="px-3 py-2 rounded-xl bg-cockpit-amber/15 border border-cockpit-amber/50 text-cockpit-amber hover:bg-cockpit-amber/25 font-medium"
        >
          Simulate Yawn (2 s)
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('PHONE_LOOK_DOWN', 3200)}
          className="px-3 py-2 rounded-xl bg-cockpit-coral/15 border border-cockpit-coral/50 text-cockpit-coral hover:bg-cockpit-coral/25 font-medium"
        >
          Simulate Phone Look-Down
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('SHOULDER_CHECK', 750)}
          className="px-3 py-2 rounded-xl bg-cockpit-emerald/15 border border-cockpit-emerald/50 text-cockpit-emerald hover:bg-cockpit-emerald/25 font-medium"
        >
          Simulate Shoulder Check
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('NORMAL_BLINK', 220)}
          className="px-3 py-2 rounded-xl bg-cockpit-emerald/15 border border-cockpit-emerald/50 text-cockpit-emerald hover:bg-cockpit-emerald/25 font-medium"
        >
          Simulate Normal Blink
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('YAWN_HAND_OVER_MOUTH', 2200)}
          className="px-3 py-2 rounded-xl bg-cockpit-amber/15 border border-cockpit-amber/50 text-cockpit-amber hover:bg-cockpit-amber/25 font-medium"
        >
          Simulate Yawn With Hand Over Mouth
        </button>
        <button
          type="button"
          onClick={() => {
            onTriggerScenario('COUGH', 1500);
            onSimulateCough?.();
          }}
          className="px-3 py-2 rounded-xl bg-cockpit-cyan/15 border border-cockpit-cyan/50 text-cockpit-cyan hover:bg-cockpit-cyan/25 font-medium"
        >
          Simulate Cough
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('EYES_COVERED', 3200)}
          className="px-3 py-2 rounded-xl bg-cockpit-coral/15 border border-cockpit-coral/50 text-cockpit-coral hover:bg-cockpit-coral/25 font-medium"
        >
          Simulate Eyes Covered By Hand
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('PHONE_ON_EAR', 3200)}
          className="px-3 py-2 rounded-xl bg-cockpit-amber/15 border border-cockpit-amber/50 text-cockpit-amber hover:bg-cockpit-amber/25 font-medium"
        >
          Simulate Phone On Ear
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('LOOK_AWAY_FACE_LOST', 3200)}
          className="px-3 py-2 rounded-xl bg-cockpit-coral/15 border border-cockpit-coral/50 text-cockpit-coral hover:bg-cockpit-coral/25 font-medium"
        >
          Simulate Look-Away With Face Lost
        </button>
        <button
          type="button"
          onClick={() => onTriggerScenario('NORMAL')}
          className="col-span-2 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-cockpit-bg border border-cockpit-border text-cockpit-text hover:border-cockpit-cyan/50 font-medium"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset</span>
        </button>
      </div>
    </div>
  );
};

export function useBackupScenario() {
  const [scenario, setScenario] = useState<Scenario>('NORMAL');
  const timerRef = useRef<number | null>(null);

  const triggerScenario = (s: Scenario, autoResetMs?: number) => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setScenario(s);
    if (autoResetMs) {
      timerRef.current = window.setTimeout(() => {
        setScenario('NORMAL');
      }, autoResetMs);
    }
  };

  return { scenario, triggerScenario };
}
