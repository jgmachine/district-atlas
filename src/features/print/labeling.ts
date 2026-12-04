/**
 * Label placement for the printed map.
 *
 * Rule one: a site label is never dropped. Each site tries eight positions beside
 * its marker, then the same directions further out with a leader line; if every
 * position collides, the least-bad one is used and reported as a warning.
 * Street, creek and place names are lower priority and are simply left out when
 * they would collide.
 */
import type { Rect } from './projection';

type Box = { x0: number; y0: number; x1: number; y1: number };
type Circle = { cx: number; cy: number; r: number };

export class CollisionIndex {
  private readonly boxes: Box[] = [];
  private readonly circles: Circle[] = [];

  addBox(box: Box): void {
    this.boxes.push(box);
  }
  addCircle(circle: Circle): void {
    this.circles.push(circle);
  }

  /** Overlap area with everything already placed (0 when free). */
  boxOverlap(box: Box): number {
    let overlap = 0;
    for (const other of this.boxes) {
      const w = Math.min(box.x1, other.x1) - Math.max(box.x0, other.x0);
      const h = Math.min(box.y1, other.y1) - Math.max(box.y0, other.y0);
      if (w > 0 && h > 0) overlap += w * h;
    }
    for (const circle of this.circles)
      if (circleHitsBox(circle, box)) overlap += circle.r * circle.r;
    return overlap;
  }

  circlesFree(circles: Circle[]): boolean {
    for (const circle of circles) {
      for (const box of this.boxes) if (circleHitsBox(circle, box)) return false;
      for (const other of this.circles) {
        const dx = circle.cx - other.cx;
        const dy = circle.cy - other.cy;
        const reach = circle.r + other.r;
        if (dx * dx + dy * dy < reach * reach) return false;
      }
    }
    return true;
  }
}

function circleHitsBox(circle: Circle, box: Box): boolean {
  const nx = Math.max(box.x0, Math.min(circle.cx, box.x1));
  const ny = Math.max(box.y0, Math.min(circle.cy, box.y1));
  const dx = circle.cx - nx;
  const dy = circle.cy - ny;
  return dx * dx + dy * dy < circle.r * circle.r;
}

/* ------------------------------ site labels ------------------------------ */

export type SiteLabelInput = {
  id: string;
  x: number;
  y: number;
  radius: number;
  width: number;
  priority: number;
};
export type SiteLabelPlacement = {
  id: string;
  /** Baseline start of the text. */
  textX: number;
  textY: number;
  /** Leader line from the marker edge to the label, when the label sits away from it. */
  leader?: [number, number, number, number];
  crowded: boolean;
};

const DIRECTIONS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0.72, -0.72],
  [0.72, 0.72],
  [-0.72, -0.72],
  [-0.72, 0.72],
  [0, -1],
  [0, 1],
];

export function placeSiteLabels(
  sites: SiteLabelInput[],
  frame: Rect,
  fontSize: number,
  capHeight: number,
  index: CollisionIndex,
): SiteLabelPlacement[] {
  const gap = fontSize * 0.32;
  // Markers block labels of other sites, so register them all first.
  for (const site of sites)
    index.addBox({
      x0: site.x - site.radius - 1,
      y0: site.y - site.radius - 1,
      x1: site.x + site.radius + 1,
      y1: site.y + site.radius + 1,
    });

  const placements: SiteLabelPlacement[] = [];
  const ordered = [...sites].sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  for (const site of ordered) {
    let best: { placement: SiteLabelPlacement; box: Box; cost: number } | undefined;
    search: for (let ring = 0; ring < 4; ring += 1) {
      const reach = site.radius + gap + ring * fontSize * 1.5;
      for (const [dx, dy] of DIRECTIONS) {
        const ax = site.x + dx * reach;
        const ay = site.y + dy * reach;
        const x0 = dx > 0.1 ? ax : dx < -0.1 ? ax - site.width : ax - site.width / 2;
        const top = dy > 0.1 ? ay : dy < -0.1 ? ay - capHeight : ay - capHeight / 2;
        const pad = fontSize * 0.14;
        const box = {
          x0: x0 - pad,
          y0: top - pad,
          x1: x0 + site.width + pad,
          y1: top + capHeight + pad,
        };
        if (
          box.x0 < frame.x + 4 ||
          box.y0 < frame.y + 4 ||
          box.x1 > frame.x + frame.width - 4 ||
          box.y1 > frame.y + frame.height - 4
        )
          continue;
        // Its own marker is in the index; a label directly beside it does not count as a collision.
        const cost = index.boxOverlap(box) + ring * 0.001;
        const leader: SiteLabelPlacement['leader'] =
          ring === 0
            ? undefined
            : [
                site.x + dx * (site.radius + 1),
                site.y + dy * (site.radius + 1),
                dx > 0.1 ? x0 - pad : dx < -0.1 ? x0 + site.width + pad : ax,
                dy > 0.1 ? top - pad : dy < -0.1 ? top + capHeight + pad : ay,
              ];
        const candidate = {
          placement: { id: site.id, textX: x0, textY: top + capHeight, leader, crowded: cost >= 1 },
          box,
          cost,
        };
        if (!best || cost < best.cost) best = candidate;
        if (cost < 1) break search;
      }
    }
    if (!best) {
      // Only possible when the marker sits against the frame edge with no room at all.
      best = {
        placement: {
          id: site.id,
          textX: site.x + site.radius + gap,
          textY: site.y + capHeight / 2,
          crowded: true,
        },
        box: {
          x0: site.x,
          y0: site.y - capHeight,
          x1: site.x + site.width,
          y1: site.y + capHeight,
        },
        cost: Infinity,
      };
    }
    index.addBox(best.box);
    placements.push(best.placement);
  }
  return placements;
}

