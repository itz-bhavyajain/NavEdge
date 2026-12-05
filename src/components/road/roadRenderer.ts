import type { RoadDetection } from '../../types/edge';
import type { CoachState } from '../../engine/roadPhysics';

export type RoadActorKind = 'SCOOTER' | 'AUTO_RICKSHAW' | 'CAR' | 'TRUCK' | 'PEDESTRIAN';

export interface RoadSimActor {
  id: string;
  label: RoadDetection['label'];
  kind: RoadActorKind;
  laneOffset: number; // -1.2 (left), 0 (ego), +1.2 (right)
  distanceM: number;
  speedKmh: number;
  leanRad?: number;
  braking?: boolean;
  hazardFlash?: boolean;
  walkPhase?: number;
  tippedOver?: boolean;
}

export interface RoadEnvironmentState {
  duskSim: boolean;
  egoSpeedKmh: number;
  scrollDistancePx: number;
  nowMs: number;
  brakingPhase: 'NONE' | 'BRAKING' | 'STOPPED' | 'COLLISION';
  coachState?: CoachState;
  coachMessage?: string;
  gapM?: number | null;
  safeGapM?: number | null;
  impactSpeedKmh?: number | null;
  impactTimerSec?: number;
  severityLabel?: string;
  penalty?: number;
  hazardPromptText?: string | null;
  stopGapM?: number | null;
  safetyScore: number;
}

/**
 * Shared perspective mapping from bumper-to-bumper gapM to screen Y & scale.
 * Guarantees 9m looks clearly farther than 3m, and 0m reaches the ego bumper line.
 */
export function mapGapToPerspective(
  gapM: number,
  horizonY: number,
  canvasHeight: number,
): { yBottom: number; scale: number } {
  const c = 7.5;
  const g = Math.max(0, gapM);
  const t = c / (g + c);
  const bumperY = canvasHeight * 0.9;
  const yBottom = horizonY + (bumperY - horizonY) * t;
  const scale = 0.14 + 0.96 * t;
  return { yBottom, scale };
}

/**
 * Renders the 2.5D perspective Indian arterial road environment, parallax horizon
 * (buildings, trees, streetlights), glowing cyan ego corridor, and subtle ego car hood.
 */
