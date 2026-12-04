import { describe, expect, it } from 'vitest';
import {
  computeEgoCorridorOverlap,
  computeTtcSeconds,
  estimateDistanceM,
  mapCocoClassToIndianRoad,
} from '../ttc';

describe('Road Vision TTC & Corridor Geometry', () => {
  it('maps COCO classes to Indian road categories', () => {
    expect(mapCocoClassToIndianRoad('person')).toBe('Pedestrian');
    expect(mapCocoClassToIndianRoad('motorcycle')).toBe('Two-Wheeler');
    expect(mapCocoClassToIndianRoad('bicycle')).toBe('Two-Wheeler');
    expect(mapCocoClassToIndianRoad('car')).toBe('Vehicle');
    expect(mapCocoClassToIndianRoad('bus')).toBe('Vehicle');
    expect(mapCocoClassToIndianRoad('truck')).toBe('Vehicle');
    expect(mapCocoClassToIndianRoad('potted plant')).toBeNull();
  });

  it('estimates closer distance for larger normalized box heights', () => {
    const farDist = estimateDistanceM('Vehicle', 0.12);
    const nearDist = estimateDistanceM('Vehicle', 0.45);
    expect(nearDist).toBeLessThan(farDist);
    expect(nearDist).toBeGreaterThanOrEqual(1.5);
  });

  it('computes ego corridor overlap percentage accurately', () => {
    expect(computeEgoCorridorOverlap({ x: 0.4, w: 0.2 })).toBe(100);
    expect(computeEgoCorridorOverlap({ x: 0.05, w: 0.15 })).toBe(0);
    expect(computeEgoCorridorOverlap({ x: 0.24, w: 0.2 })).toBe(50);
  });

  it('computes TTC when an obstacle is closing in', () => {
    const ttc = computeTtcSeconds(18, 22, 0.2, 50);
    expect(ttc).not.toBeNull();
    expect(ttc!).toBeCloseTo(0.9, 1);
  });

  it('returns null TTC when dt is too small or vehicle is not converging', () => {
    expect(computeTtcSeconds(20, 20, 0.001, 50)).toBeNull();
    expect(computeTtcSeconds(30, 20, 1.0, 0)).toBeNull();
  });
});
