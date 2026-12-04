import { describe, expect, it } from 'vitest';
import {
  bboxContains,
  bboxOfPoints,
  bboxOfPolygonal,
  circleRing,
  destination,
  expandBbox,
  formatDegMin,
  formatLatLng,
  formatMiles,
  haversineMeters,
  lerpLngLat,
  METERS_PER_MILE,
  mercatorWorld,
  mercatorWorldToLngLat,
  metersPerWorldUnit,
  pointInPolygonal,
  type PolygonalGeometry,
} from './geo';

const square: PolygonalGeometry = {
  type: 'Polygon',
  coordinates: [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
      [0, 0],
    ],
    [
      [4, 4],
      [6, 4],
      [6, 6],
      [4, 6],
      [4, 4],
    ],
  ],
};

describe('geo helpers', () => {
  it('measures great-circle distance', () => {
    // One degree of latitude is about 111.2 km.
    expect(haversineMeters([-121.5, 39], [-121.5, 40]) / 1000).toBeCloseTo(111.2, 0);
    expect(haversineMeters([-121.5, 38.58], [-121.5, 38.58])).toBe(0);
  });

  it('tests points against polygons and honours holes', () => {
    expect(pointInPolygonal([2, 2], square)).toBe(true);
    expect(pointInPolygonal([5, 5], square)).toBe(false);
    expect(pointInPolygonal([11, 5], square)).toBe(false);
    expect(
      pointInPolygonal([12, 12], {
        type: 'MultiPolygon',
        coordinates: [
          square.coordinates,
          [
            [
              [11, 11],
              [13, 11],
              [13, 13],
              [11, 13],
              [11, 11],
            ],
          ],
        ],
      }),
    ).toBe(true);
  });

  it('computes and expands bounding boxes', () => {
    expect(bboxOfPolygonal(square)).toEqual([0, 0, 10, 10]);
    expect(bboxOfPoints([])).toBeNull();
    expect(
      bboxOfPoints([
        [1, 2],
        [-3, 5],
      ]),
    ).toEqual([-3, 2, 1, 5]);
    expect(expandBbox([0, 0, 10, 20], 0.1)).toEqual([-1, -2, 11, 22]);
    expect(bboxContains([0, 0, 10, 10], [10, 10])).toBe(true);
    expect(bboxContains([0, 0, 10, 10], [10.1, 5])).toBe(false);
  });

  it('round-trips Web Mercator world coordinates', () => {
    const [x, y] = mercatorWorld([-121.4944, 38.5816]);
    const [lng, lat] = mercatorWorldToLngLat([x, y]);
    expect(lng).toBeCloseTo(-121.4944, 9);
    expect(lat).toBeCloseTo(38.5816, 9);
    expect(mercatorWorld([0, 0])).toEqual([0.5, 0.5]);
    // The world is narrower in ground metres away from the equator.
    expect(metersPerWorldUnit(60)).toBeCloseTo(metersPerWorldUnit(0) / 2, 0);
  });

  it('formats coordinates for people', () => {
    expect(formatLatLng(38.5816, -121.4944)).toBe('38.5816° N, 121.4944° W');
    expect(formatDegMin(38.5, 'lat')).toBe('38°30′N');
    expect(formatDegMin(-121.5, 'lng')).toBe('121°30′W');
    expect(formatDegMin(39.9999, 'lat')).toBe('40°00′N');
  });
});

describe('distance helpers', () => {
  const origin: [number, number] = [-121.4944, 38.5816];

  it('finds the point a given distance away on a bearing', () => {
    const north = destination(origin, METERS_PER_MILE, 0);
    const east = destination(origin, METERS_PER_MILE, 90);
    expect(north[0]).toBeCloseTo(origin[0], 6);
    expect(north[1]).toBeGreaterThan(origin[1]);
    expect(east[0]).toBeGreaterThan(origin[0]);
    expect(haversineMeters(origin, north)).toBeCloseTo(METERS_PER_MILE, 3);
    expect(haversineMeters(origin, east)).toBeCloseTo(METERS_PER_MILE, 3);
  });

  it('draws a closed ring every point of which is the same distance from the centre', () => {
    const ring = circleRing(origin, 3 * METERS_PER_MILE, 36);
    expect(ring).toHaveLength(37);
    expect(ring[0]).toEqual(ring.at(-1));
    for (const point of ring)
      expect(haversineMeters(origin, point)).toBeCloseTo(3 * METERS_PER_MILE, 2);
  });

  it('interpolates between two points and formats miles', () => {
    expect(lerpLngLat([0, 0], [10, 20], 0.25)).toEqual([2.5, 5]);
    expect(formatMiles(3541)).toBe('2.2 mi');
    expect(formatMiles(480)).toBe('0.30 mi');
  });
});