export function drawRoadEnvironment(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  env: RoadEnvironmentState,
): number {
  const horizonY = h * 0.42;
  const {
    duskSim,
    scrollDistancePx,
    nowMs,
    brakingPhase,
    egoSpeedKmh,
    coachState = 'CLEAR',
    coachMessage,
    gapM,
    safeGapM,
    impactSpeedKmh,
    impactTimerSec = 99,
    severityLabel,
    penalty,
    hazardPromptText,
    stopGapM,
    safetyScore,
  } = env;

  // Short screen shake during first 0.45s after collision
  ctx.save();
  if (brakingPhase === 'COLLISION' && impactTimerSec < 0.45) {
    const mag = (1 - impactTimerSec / 0.45) * 6;
    ctx.translate(Math.sin(nowMs * 0.09) * mag, Math.cos(nowMs * 0.11) * mag * 0.6);
  }

  // 1. Sky gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, horizonY);
  if (duskSim) {
    skyGrad.addColorStop(0, '#070B18');
    skyGrad.addColorStop(0.65, '#111936');
    skyGrad.addColorStop(1, '#2B223C');
  } else {
    skyGrad.addColorStop(0, '#0C1728');
    skyGrad.addColorStop(0.65, '#162840');
    skyGrad.addColorStop(1, '#243C5A');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, w, horizonY);

  // Subtle horizon glow
  ctx.fillStyle = duskSim ? 'rgba(245, 158, 11, 0.14)' : 'rgba(56, 189, 248, 0.10)';
  ctx.fillRect(0, horizonY - 12, w, 12);

  // Static distant city skyline silhouette
  ctx.fillStyle = duskSim ? '#0B1020' : '#101E31';
  const buildings: Array<[number, number, number]> = [
    [0.02, 0.18, 0.06],
    [0.09, 0.25, 0.05],
    [0.16, 0.14, 0.07],
    [0.26, 0.21, 0.06],
    [0.68, 0.22, 0.06],
    [0.76, 0.16, 0.07],
    [0.85, 0.26, 0.05],
    [0.92, 0.19, 0.06],
  ];
  for (const [bx, bh, bw] of buildings) {
    ctx.fillRect(bx * w, horizonY - bh * h, bw * w, bh * h);
  }

  // 2. Shoulder / ground & textured asphalt surface
  ctx.fillStyle = duskSim ? '#0D131F' : '#151E2C';
  ctx.fillRect(0, horizonY, w, h - horizonY);

  // Perspective asphalt trapezoid
  const roadGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  roadGrad.addColorStop(0, duskSim ? '#141B29' : '#1B2536');
  roadGrad.addColorStop(1, duskSim ? '#0C111B' : '#121926');
  ctx.fillStyle = roadGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.37, horizonY);
  ctx.lineTo(w * 0.63, horizonY);
  ctx.lineTo(w * 1.04, h);
  ctx.lineTo(w * -0.04, h);
  ctx.closePath();
  ctx.fill();

  // Curb edges (red/white or yellow/black subtle Indian arterial curb)
  ctx.strokeStyle = duskSim ? 'rgba(245, 158, 11, 0.5)' : 'rgba(226, 232, 240, 0.45)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(w * 0.37, horizonY);
  ctx.lineTo(w * -0.04, h);
  ctx.moveTo(w * 0.63, horizonY);
  ctx.lineTo(w * 1.04, h);
  ctx.stroke();

  // Scrolling roadside streetlights & trees in perspective
  const poleCycle = 180;
  for (let i = 0; i < 6; i++) {
    const raw = ((i * (poleCycle / 6) + scrollDistancePx * 0.45) % poleCycle) / poleCycle;
    const t = Math.pow(raw, 2.2); // perspective acceleration near camera
    const py = horizonY + t * (h - horizonY);
    const spread = 0.14 + t * 0.46;
    const poleH = 12 + t * 88;

    for (const side of [-1, 1]) {
      const px = w * (0.5 + side * spread);
      ctx.strokeStyle = duskSim ? '#334155' : '#475569';
      ctx.lineWidth = 1.5 + t * 2.5;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, py - poleH);
      ctx.lineTo(px - side * (6 + t * 14), py - poleH);
      ctx.stroke();

      // Streetlight glow
      ctx.fillStyle = duskSim ? 'rgba(251, 191, 36, 0.85)' : 'rgba(186, 230, 253, 0.55)';
      ctx.beginPath();
      ctx.arc(px - side * (6 + t * 14), py - poleH, 1.5 + t * 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3. Perspective dashed lane markings (scroll stops cleanly when speed == 0)
  ctx.strokeStyle = duskSim ? 'rgba(245, 158, 11, 0.42)' : 'rgba(230, 237, 247, 0.42)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([24, 20]);
  ctx.lineDashOffset = -(scrollDistancePx % 44);
  [-0.17, 0.17].forEach((offset) => {
    ctx.beginPath();
    ctx.moveTo(w * (0.5 + offset * 0.26), horizonY);
    ctx.lineTo(w * (0.5 + offset * 2.15), h);
    ctx.stroke();
  });
  ctx.setLineDash([]);

  // 4. Glowing Ego Driving Corridor
  const corridorGrad = ctx.createLinearGradient(0, horizonY, 0, h);
  if (brakingPhase === 'COLLISION') {
    corridorGrad.addColorStop(0, 'rgba(239, 68, 68, 0.12)');
    corridorGrad.addColorStop(1, 'rgba(239, 68, 68, 0.34)');
  } else if (brakingPhase !== 'NONE') {
    corridorGrad.addColorStop(0, 'rgba(239, 68, 68, 0.04)');
    corridorGrad.addColorStop(1, 'rgba(239, 68, 68, 0.18)');
  } else if (hazardPromptText) {
    corridorGrad.addColorStop(0, 'rgba(245, 158, 11, 0.05)');
    corridorGrad.addColorStop(1, 'rgba(245, 158, 11, 0.18)');
  } else {
    corridorGrad.addColorStop(0, 'rgba(6, 182, 212, 0.03)');
    corridorGrad.addColorStop(1, 'rgba(6, 182, 212, 0.14)');
  }
  ctx.fillStyle = corridorGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.455, horizonY);
  ctx.lineTo(w * 0.545, horizonY);
  ctx.lineTo(w * 0.67, h);
  ctx.lineTo(w * 0.33, h);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle =
    brakingPhase !== 'NONE' ? 'rgba(248, 113, 113, 0.45)' : 'rgba(34, 211, 238, 0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(w * 0.455, horizonY);
  ctx.lineTo(w * 0.33, h);
  ctx.moveTo(w * 0.545, horizonY);
  ctx.lineTo(w * 0.67, h);
  ctx.stroke();

  // 5. Subtle ego vehicle hood edge at bottom for cockpit immersion
  const hoodGrad = ctx.createLinearGradient(0, h * 0.91, 0, h);
  hoodGrad.addColorStop(0, '#1E293B');
  hoodGrad.addColorStop(1, '#0B111A');
  ctx.fillStyle = hoodGrad;
  ctx.beginPath();
  ctx.moveTo(w * 0.14, h);
  ctx.quadraticCurveTo(w * 0.5, h * 0.89, w * 0.86, h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Collision red screen flash
  if (brakingPhase === 'COLLISION') {
    const flash = 0.18 + 0.14 * Math.sin(nowMs * 0.02);
    ctx.fillStyle = `rgba(239, 68, 68, ${flash})`;
    ctx.fillRect(0, 0, w, h);
  }

  // Left-side Live Simulation Safety Score Meter Bar (mirrors right-side speed bar)
  const sBarX = 12;
  const sBarY = 46;
  const sBarW = 10;
  const sBarH = h - 94;
  ctx.fillStyle = 'rgba(11, 17, 26, 0.78)';
  ctx.beginPath();
  ctx.roundRect(sBarX, sBarY, sBarW, sBarH, 5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const scoreFrac = Math.max(0, Math.min(1, safetyScore / 100));
  const sFillH = sBarH * scoreFrac;
  if (sFillH > 1) {
    ctx.fillStyle =
      safetyScore >= 85 ? '#10B981' : safetyScore >= 65 ? '#F59E0B' : '#EF4444';
    ctx.beginPath();
    ctx.roundRect(sBarX + 1.5, sBarY + sBarH - sFillH + 1.5, sBarW - 3, Math.max(2, sFillH - 3), 4);
    ctx.fill();
  }

  // Sleek Side Speed & Deceleration Bar (right edge, NO numeric speed text on bar)
  const barX = w - 20;
  const barY = 26;
  const barW = 10;
  const barH = h - 58;
  ctx.fillStyle = 'rgba(11, 17, 26, 0.78)';
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW, barH, 5);
  ctx.fill();
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
  ctx.lineWidth = 1;
  ctx.stroke();

  const speedFrac = Math.max(0, Math.min(1, egoSpeedKmh / 85));
  const fillH = barH * speedFrac;
  if (fillH > 1) {
    ctx.fillStyle =
      brakingPhase === 'COLLISION'
        ? '#EF4444'
        : coachState === 'BRAKE_HARD'
          ? '#EF4444'
          : brakingPhase === 'BRAKING'
            ? '#F97316'
            : coachState === 'START_BRAKING' || coachState === 'PREPARE'
              ? '#F59E0B'
              : '#10B981';
    ctx.beginPath();
    ctx.roundRect(barX + 1.5, barY + barH - fillH + 1.5, barW - 3, Math.max(2, fillH - 3), 4);
    ctx.fill();
  }

  // Safe gap marker on the side bar (when an in-lane gap exists)
  if (gapM !== null && gapM !== undefined && safeGapM !== null && safeGapM !== undefined) {
    const gapRatio = Math.max(0, Math.min(1, gapM / Math.max(1, safeGapM * 1.5)));
    const safeMarkerY = barY + barH - barH * (1 / 1.5);
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(barX - 4, safeMarkerY);
    ctx.lineTo(barX + barW + 2, safeMarkerY);
    ctx.stroke();

    // Small Gap readout pill beside the bar
    const gapPillText = `Gap ${gapM.toFixed(1)}m / Safe ${safeGapM.toFixed(0)}m`;
    ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    const gw = ctx.measureText(gapPillText).width + 12;
    ctx.fillStyle = 'rgba(11, 17, 26, 0.84)';
    ctx.beginPath();
    ctx.roundRect(barX - gw - 6, barY, gw, 18, 5);
    ctx.fill();
    ctx.fillStyle = gapRatio >= 1 / 1.5 ? '#34D399' : '#FBBF24';
    ctx.fillText(gapPillText, barX - gw, barY + 12.5);
  }

  // Prominent Driving Coach Strip at top of road view
  if (coachMessage) {
    const pulse = 0.85 + 0.15 * Math.sin(nowMs * 0.012);
    const bgMap: Record<CoachState, string> = {
      CLEAR: 'rgba(16, 185, 129, 0.22)',
      PREPARE: 'rgba(245, 158, 11, 0.28)',
      START_BRAKING: 'rgba(217, 119, 6, 0.90)',
      BRAKE_HARD: `rgba(220, 38, 38, ${0.95 * pulse})`,
      EASE_OFF: 'rgba(6, 182, 212, 0.85)',
      OK_TO_GO: 'rgba(16, 185, 129, 0.90)',
      COLLISION: `rgba(220, 38, 38, ${0.96 * pulse})`,
    };
    const borderMap: Record<CoachState, string> = {
      CLEAR: '#10B981',
      PREPARE: '#F59E0B',
      START_BRAKING: '#FDE68A',
      BRAKE_HARD: '#FCA5A5',
      EASE_OFF: '#A5F3FC',
      OK_TO_GO: '#6EE7B7',
      COLLISION: '#FCA5A5',
    };
    const boxW = Math.min(w - 110, 440);
    const bx = (w - boxW) / 2;
    const by = 40;
    ctx.fillStyle = bgMap[coachState];
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, 28, 8);
    ctx.fill();
    ctx.strokeStyle = borderMap[coachState];
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    const text =
      coachState === 'COLLISION' && impactSpeedKmh !== null && impactSpeedKmh !== undefined
        ? `COLLISION — impact at ${Math.round(impactSpeedKmh)} km/h`
        : coachMessage;
    ctx.fillText(text, w / 2, by + 18);
    ctx.textAlign = 'left';
  }

  // Braking / Stopped / Collision HUD Banner inside canvas
  if (brakingPhase !== 'NONE') {
    const isCollision = brakingPhase === 'COLLISION';
    const isStopped = brakingPhase === 'STOPPED' || (!isCollision && egoSpeedKmh <= 0.5);
    const pulse = 0.78 + 0.22 * Math.sin(nowMs * 0.01);
    ctx.fillStyle = isCollision
      ? `rgba(220, 38, 38, ${0.94 * pulse})`
      : isStopped
        ? 'rgba(16, 185, 129, 0.92)'
        : `rgba(239, 68, 68, ${0.88 * pulse})`;
    const boxW = Math.min(w - 52, 460);
    const bx = (w - boxW) / 2;
    const by = h - 42;
    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, 28, 6);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    const gapStr = stopGapM !== null && stopGapM !== undefined ? ` • Gap: ${stopGapM.toFixed(1)} m` : '';
    const label = isCollision
      ? `${severityLabel ?? 'IMPACT'} (${penalty ?? -25} Safety Score)`
      : isStopped
        ? `STOPPED (0 km/h)${gapStr} • Score: ${Math.round(safetyScore)} (+0 Penalty)`
        : `BRAKING (${Math.round(egoSpeedKmh)} km/h)`;
    ctx.fillText(label, w / 2, by + 18);
    ctx.textAlign = 'left';
  }

  ctx.restore();
  return horizonY;
}