/* ------------------------------ labels along lines ------------------------------ */

export type LinePlacement = { x: number; y: number; angle: number };

/** Clips a polyline (flat [x, y, ...]) to a rectangle, returning the pieces inside it. */
export function clipPolyline(points: number[], rect: Rect): number[][] {
  const xMin = rect.x;
  const yMin = rect.y;
  const xMax = rect.x + rect.width;
  const yMax = rect.y + rect.height;
  const pieces: number[][] = [];
  let current: number[] = [];
  for (let i = 0; i + 3 < points.length; i += 2) {
    let x0 = points[i]!;
    let y0 = points[i + 1]!;
    let x1 = points[i + 2]!;
    let y1 = points[i + 3]!;
    // Liang-Barsky
    let t0 = 0;
    let t1 = 1;
    const dx = x1 - x0;
    const dy = y1 - y0;
    let visible = true;
    for (const [p, q] of [
      [-dx, x0 - xMin],
      [dx, xMax - x0],
      [-dy, y0 - yMin],
      [dy, yMax - y0],
    ] as [number, number][]) {
      if (p === 0) {
        if (q < 0) visible = false;
      } else {
        const r = q / p;
        if (p < 0) t0 = Math.max(t0, r);
        else t1 = Math.min(t1, r);
      }
    }
    if (!visible || t0 > t1) {
      if (current.length >= 4) pieces.push(current);
      current = [];
      continue;
    }
    const cx0 = x0 + t0 * dx;
    const cy0 = y0 + t0 * dy;
    x1 = x0 + t1 * dx;
    y1 = y0 + t1 * dy;
    x0 = cx0;
    y0 = cy0;
    if (current.length === 0 || t0 > 0) {
      if (current.length >= 4) pieces.push(current);
      current = [x0, y0];
    }
    current.push(x1, y1);
    if (t1 < 1) {
      pieces.push(current);
      current = [];
    }
  }
  if (current.length >= 4) pieces.push(current);
  return pieces;
}

/**
 * Finds the straightest stretch of a polyline long enough for a label and returns
 * where to centre the text and at what angle, or null if the line is too short or
 * too bent. `baseline` nudges the text so its x-height sits on the line.
 */
export function placeAlongLine(
  points: number[],
  textWidth: number,
  fontSize: number,
): (LinePlacement & { score: number }) | null {
  const count = points.length / 2;
  if (count < 2) return null;
  const cumulative = new Float64Array(count);
  for (let i = 1; i < count; i += 1) {
    cumulative[i] =
      cumulative[i - 1]! +
      Math.hypot(points[i * 2]! - points[i * 2 - 2]!, points[i * 2 + 1]! - points[i * 2 - 1]!);
  }
  const total = cumulative[count - 1]!;
  const needed = textWidth + fontSize * 1.6;
  if (total < needed) return null;

  const at = (distance: number): [number, number] => {
    let i = 1;
    while (i < count - 1 && cumulative[i]! < distance) i += 1;
    const span = cumulative[i]! - cumulative[i - 1]! || 1;
    const t = (distance - cumulative[i - 1]!) / span;
    return [
      points[i * 2 - 2]! + (points[i * 2]! - points[i * 2 - 2]!) * t,
      points[i * 2 - 1]! + (points[i * 2 + 1]! - points[i * 2 - 1]!) * t,
    ];
  };

  let best: (LinePlacement & { score: number }) | null = null;
  const step = Math.max(fontSize, (total - needed) / 24);
  for (
    let start = fontSize * 0.8;
    start + textWidth <= total - fontSize * 0.8 + 0.001;
    start += step
  ) {
    const [ax, ay] = at(start);
    const [bx, by] = at(start + textWidth);
    const chord = Math.hypot(bx - ax, by - ay) || 1;
    let deviation = 0;
    for (let i = 0; i < count; i += 1) {
      if (cumulative[i]! <= start || cumulative[i]! >= start + textWidth) continue;
      const px = points[i * 2]!;
      const py = points[i * 2 + 1]!;
      deviation = Math.max(
        deviation,
        Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / chord,
      );
    }
    if (deviation > fontSize * 0.42) continue;
    const offCentre = Math.abs(start + textWidth / 2 - total / 2) / total;
    const score = deviation / fontSize + offCentre * 0.5;
    if (!best || score < best.score) {
      let angle = (Math.atan2(by - ay, bx - ax) * 180) / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      best = { x: (ax + bx) / 2, y: (ay + by) / 2, angle, score };
    }
  }
  return best;
}

/** Circles covering a rotated label, for collision tests that do not waste space on diagonals. */
export function labelCircles(
  placement: LinePlacement,
  textWidth: number,
  fontSize: number,
): Circle[] {
  const radians = (placement.angle * Math.PI) / 180;
  const r = fontSize * 0.62;
  const n = Math.max(2, Math.ceil(textWidth / (r * 1.5)));
  const circles: Circle[] = [];
  for (let i = 0; i < n; i += 1) {
    const offset = (i / (n - 1) - 0.5) * (textWidth - r);
    circles.push({
      cx: placement.x + Math.cos(radians) * offset,
      cy: placement.y + Math.sin(radians) * offset,
      r,
    });
  }
  return circles;
}
