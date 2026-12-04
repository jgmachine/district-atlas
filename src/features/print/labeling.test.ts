import { describe, expect, it } from 'vitest';
import {
  clipPolyline,
  CollisionIndex,
  labelCircles,
  placeAlongLine,
  placeSiteLabels,
  type SiteLabelInput,
} from './labeling';

const frame = { x: 0, y: 0, width: 1000, height: 1000 };
const site = (id: string, x: number, y: number, priority = 0): SiteLabelInput => ({
  id,
  x,
  y,
  radius: 8,
  width: 90,
  priority,
});

describe('site label placement', () => {
  it('places a lone label right beside its marker with no leader line', () => {
    const [placement] = placeSiteLabels([site('a', 500, 500)], frame, 16, 11, new CollisionIndex());
    expect(placement!.leader).toBeUndefined();
    expect(placement!.crowded).toBe(false);
    expect(placement!.textX).toBeGreaterThan(508);
  });

  it('never drops a label, even in a tight cluster', () => {
    const cluster = Array.from({ length: 14 }, (_, i) =>
      site(`s${i}`, 480 + (i % 4) * 14, 480 + Math.floor(i / 4) * 14),
    );
    const placements = placeSiteLabels(cluster, frame, 16, 11, new CollisionIndex());
    expect(placements).toHaveLength(cluster.length);
    expect(new Set(placements.map((p) => p.id)).size).toBe(cluster.length);
    expect(placements.some((p) => p.leader !== undefined)).toBe(true);
  });

  it('keeps labels of well-separated sites from overlapping', () => {
    const placements = placeSiteLabels(
      [site('a', 300, 500), site('b', 420, 500), site('c', 360, 530)],
      frame,
      16,
      11,
      new CollisionIndex(),
    );
    const boxes = placements.map((p) => ({
      x0: p.textX,
      x1: p.textX + 90,
      y0: p.textY - 11,
      y1: p.textY,
    }));
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const overlap =
          Math.min(boxes[i]!.x1, boxes[j]!.x1) > Math.max(boxes[i]!.x0, boxes[j]!.x0) &&
          Math.min(boxes[i]!.y1, boxes[j]!.y1) > Math.max(boxes[i]!.y0, boxes[j]!.y0);
        expect(overlap, `${placements[i]!.id} vs ${placements[j]!.id}`).toBe(false);
      }
    }
  });

  it('keeps labels inside the map frame', () => {
    const [placement] = placeSiteLabels(
      [site('edge', 985, 500)],
      frame,
      16,
      11,
      new CollisionIndex(),
    );
    expect(placement!.textX + 90).toBeLessThanOrEqual(1000);
  });

  it('places higher-priority sites first', () => {
    const index = new CollisionIndex();
    const placements = placeSiteLabels(
      [site('low', 500, 500, 5), site('high', 500, 520, 0)],
      frame,
      16,
      11,
      index,
    );
    expect(placements[0]!.id).toBe('high');
  });
});

describe('labels along lines', () => {
  it('clips a polyline to the frame', () => {
    const pieces = clipPolyline([-100, 500, 500, 500, 1200, 500], frame);
    expect(pieces).toHaveLength(1);
    expect(pieces[0]![0]).toBeCloseTo(0);
    expect(pieces[0]!.at(-2)).toBeCloseTo(1000);
    expect(clipPolyline([-50, -50, -10, -10], frame)).toHaveLength(0);
  });

  it('labels a straight street at its angle and refuses a short or sharply bent one', () => {
    const straight = placeAlongLine([100, 100, 500, 500], 120, 10);
    expect(straight).not.toBeNull();
    expect(straight!.angle).toBeCloseTo(45, 3);
    expect(placeAlongLine([100, 100, 150, 100], 120, 10)).toBeNull();
    expect(placeAlongLine([100, 100, 180, 100, 180, 180, 260, 180], 150, 10)).toBeNull();
  });

  it('keeps text upright on lines drawn right-to-left', () => {
    const placement = placeAlongLine([500, 100, 100, 100], 120, 10);
    expect(Math.abs(placement!.angle)).toBeLessThan(1);
  });

  it('detects collisions between rotated labels', () => {
    const index = new CollisionIndex();
    const first = labelCircles({ x: 300, y: 300, angle: 45 }, 120, 10);
    expect(index.circlesFree(first)).toBe(true);
    first.forEach((circle) => index.addCircle(circle));
    expect(index.circlesFree(labelCircles({ x: 310, y: 305, angle: -45 }, 120, 10))).toBe(false);
    expect(index.circlesFree(labelCircles({ x: 600, y: 600, angle: 45 }, 120, 10))).toBe(true);
  });
});