/**
 * Draws a 2.5D rear/3-quarter silhouette for each Indian road actor.
 */
export function drawRoadActor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  actor: RoadSimActor,
  nowMs: number,
): void {
  ctx.save();

  // Ground contact shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.beginPath();
  ctx.ellipse(x + w * 0.5, y + h * 0.96, w * 0.48, Math.max(2, h * 0.07), 0, 0, Math.PI * 2);
  ctx.fill();

  if (actor.kind === 'SCOOTER') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.55;
    ctx.translate(cx, cy);
    ctx.rotate(actor.tippedOver ? 1.18 : (actor.leanRad ?? 0));
    ctx.translate(-cx, -cy);

    // Rear tire & mudguard
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(x + w * 0.39, y + h * 0.68, w * 0.22, h * 0.28);
    ctx.fillStyle = '#334155';
    ctx.fillRect(x + w * 0.35, y + h * 0.63, w * 0.3, h * 0.08);

    // Scooter rear body
    ctx.fillStyle = '#0EA5E9';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.25, y + h * 0.46, w * 0.5, h * 0.24, 5);
    ctx.fill();

    // Glowing red tail-light
    ctx.fillStyle = '#EF4444';
    ctx.fillRect(x + w * 0.36, y + h * 0.52, w * 0.28, Math.max(2, h * 0.06));

    // Side mirrors
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = Math.max(1, w * 0.04);
    ctx.beginPath();
    ctx.moveTo(x + w * 0.25, y + h * 0.36);
    ctx.lineTo(x + w * 0.08, y + h * 0.3);
    ctx.moveTo(x + w * 0.75, y + h * 0.36);
    ctx.lineTo(x + w * 0.92, y + h * 0.3);
    ctx.stroke();

    // Rider torso & helmet
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.26, y + h * 0.24, w * 0.48, h * 0.28, 4);
    ctx.fill();

    // Helmet
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.16, Math.max(4, w * 0.21), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(x + w * 0.36, y + h * 0.14, w * 0.28, Math.max(2, h * 0.06));
  } else if (actor.kind === 'AUTO_RICKSHAW') {
    // Rear wheels
    ctx.fillStyle = '#090D16';
    ctx.fillRect(x + w * 0.06, y + h * 0.74, w * 0.16, h * 0.23);
    ctx.fillRect(x + w * 0.78, y + h * 0.74, w * 0.16, h * 0.23);

    // Classic green-and-yellow lower body
    ctx.fillStyle = '#15803D';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.08, y + h * 0.45, w * 0.84, h * 0.36, 4);
    ctx.fill();

    // Yellow trim band
    ctx.fillStyle = '#FACC15';
    ctx.fillRect(x + w * 0.08, y + h * 0.42, w * 0.84, Math.max(2, h * 0.08));

    // Black canopy roof
    ctx.fillStyle = '#1E293B';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.16, y + h * 0.1);
    ctx.lineTo(x + w * 0.84, y + h * 0.1);
    ctx.lineTo(x + w * 0.92, y + h * 0.42);
    ctx.lineTo(x + w * 0.08, y + h * 0.42);
    ctx.closePath();
    ctx.fill();

    // Rear windshield
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(x + w * 0.24, y + h * 0.18, w * 0.52, h * 0.16);

    // Tail lights
    ctx.fillStyle = '#EF4444';
    ctx.fillRect(x + w * 0.12, y + h * 0.58, w * 0.14, Math.max(2, h * 0.07));
    ctx.fillRect(x + w * 0.74, y + h * 0.58, w * 0.14, Math.max(2, h * 0.07));
  } else if (actor.kind === 'TRUCK') {
    // Dual rear wheels
    ctx.fillStyle = '#090D16';
    ctx.fillRect(x + w * 0.06, y + h * 0.74, w * 0.2, h * 0.23);
    ctx.fillRect(x + w * 0.74, y + h * 0.74, w * 0.2, h * 0.23);

    // Tall cargo box
    ctx.fillStyle = '#475569';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.06, y + h * 0.06, w * 0.88, h * 0.68, 3);
    ctx.fill();

    // Rear door seam
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, y + h * 0.08);
    ctx.lineTo(x + w * 0.5, y + h * 0.72);
    ctx.stroke();

    // Red/white reflective hazard chevron bumper
    ctx.fillStyle = '#DC2626';
    ctx.fillRect(x + w * 0.06, y + h * 0.68, w * 0.88, Math.max(3, h * 0.08));
    ctx.fillStyle = '#F8FAFC';
    for (let i = 0; i < 4; i++) {
      ctx.fillRect(x + w * (0.1 + i * 0.22), y + h * 0.68, w * 0.1, Math.max(3, h * 0.08));
    }

    // Flashing amber hazard blinkers when stalled
    const blinkOn = actor.hazardFlash && Math.floor(nowMs / 360) % 2 === 0;
    ctx.fillStyle = blinkOn ? '#FBBF24' : '#78350F';
    ctx.fillRect(x + w * 0.09, y + h * 0.58, w * 0.14, Math.max(3, h * 0.07));
    ctx.fillRect(x + w * 0.77, y + h * 0.58, w * 0.14, Math.max(3, h * 0.07));
  } else if (actor.kind === 'CAR') {
    // Rear tires
    ctx.fillStyle = '#090D16';
    ctx.fillRect(x + w * 0.07, y + h * 0.72, w * 0.16, h * 0.24);
    ctx.fillRect(x + w * 0.77, y + h * 0.72, w * 0.16, h * 0.24);

    // Tapered cabin roofline
    ctx.fillStyle = '#334155';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.2, y + h * 0.14);
    ctx.lineTo(x + w * 0.8, y + h * 0.14);
    ctx.lineTo(x + w * 0.92, y + h * 0.44);
    ctx.lineTo(x + w * 0.08, y + h * 0.44);
    ctx.closePath();
    ctx.fill();

    // Tinted rear windshield
    ctx.fillStyle = '#0B1320';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.25, y + h * 0.18);
    ctx.lineTo(x + w * 0.75, y + h * 0.18);
    ctx.lineTo(x + w * 0.83, y + h * 0.4);
    ctx.lineTo(x + w * 0.17, y + h * 0.4);
    ctx.closePath();
    ctx.fill();

    // Sculpted rear body & bumper
    ctx.fillStyle = '#64748B';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.05, y + h * 0.42, w * 0.9, h * 0.36, 5);
    ctx.fill();

    // Tail-lights (brighten when braking!)
    ctx.fillStyle = actor.braking ? '#FF3B30' : '#DC2626';
    ctx.fillRect(x + w * 0.09, y + h * 0.47, w * 0.2, Math.max(3, h * 0.09));
    ctx.fillRect(x + w * 0.71, y + h * 0.47, w * 0.2, Math.max(3, h * 0.09));
    if (actor.braking) {
      // High-mount center brake light
      ctx.fillRect(x + w * 0.42, y + h * 0.39, w * 0.16, Math.max(2, h * 0.04));
    }

    // License plate detail
    ctx.fillStyle = '#E2E8F0';
    ctx.fillRect(x + w * 0.4, y + h * 0.58, w * 0.2, Math.max(2, h * 0.08));
  } else {
    // PEDESTRIAN with walking leg/arm swing
    const swing = Math.sin(actor.walkPhase ?? nowMs * 0.008) * w * 0.18;
    const cx = x + w * 0.5;

    // Legs
    ctx.strokeStyle = '#1E293B';
    ctx.lineWidth = Math.max(2, w * 0.14);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, y + h * 0.58);
    ctx.lineTo(cx - swing, y + h * 0.94);
    ctx.moveTo(cx, y + h * 0.58);
    ctx.lineTo(cx + swing, y + h * 0.94);
    ctx.stroke();

    // Arms
    ctx.strokeStyle = '#F59E0B';
    ctx.lineWidth = Math.max(1.5, w * 0.11);
    ctx.beginPath();
    ctx.moveTo(cx, y + h * 0.32);
    ctx.lineTo(cx + swing * 1.1, y + h * 0.55);
    ctx.moveTo(cx, y + h * 0.32);
    ctx.lineTo(cx - swing * 1.1, y + h * 0.55);
    ctx.stroke();

    // Torso
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.roundRect(x + w * 0.28, y + h * 0.26, w * 0.44, h * 0.34, 4);
    ctx.fill();

    // Head
    ctx.fillStyle = '#FDE68A';
    ctx.beginPath();
    ctx.arc(cx, y + h * 0.14, Math.max(3, w * 0.2), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export interface LabelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Computes a collision-free, canvas-clamped label position for a detection box.
 * Stacks upward/downward if it overlaps any previously placed label.
 */
export function placeNonOverlappingLabel(
  rx: number,
  ry: number,
  rw: number,
  pillW: number,
  pillH: number,
  canvasWidth: number,
  canvasHeight: number,
  placed: LabelRect[],
): { x: number; y: number } {
  const clampedX = Math.max(4, Math.min(canvasWidth - pillW - 4, rx));
  let candidateY = ry - pillH - 4;
  if (candidateY < 4) {
    candidateY = Math.min(canvasHeight - pillH - 4, ry + 4);
  }

  // Try stacking upward/downward to avoid overlap with already placed labels
  for (let attempt = 0; attempt < 6; attempt++) {
    const overlaps = placed.some(
      (p) =>
        clampedX < p.x + p.w + 4 &&
        clampedX + pillW + 4 > p.x &&
        candidateY < p.y + p.h + 3 &&
        candidateY + pillH + 3 > p.y,
    );
    if (!overlaps) break;
    const nextUp = candidateY - (pillH + 4);
    if (nextUp >= 4) {
      candidateY = nextUp;
    } else {
      candidateY = Math.min(canvasHeight - pillH - 4, candidateY + pillH + 4);
    }
  }

  // If still overlapping horizontally, shift beside the box if room
  if (
    placed.some(
      (p) =>
        clampedX < p.x + p.w + 4 &&
        clampedX + pillW + 4 > p.x &&
        candidateY < p.y + p.h + 3 &&
        candidateY + pillH + 3 > p.y,
    )
  ) {
    const besideX = Math.max(4, Math.min(canvasWidth - pillW - 4, rx + rw + 6));
    placed.push({ x: besideX, y: candidateY, w: pillW, h: pillH });
    return { x: besideX, y: candidateY };
  }

  placed.push({ x: clampedX, y: candidateY, w: pillW, h: pillH });
  return { x: clampedX, y: candidateY };
}

/**
 * Draws crisp corner-bracket target reticles (replacing plain rectangles) + collision-free HUD tag.
 */
export function drawCornerReticle(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  color: string,
  lineWidth: number,
  suppressed: boolean,
  tag: string,
  canvasWidth: number,
  canvasHeight = 360,
  placedLabels: LabelRect[] = [],
): void {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  if (suppressed) ctx.setLineDash([4, 3]);

  const corner = Math.max(6, Math.min(16, Math.min(rw, rh) * 0.28));

  ctx.beginPath();
  // Top-left
  ctx.moveTo(rx, ry + corner);
  ctx.lineTo(rx, ry);
  ctx.lineTo(rx + corner, ry);
  // Top-right
  ctx.moveTo(rx + rw - corner, ry);
  ctx.lineTo(rx + rw, ry);
  ctx.lineTo(rx + rw, ry + corner);
  // Bottom-right
  ctx.moveTo(rx + rw, ry + rh - corner);
  ctx.lineTo(rx + rw, ry + rh);
  ctx.lineTo(rx + rw - corner, ry + rh);
  // Bottom-left
  ctx.moveTo(rx + corner, ry + rh);
  ctx.lineTo(rx, ry + rh);
  ctx.lineTo(rx, ry + rh - corner);
  ctx.stroke();
  ctx.setLineDash([]);

  // Compact collision-free HUD Tag
  ctx.font = 'bold 10px ui-monospace, SFMono-Regular, Menlo, monospace';
  const textW = ctx.measureText(tag).width;
  const pillW = Math.min(canvasWidth - 8, textW + 10);
  const pillH = 16;
  const pos = placeNonOverlappingLabel(
    rx,
    ry,
    rw,
    pillW,
    pillH,
    canvasWidth,
    canvasHeight,
    placedLabels,
  );

  ctx.fillStyle = 'rgba(11, 17, 26, 0.88)';
  ctx.beginPath();
  ctx.roundRect(pos.x, pos.y, pillW, pillH, 4);
  ctx.fill();

  ctx.fillStyle = color;
  ctx.fillText(tag, pos.x + 5, pos.y + 11.5);
  ctx.restore();
}
