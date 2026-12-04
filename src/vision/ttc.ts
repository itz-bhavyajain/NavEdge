import type { RoadDetection } from '../types/edge';

export type IndianRoadLabel = RoadDetection['label'];

// Calibrated apparent-height constants (distanceM ≈ K / boxHeightNorm)
const HEIGHT_CONSTANTS: Record<IndianRoadLabel, number> = {
  Pedestrian: 4.2,
  'Two-Wheeler': 4.6,
  Vehicle: 5.8,
};

export function mapCocoClassToIndianRoad(rawLabel: string): IndianRoadLabel | null {
  const l = rawLabel.toLowerCase().trim();
  if (l === 'person') return 'Pedestrian';
  if (l === 'motorcycle' || l === 'bicycle') return 'Two-Wheeler';
  if (l === 'car' || l === 'bus' || l === 'truck') return 'Vehicle';
  return null;
}

/**
 * Estimates distance (meters) from normalized bounding-box height (boxHeightPx / frameHeightPx).
 */
export function estimateDistanceM(label: IndianRoadLabel, boxHeightNorm: number): number {
  const h = Math.max(0.03, Math.min(0.95, boxHeightNorm));
  const dist = HEIGHT_CONSTANTS[label] / h;
  return Number(Math.max(1.5, Math.min(90, dist)).toFixed(1));
}

/**
 * Computes horizontal overlap percentage (0..100%) of a normalized box with the ego lane corridor.
 */
export function computeEgoCorridorOverlap(
  box: { x: number; w: number },
  corridorLeft = 0.34,
  corridorRight = 0.66,
): number {
  const boxLeft = box.x;
  const boxRight = box.x + box.w;
  const boxWidth = Math.max(1e-4, box.w);

  const interLeft = Math.max(boxLeft, corridorLeft);
  const interRight = Math.min(boxRight, corridorRight);
  if (interRight <= interLeft) return 0;

  return Math.round(((interRight - interLeft) / boxWidth) * 100);
}

/**
 * Computes Time-To-Collision (seconds) from distance change + ego speed.
 * Returns null when obstacle is not converging.
 */
export function computeTtcSeconds(
  distanceM: number,
  prevDistanceM: number | null,
  dtSec: number,
  egoSpeedKmh: number,
): number | null {
  if (dtSec <= 0.005) return null;

  const boxClosingRateMps =
    prevDistanceM !== null ? (prevDistanceM - distanceM) / dtSec : 0;
  // Blend box closing rate with ego speed baseline if object is stationary/slowing
  const egoMps = Math.max(0, egoSpeedKmh / 3.6);
  const effectiveClosing =
    prevDistanceM !== null
      ? boxClosingRateMps > 0.4
        ? boxClosingRateMps
        : egoMps * 0.25 + boxClosingRateMps
      : egoMps * 0.5;

  if (effectiveClosing <= 0.35) return null;
  const ttc = distanceM / Math.max(0.1, effectiveClosing);
  return Number(Math.max(0.2, Math.min(25, ttc)).toFixed(2));
}
