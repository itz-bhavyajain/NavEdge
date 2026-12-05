import { describe, expect, it } from 'vitest';
import { placeNonOverlappingLabel, type LabelRect } from '../roadRenderer';

describe('placeNonOverlappingLabel', () => {
  it('clamps label within canvas bounds', () => {
    const placed: LabelRect[] = [];
    const pos = placeNonOverlappingLabel(600, 10, 80, 140, 16, 640, 360, placed);
    expect(pos.x).toBeLessThanOrEqual(640 - 140 - 4);
    expect(pos.y).toBeGreaterThanOrEqual(4);
  });

  it('stacks labels vertically so two close detections never overlap', () => {
    const placed: LabelRect[] = [];
    const p1 = placeNonOverlappingLabel(200, 160, 80, 140, 16, 640, 360, placed);
    const p2 = placeNonOverlappingLabel(210, 160, 80, 140, 16, 640, 360, placed);
    const overlapsY = Math.abs(p1.y - p2.y) < 16;
    expect(overlapsY).toBe(false);
  });
});
