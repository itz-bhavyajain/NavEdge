import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Radio,
  ShieldCheck,
  ShieldAlert,
  WifiOff,
  TrafficCone,
  Trash2,
  MessageSquare,
  RotateCcw,
} from 'lucide-react';
import { useEdge } from '../../state/EdgeContext';
import { AlertEngine } from '../../audio/AlertEngine';
import { computeAdaptiveSignalMode, queueOrPublishPing } from '../../engine/meshEngine';
import type { MeshHazard } from '../../types/edge';

const HAZARD_META: Record<
  MeshHazard['type'],
  { color: string; shortTag: string; distanceM: number; voiceText: string }
> = {
  'Stalled Vehicle': {
    color: '#EF4444',
    shortTag: 'STALLED',
    distanceM: 280,
    voiceText: 'Stalled vehicle ahead, 280 metres',
  },
  Waterlogging: {
    color: '#38BDF8',
    shortTag: 'FLOOD',
    distanceM: 400,
    voiceText: 'Waterlogging ahead, 400 metres',
  },
  'Roadblock / Dug-up Lane': {
    color: '#F59E0B',
    shortTag: 'ROADBLOCK',
    distanceM: 180,
    voiceText: 'Roadblock ahead, 180 metres',
  },
  'Queue Bottleneck': {
    color: '#A855F7',
    shortTag: 'QUEUE',
    distanceM: 320,
    voiceText: 'Traffic queue bottleneck ahead, 320 metres',
  },
};

interface MeshTabProps {
  routeMode: 'driver' | 'admin';
}

function drawTopDownCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  bodyColor: string,
  facingRight: boolean,
  shortLabel: string,
  labelAbove: boolean,
  isEgo: boolean,
): void {
  const cw = 40;
  const ch = 20;
  ctx.save();
  ctx.translate(x, y);
  if (!facingRight) ctx.scale(-1, 1);

  // Subtle shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.roundRect(-cw / 2 + 2, -ch / 2 + 3, cw, ch, 6);
  ctx.fill();

  // Headlight beams
  const beamGrad = ctx.createLinearGradient(cw / 2, 0, cw / 2 + 24, 0);
  beamGrad.addColorStop(0, 'rgba(254, 240, 138, 0.38)');
  beamGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(cw / 2, -ch * 0.35);
  ctx.lineTo(cw / 2 + 24, -ch * 0.75);
  ctx.lineTo(cw / 2 + 24, ch * 0.75);
  ctx.lineTo(cw / 2, ch * 0.35);
  ctx.closePath();
  ctx.fill();

  // Car chassis
  ctx.fillStyle = bodyColor;
  ctx.beginPath();
  ctx.roundRect(-cw / 2, -ch / 2, cw, ch, 6);
  ctx.fill();
  if (isEgo) {
    ctx.strokeStyle = '#67E8F9';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // Dark windshield & rear glass
  ctx.fillStyle = '#0F172A';
  ctx.beginPath();
  ctx.roundRect(2, -ch * 0.36, 9, ch * 0.72, 2);
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-13, -ch * 0.34, 6, ch * 0.68, 2);
  ctx.fill();

  // Roof panel
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.beginPath();
  ctx.roundRect(-6, -ch * 0.3, 8, ch * 0.6, 2);
  ctx.fill();

  // Headlights (front) & Tail-lights (rear)
  ctx.fillStyle = '#FEF08A';
  ctx.fillRect(cw / 2 - 2, -ch * 0.36, 2.5, 4);
  ctx.fillRect(cw / 2 - 2, ch * 0.36 - 4, 2.5, 4);

  ctx.fillStyle = '#EF4444';
  ctx.fillRect(-cw / 2, -ch * 0.36, 2.5, 4);
  ctx.fillRect(-cw / 2, ch * 0.36 - 4, 2.5, 4);

  ctx.restore();

  // Crisp non-overlapping pill badge
  ctx.save();
  ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  const tw = ctx.measureText(shortLabel).width;
  const pw = tw + 12;
  const ph = 16;
  const py = labelAbove ? y - ch / 2 - ph - 5 : y + ch / 2 + 5;
  const px = x - pw / 2;

  ctx.fillStyle = isEgo ? 'rgba(6, 182, 212, 0.92)' : 'rgba(15, 23, 42, 0.92)';
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 5);
  ctx.fill();
  ctx.strokeStyle = isEgo ? '#A5F3FC' : 'rgba(148, 163, 184, 0.4)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = isEgo ? '#082F49' : '#E2E8F0';
  ctx.textAlign = 'center';
  ctx.fillText(shortLabel, x, py + 11.5);
  ctx.restore();
}

export const MeshTab: React.FC<MeshTabProps> = ({ routeMode }) => {
  const { state, dispatch } = useEdge();
  const { mesh, isOnline } = state;
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const meshRef = useRef(mesh);
  meshRef.current = mesh;
  const [driverScenario, setDriverScenario] = useState<string>('CLEAR');
  const [selectedHazardType, setSelectedHazardType] =
    useState<MeshHazard['type']>('Waterlogging');
  const storyPlayedRef = useRef(false);
  const storyTimersRef = useRef<number[]>([]);

  const playHazardStory = useCallback(() => {
    storyTimersRef.current.forEach((id) => clearTimeout(id));
    storyTimersRef.current = [];
    setDriverScenario('STALLED_TRUCK');
    const now = Date.now();
    // Step 1: 1-car ping -> UNVERIFIED
    const r1 = queueOrPublishPing(isOnline, [], meshRef.current.queuedMessages, {
      type: 'Stalled Vehicle',
      distanceM: 280,
      token: `SIG-EECO-${now % 1000}`,
      gridCell: 'IN-MH-MUM-042',
      timestamp: now,
    });
    dispatch({
      type: 'UPDATE_MESH',
      payload: {
        hazards: r1.hazards,
        queuedMessages: r1.queuedMessages,
        mqttLog: [r1.mqttEntry, ...meshRef.current.mqttLog].slice(0, 50),
        approachingCount: 4,
        signalMode: 'NORMAL_30S',
      },
    });

    // Step 2 & 3: 2nd car corroborates -> VERIFIED 500m broadcast
    const t2 = window.setTimeout(() => {
      const r2 = queueOrPublishPing(isOnline, r1.hazards, r1.queuedMessages, {
        type: 'Stalled Vehicle',
        distanceM: 292,
        token: `SIG-TOUR-${(now + 1) % 1000}`,
        gridCell: 'IN-MH-MUM-042',
        timestamp: Date.now(),
      });
      dispatch({
        type: 'UPDATE_MESH',
        payload: {
          hazards: r2.hazards,
          queuedMessages: r2.queuedMessages,
          mqttLog: [r2.mqttEntry, ...meshRef.current.mqttLog].slice(0, 50),
          approachingCount: 5,
          signalMode: computeAdaptiveSignalMode(5),
        },
      });
    }, 1600);
    storyTimersRef.current.push(t2);
  }, [dispatch, isOnline]);

  useEffect(() => {
    if (!storyPlayedRef.current && meshRef.current.hazards.length === 0) {
      storyPlayedRef.current = true;
      const t0 = window.setTimeout(() => playHazardStory(), 350);
      storyTimersRef.current.push(t0);
    }
    return () => {
      storyTimersRef.current.forEach((id) => clearTimeout(id));
    };
  }, [playHazardStory]);

  // Animate spacious 500m 2-Lane Highway Corridor & V2V Signal Arcs
  useEffect(() => {
    let rafId = 0;

    const draw = (now: number) => {
      rafId = requestAnimationFrame(draw);
      if (typeof document !== 'undefined' && document.hidden) return;

      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const w = canvas.width;
      const h = canvas.height;
      const cx = w * 0.42;
      const cy = h * 0.52;

      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#090F18';
      ctx.fillRect(0, 0, w, h);

      // Labelled 250 m & 500 m Broadcast Wave Rings
      const radiusPx = Math.min(w * 0.44, h * 0.43);
      const radius250Px = radiusPx * 0.5;
      const pulseR = radiusPx * (0.85 + 0.15 * ((now / 1800) % 1));
      ctx.strokeStyle = isOnline ? 'rgba(6, 182, 212, 0.18)' : 'rgba(245, 158, 11, 0.18)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, pulseR, 0, Math.PI * 2);
      ctx.stroke();

      // 250 m inner ring
      ctx.strokeStyle = isOnline ? 'rgba(6, 182, 212, 0.30)' : 'rgba(245, 158, 11, 0.30)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(cx, cy, radius250Px, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // 500 m outer ring
      ctx.strokeStyle = isOnline ? 'rgba(6, 182, 212, 0.45)' : 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, radiusPx, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = isOnline ? 'rgba(6, 182, 212, 0.04)' : 'rgba(245, 158, 11, 0.04)';
      ctx.fill();

      ctx.fillStyle = '#67E8F9';
      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText('250 m', cx - 18, Math.min(cy - 92, cy - radius250Px - 4));
      ctx.fillText('500 m', cx - 18, cy - radiusPx + 14);

      ctx.fillStyle = '#94A3B8';
      ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText('500 m V2V / V2I CORRIDOR', 16, 22);

      // Spacious 2-lane separated highway corridor
      const roadTop = cy - 86;
      const roadH = 172;
      ctx.fillStyle = '#131D2D';
      ctx.fillRect(0, roadTop, w, roadH);

      // Highway shoulders
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, roadTop);
      ctx.lineTo(w, roadTop);
      ctx.moveTo(0, roadTop + roadH);
      ctx.lineTo(w, roadTop + roadH);
      ctx.stroke();

      // Center median divider
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
      ctx.lineWidth = 2;
      ctx.setLineDash([18, 14]);
      ctx.lineDashOffset = -(now * 0.05) % 32;
      ctx.beginPath();
      ctx.moveTo(0, cy);
      ctx.lineTo(w, cy);
      ctx.stroke();
      ctx.setLineDash([]);

      // Visual B2G Traffic Signal at Intersection (right side)
      const sigX = w - 72;
      const sigY = roadTop - 68;
      const isAdaptive = meshRef.current.signalMode === 'ADAPTIVE_50S';
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.roundRect(sigX - 18, sigY, 36, 62, 8);
      ctx.fill();
      ctx.strokeStyle = '#475569';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Red / Amber / Green bulbs
      const bulbs: Array<[number, string, boolean]> = [
        [sigY + 13, '#EF4444', false],
        [sigY + 31, '#F59E0B', !isAdaptive],
        [sigY + 49, '#10B981', isAdaptive],
      ];
      for (const [by, col, lit] of bulbs) {
        ctx.fillStyle = lit ? col : 'rgba(15, 23, 42, 0.85)';
        ctx.beginPath();
        ctx.arc(sigX, by, 6.5, 0, Math.PI * 2);
        ctx.fill();
        if (lit) {
          ctx.fillStyle = `${col}44`;
          ctx.beginPath();
          ctx.arc(sigX, by, 11, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Countdown badge next to traffic signal
      ctx.fillStyle = isAdaptive ? 'rgba(16, 185, 129, 0.2)' : 'rgba(245, 158, 11, 0.2)';
      ctx.beginPath();
      ctx.roundRect(sigX - 38, sigY + 66, 76, 18, 5);
      ctx.fill();
      ctx.fillStyle = isAdaptive ? '#34D399' : '#FBBF24';
      ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(isAdaptive ? '50s GREEN' : '30s NORM', sigX, sigY + 78);
      ctx.textAlign = 'left';

      // Strictly spaced top-down Maruti fleet positions (zero label overlap)
      const tSec = now / 1000;
      const egoX = 140;
      const egoY = cy + 44;
      const tourX = 360 + Math.sin(tSec * 0.7) * 18;
      const tourY = cy + 44;
      const eecoX = 600 + Math.cos(tSec * 0.6) * 18;
      const eecoY = cy + 44;
      const balenoX = 480 - ((tSec * 28) % 340);
      const balenoY = cy - 44;

      // Animated V2V signal arcs jumping Lead Eeco -> Tour Cab -> Ego Swift
      const hasHazard = meshRef.current.hazards.length > 0;
      const hasVerified = meshRef.current.hazards.some((h) => h.status === 'VERIFIED');
      if (hasHazard) {
        const arcColor = hasVerified ? '#22D3EE' : '#F59E0B';
        const hop = (now / 450) % 2;
        ctx.save();
        ctx.strokeStyle = arcColor;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = -(now * 0.04);

        // Arc 1: Eeco -> Tour
        ctx.beginPath();
        ctx.moveTo(eecoX, eecoY);
        ctx.quadraticCurveTo((eecoX + tourX) / 2, cy - 18, tourX, tourY);
        ctx.stroke();

        // Arc 2 (when verified): Tour -> Ego
        if (hasVerified) {
          ctx.beginPath();
          ctx.moveTo(tourX, tourY);
          ctx.quadraticCurveTo((tourX + egoX) / 2, cy - 22, egoX, egoY);
          ctx.stroke();
        }
        ctx.setLineDash([]);

        // Glowing pulse dot traveling along the signal path
        const pT = hop <= 1 ? hop : hop - 1;
        const pX =
          hop <= 1 || !hasVerified
            ? eecoX + (tourX - eecoX) * pT
            : tourX + (egoX - tourX) * pT;
        const pY = cy + 44 - Math.sin(pT * Math.PI) * 52;
        ctx.fillStyle = arcColor;
        ctx.beginPath();
        ctx.arc(pX, pY, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Draw 2D Top-Down Cars with staggered above/below pills
      drawTopDownCar(ctx, egoX, egoY, '#06B6D4', true, 'Ego', false, true);
      drawTopDownCar(ctx, tourX, tourY, '#10B981', true, 'Tour', true, false);
      drawTopDownCar(ctx, eecoX, eecoY, '#38BDF8', true, 'Eeco', false, false);
      drawTopDownCar(ctx, balenoX, balenoY, '#818CF8', false, 'Baleno', true, false);

      // Active Hazard Markers on highway
      for (const haz of meshRef.current.hazards) {
        const hx = Math.min(w - 110, Math.max(220, egoX + (haz.distanceM / 500) * (w - 260)));
        const hy = cy + 16;
        const verified = haz.status === 'VERIFIED';

        ctx.strokeStyle = verified ? '#EF4444' : '#F59E0B';
        ctx.fillStyle = verified ? 'rgba(239, 68, 68, 0.25)' : 'rgba(245, 158, 11, 0.22)';
        ctx.beginPath();
        ctx.arc(hx, hy, verified ? 15 + Math.sin(now / 140) * 3 : 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = verified ? '#FCA5A5' : '#FDE68A';
        ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${haz.type} (${haz.corroborations}/2)`, hx, hy - 20);
        ctx.textAlign = 'left';
      }
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [isOnline]);

  const injectPing = (type: MeshHazard['type'], distanceM: number, token: string) => {
    const res = queueOrPublishPing(isOnline, mesh.hazards, mesh.queuedMessages, {
      type,
      distanceM,
      token,
      gridCell: 'IN-MH-MUM-042',
      timestamp: Date.now(),
    });

    dispatch({
      type: 'UPDATE_MESH',
      payload: {
        hazards: res.hazards,
        queuedMessages: res.queuedMessages,
        mqttLog: [res.mqttEntry, ...mesh.mqttLog].slice(0, 50),
        spoofsBlocked:
          res.mqttEntry.status === 'BLOCKED_SPOOF' ? mesh.spoofsBlocked + 1 : mesh.spoofsBlocked,
        approachingCount: res.hazards.length + 3,
        signalMode: computeAdaptiveSignalMode(res.hazards.length + 3),
      },
    });
  };

  const injectValidTwoCar = (hazType: MeshHazard['type'] = selectedHazardType) => {
    const now = Date.now();
    const meta = HAZARD_META[hazType];
    const r1 = queueOrPublishPing(isOnline, mesh.hazards, mesh.queuedMessages, {
      type: hazType,
      distanceM: meta.distanceM,
      token: `SIG-SWIFT-${now % 1000}`,
      gridCell: 'IN-MH-MUM-042',
      timestamp: now,
    });
    const r2 = queueOrPublishPing(isOnline, r1.hazards, r1.queuedMessages, {
      type: hazType,
      distanceM: meta.distanceM + 15,
      token: `SIG-BALENO-${(now + 1) % 1000}`,
      gridCell: 'IN-MH-MUM-042',
      timestamp: now + 50,
    });

    dispatch({
      type: 'UPDATE_MESH',
      payload: {
        hazards: r2.hazards,
        queuedMessages: r2.queuedMessages,
        mqttLog: [r2.mqttEntry, r1.mqttEntry, ...mesh.mqttLog].slice(0, 50),
        approachingCount: hazType === 'Queue Bottleneck' ? 6 : 5,
        signalMode: computeAdaptiveSignalMode(hazType === 'Queue Bottleneck' ? 6 : 5),
      },
    });

    if (isOnline) {
      AlertEngine.unlock();
      AlertEngine.triggerAlert(
        'VOICE',
        meta.voiceText,
        state.settings.voiceAlertsOn,
        state.settings.masterVolume,
      );
      dispatch({
        type: 'PUSH_EVENT',
        payload: {
          module: 'MESH',
          severity: 'VOICE',
          title: `500m Hazard Ahead: ${hazType} (2/2 corroborated)`,
          detail: meta.voiceText,
          latencyMs: null,
          suppressedByFilter: false,
        },
      });
    }
  };

  const handleDriverScenario = (scenarioId: string) => {
    setDriverScenario(scenarioId);
    const now = Date.now();
    if (scenarioId === 'CLEAR') {
      dispatch({
        type: 'UPDATE_MESH',
        payload: {
          hazards: [],
          approachingCount: 3,
          signalMode: 'NORMAL_30S',
        },
      });
      return;
    }
    if (scenarioId === 'SPOOF_TEST') {
      const res = queueOrPublishPing(isOnline, [], mesh.queuedMessages, {
        type: 'Roadblock / Dug-up Lane',
        distanceM: 180,
        token: `ROGUE-${now % 1000}`,
        gridCell: 'IN-MH-MUM-042',
        timestamp: now,
      });
      dispatch({
        type: 'UPDATE_MESH',
        payload: {
          hazards: res.hazards,
          queuedMessages: res.queuedMessages,
          mqttLog: [res.mqttEntry, ...mesh.mqttLog].slice(0, 50),
          spoofsBlocked: mesh.spoofsBlocked + 1,
          approachingCount: 3,
          signalMode: 'NORMAL_30S',
        },
      });
      return;
    }
    if (scenarioId === 'QUEUE_B2G') {
      const r1 = queueOrPublishPing(isOnline, [], mesh.queuedMessages, {
        type: 'Queue Bottleneck',
        distanceM: 320,
        token: `SIG-EECO-${now % 1000}`,
        gridCell: 'IN-MH-MUM-042',
        timestamp: now,
      });
      const r2 = queueOrPublishPing(isOnline, r1.hazards, r1.queuedMessages, {
        type: 'Queue Bottleneck',
        distanceM: 335,
        token: `SIG-TOUR-${(now + 1) % 1000}`,
        gridCell: 'IN-MH-MUM-042',
        timestamp: now + 40,
      });
      dispatch({
        type: 'UPDATE_MESH',
        payload: {
          hazards: r2.hazards,
          queuedMessages: r2.queuedMessages,
          mqttLog: [r2.mqttEntry, r1.mqttEntry, ...mesh.mqttLog].slice(0, 50),
          approachingCount: 6,
          signalMode: computeAdaptiveSignalMode(6),
        },
      });
      return;
    }
    const hazType: MeshHazard['type'] =
      scenarioId === 'STALLED_TRUCK' ? 'Stalled Vehicle' : 'Waterlogging';
    const dist = scenarioId === 'STALLED_TRUCK' ? 280 : 220;
    const r1 = queueOrPublishPing(isOnline, [], mesh.queuedMessages, {
      type: hazType,
      distanceM: dist,
      token: `SIG-EECO-${now % 1000}`,
      gridCell: 'IN-MH-MUM-042',
      timestamp: now,
    });
    const r2 = queueOrPublishPing(isOnline, r1.hazards, r1.queuedMessages, {
      type: hazType,
      distanceM: dist + 15,
      token: `SIG-TOUR-${(now + 1) % 1000}`,
      gridCell: 'IN-MH-MUM-042',
      timestamp: now + 40,
    });
    dispatch({
      type: 'UPDATE_MESH',
      payload: {
        hazards: r2.hazards,
        queuedMessages: r2.queuedMessages,
        mqttLog: [r2.mqttEntry, r1.mqttEntry, ...mesh.mqttLog].slice(0, 50),
        approachingCount: 5,
        signalMode: computeAdaptiveSignalMode(5),
      },
    });
  };

  const verifiedHazards = mesh.hazards.filter((h) => h.status === 'VERIFIED');
  const hasAnyHazard = mesh.hazards.length > 0;
  const hasUnverifiedOnly = hasAnyHazard && verifiedHazards.length === 0;
  const isVerifiedFlow = verifiedHazards.length > 0;

  return (
    <div className="max-w-[1920px] mx-auto p-4 lg:p-6 space-y-5">
      {/* Header Banner */}
      <div className="cockpit-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Radio className="w-5 h-5 text-cockpit-cyan" />
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-cockpit-text">
                V2V / V2I Collective Hazard Mesh (500 m)
              </h2>
              <span className="px-2 py-0.5 rounded bg-cockpit-amber/15 border border-cockpit-amber/40 text-cockpit-amber text-[11px] font-mono">
                [SIMULATED / PROPOSED]
              </span>
            </div>
            <p className="text-xs text-cockpit-muted">
              Multi-car anti-spoofing corroboration (&ge; 2 signed nodes) • Anonymized geo-fenced
              MQTT • 0 video uploaded
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={playHazardStory}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cockpit-cyan/15 border border-cockpit-cyan/50 text-xs font-semibold text-cockpit-cyan hover:bg-cockpit-cyan/25"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Replay Story</span>
          </button>

          {routeMode === 'driver' && (
            <select
              id="driver-mesh-scenario"
              name="driver-mesh-scenario"
              aria-label="Mesh Scenario"
              value={driverScenario}
              onChange={(e) => {
                handleDriverScenario(e.target.value);
                e.currentTarget.blur();
              }}
              className="px-3 py-1.5 rounded-xl bg-cockpit-bg border border-cockpit-cyan/50 text-xs font-medium text-cockpit-text"
            >
              <option value="CLEAR">Mesh Scenario: Clear Corridor</option>
              <option value="STALLED_TRUCK">Stalled Truck (2-Car Verified)</option>
              <option value="WATERLOGGING">Waterlogging Ahead (2-Car Verified)</option>
              <option value="QUEUE_B2G">Traffic Queue (B2G Adaptive Signal)</option>
              <option value="SPOOF_TEST">Spoofed Ping Test (1-Car Blocked)</option>
            </select>
          )}

          <div
            className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs font-semibold ${
              isOnline
                ? 'bg-cockpit-emerald/15 border-cockpit-emerald/40 text-cockpit-emerald'
                : 'bg-cockpit-amber/15 border-cockpit-amber/60 text-cockpit-amber'
            }`}
          >
            {!isOnline && <WifiOff className="w-4 h-4" />}
            <span>
              {isOnline
                ? 'Mesh Relay: Online [SIMULATED]'
                : `Queued / Offline Safe (${mesh.queuedMessages.length} queued)`}
            </span>
          </div>
        </div>
      </div>

      {/* 3-Step Visual Story Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
            hasAnyHazard
              ? 'bg-cockpit-cyan/20 border-cockpit-cyan text-cockpit-cyan'
              : 'bg-cockpit-card border-cockpit-border text-cockpit-muted'
          }`}
        >
          <span className="w-6 h-6 rounded-full bg-cockpit-bg/80 flex items-center justify-center font-mono">
            1
          </span>
          <span>1. Lead Car Detects Hazard</span>
        </div>

        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
            isVerifiedFlow
              ? 'bg-cockpit-emerald/20 border-cockpit-emerald text-cockpit-emerald'
              : hasUnverifiedOnly
                ? 'bg-cockpit-coral/25 border-cockpit-coral text-cockpit-coral animate-pulse'
                : 'bg-cockpit-card border-cockpit-border text-cockpit-muted'
          }`}
        >
          <span className="w-6 h-6 rounded-full bg-cockpit-bg/80 flex items-center justify-center font-mono">
            2
          </span>
          <span>
            {hasUnverifiedOnly
              ? 'BLOCKED: 1-Car Spoofed Ping'
              : '2. 2nd Car Confirms (Anti-Spoof ✓)'}
          </span>
        </div>

        <div
          className={`p-3 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors ${
            isVerifiedFlow
              ? 'bg-cockpit-amber/20 border-cockpit-amber text-cockpit-amber'
              : 'bg-cockpit-card border-cockpit-border text-cockpit-muted'
          }`}
        >
          <span className="w-6 h-6 rounded-full bg-cockpit-bg/80 flex items-center justify-center font-mono">
            3
          </span>
          <span>3. Your Car Warned 500m Ahead</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Large 500m Highway Corridor Canvas */}
        <div className="lg:col-span-7 space-y-4">
          <div className="cockpit-card p-3">
            <canvas
              ref={canvasRef}
              width={880}
              height={440}
              className="w-full min-h-[380px] rounded-xl border border-cockpit-border"
            />
          </div>
        </div>

        {/* Right: Verified Hazards, B2G Signal, & Admin Controls */}
        <div className="lg:col-span-5 space-y-4">
          {/* Active Verified Hazards */}
          <div className="cockpit-card p-4 space-y-2.5">
            <div className="flex items-center justify-between text-sm font-semibold">
              <span className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-cockpit-coral" />
                <span>Verified 500 m Hazards ({verifiedHazards.length})</span>
              </span>
              <span className="text-xs font-mono text-cockpit-emerald">
                Spoofs Blocked: {mesh.spoofsBlocked}
              </span>
            </div>

            {mesh.hazards.length === 0 ? (
              <p className="text-xs text-cockpit-muted py-2">Corridor clear — no active hazards.</p>
            ) : (
              <div className="space-y-2">
                {mesh.hazards.map((h) => (
                  <div
                    key={h.id}
                    className={`p-2.5 rounded-xl border text-xs flex items-center justify-between ${
                      h.status === 'VERIFIED'
                        ? 'bg-cockpit-coral/15 border-cockpit-coral/60 text-white'
                        : 'bg-cockpit-amber/10 border-cockpit-amber/40 text-cockpit-amber'
                    }`}
                  >
                    <div>
                      <div className="font-semibold">
                        {h.type} • {h.distanceM} m
                      </div>
                      <div className="text-[11px] opacity-80">
                        {h.status === 'VERIFIED'
                          ? `VERIFIED (${h.corroborations}/2 nodes • 500 m Broadcast)`
                          : `UNVERIFIED (${h.corroborations}/2 corroborations — Held)`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Visual B2G Smart City Traffic Signal [PROPOSED] */}
          <div className="cockpit-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm font-semibold text-cockpit-text">
                <TrafficCone className="w-4 h-4 text-cockpit-emerald" />
                <span>B2G Adaptive City Signal</span>
              </span>
              <span className="px-2 py-0.5 rounded bg-cockpit-amber/15 text-cockpit-amber text-[10px] font-mono">
                [PROPOSED]
              </span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              {/* Mini Traffic Light Graphic */}
              <div className="flex flex-col items-center gap-1.5 px-2.5 py-2 rounded-xl bg-cockpit-bg border border-cockpit-border">
                <span className="w-3 h-3 rounded-full bg-slate-800" />
                <span
                  className={`w-3 h-3 rounded-full ${
                    mesh.signalMode === 'ADAPTIVE_50S'
                      ? 'bg-slate-800'
                      : 'bg-amber-400 shadow-[0_0_8px_#F59E0B]'
                  }`}
                />
                <span
                  className={`w-3 h-3 rounded-full ${
                    mesh.signalMode === 'ADAPTIVE_50S'
                      ? 'bg-emerald-400 shadow-[0_0_8px_#10B981]'
                      : 'bg-slate-800'
                  }`}
                />
              </div>
              <div className="grid grid-cols-2 gap-2 flex-1">
                <div className="p-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
                  <div className="text-cockpit-muted">Connected Probes</div>
                  <div className="font-mono text-lg font-bold text-cockpit-cyan">
                    {mesh.approachingCount} cars
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-cockpit-bg/70 border border-cockpit-border">
                  <div className="text-cockpit-muted">Signal Countdown</div>
                  <div
                    className={`font-mono text-sm font-bold mt-1 ${
                      mesh.signalMode === 'ADAPTIVE_50S'
                        ? 'text-cockpit-emerald'
                        : 'text-cockpit-amber'
                    }`}
                  >
                    {mesh.signalMode === 'ADAPTIVE_50S' ? '50s ADAPTIVE GREEN' : '30s NORMAL'}
                  </div>
                </div>
              </div>
            </div>

            {/* Aggregated Corridor Queue-Density Heatmap */}
            <div className="space-y-1 pt-1">
              <div className="flex items-center justify-between text-[11px] text-cockpit-muted">
                <span>Corridor Queue Density (Anonymized)</span>
                <span className="font-mono text-[10px] text-cockpit-amber">[SIMULATED / PROPOSED]</span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {[0.2, 0.35, mesh.signalMode === 'ADAPTIVE_50S' ? 0.9 : 0.45, mesh.signalMode === 'ADAPTIVE_50S' ? 0.95 : 0.55, mesh.signalMode === 'ADAPTIVE_50S' ? 0.85 : 0.3].map(
                  (density, idx) => (
                    <div
                      key={idx}
                      className="h-2.5 rounded-full"
                      style={{
                        backgroundColor:
                          density >= 0.8
                            ? '#EF4444'
                            : density >= 0.5
                              ? '#F59E0B'
                              : '#10B981',
                        opacity: 0.35 + density * 0.65,
                      }}
                      title={`Segment ${(idx + 1) * 100}m: ${Math.round(density * 100)}% density`}
                    />
                  ),
                )}
              </div>
            </div>
          </div>

          {/* Admin Injection & Raw MQTT Log */}
          {routeMode === 'admin' && (
            <>
              <div className="cockpit-card p-4 space-y-2.5 text-xs">
                <div className="font-semibold text-cockpit-text">
                  Admin Anti-Spoofing &amp; Mesh Injector
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="admin-hazard-type" className="text-cockpit-muted">
                    Hazard Type:
                  </label>
                  <select
                    id="admin-hazard-type"
                    value={selectedHazardType}
                    onChange={(e) => setSelectedHazardType(e.target.value as MeshHazard['type'])}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-cockpit-bg border border-cockpit-border text-cockpit-text"
                  >
                    {(Object.keys(HAZARD_META) as MeshHazard['type'][]).map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      injectPing(
                        selectedHazardType,
                        HAZARD_META[selectedHazardType].distanceM,
                        `ROGUE-${Date.now() % 1000}`,
                      )
                    }
                    className="py-2 px-3 rounded-xl border border-cockpit-amber/60 bg-cockpit-amber/15 text-cockpit-amber font-semibold hover:bg-cockpit-amber/25 text-left"
                  >
                    Inject Spoofed Ping (1-Car Unverified — Must Block)
                  </button>
                  <button
                    type="button"
                    onClick={() => injectValidTwoCar(selectedHazardType)}
                    className="py-2 px-3 rounded-xl border border-cockpit-emerald/60 bg-cockpit-emerald/15 text-cockpit-emerald font-semibold hover:bg-cockpit-emerald/25 text-left flex items-center gap-2"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    <span>Inject Valid {selectedHazardType} (2-Car Corroboration)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      dispatch({
                        type: 'UPDATE_MESH',
                        payload: {
                          hazards: [],
                          approachingCount: 3,
                          signalMode: 'NORMAL_30S',
                        },
                      })
                    }
                    className="py-1.5 px-3 rounded-xl border border-cockpit-border bg-cockpit-bg text-cockpit-muted hover:text-cockpit-text flex items-center gap-2"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear Hazards</span>
                  </button>
                </div>
              </div>

              <div className="cockpit-card p-4 space-y-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-cockpit-text">
                  <MessageSquare className="w-4 h-4 text-cockpit-cyan" />
                  <span>MQTT Payload Log (Last {mesh.mqttLog.length})</span>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1.5 font-mono text-[10px]">
                  {mesh.mqttLog.length === 0 ? (
                    <div className="text-cockpit-muted">No MQTT messages published yet.</div>
                  ) : (
                    mesh.mqttLog.map((m) => (
                      <div
                        key={m.id}
                        className="p-2 rounded-lg bg-cockpit-bg/80 border border-cockpit-border"
                      >
                        <div className="flex justify-between text-cockpit-cyan">
                          <span>{m.topic}</span>
                          <span>{m.status}</span>
                        </div>
                        <div className="text-cockpit-muted truncate">
                          {JSON.stringify(m.payload)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
