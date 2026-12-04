/** Small, dependency-free geographic helpers shared by the app, the print renderer and the data scripts. */

export type LngLat = [longitude: number, latitude: number];
/** [west, south, east, north] in degrees. */
export type Bbox = [number, number, number, number];

type Position = number[];
type PolygonCoords = Position[][];
export type PolygonalGeometry =
  | { type: 'Polygon'; coordinates: PolygonCoords }
  | { type: 'MultiPolygon'; coordinates: PolygonCoords[] };

const EARTH_RADIUS_M = 6_371_008.8;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in metres. */
export function haversineMeters(a: LngLat, b: LngLat): number {
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function polygons(geometry: PolygonalGeometry): PolygonCoords[] {
  return geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
}

function pointInRing(point: LngLat, ring: Position[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i] as [number, number];
    const [xj, yj] = ring[j] as [number, number];
    if (
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

/** Even-odd point-in-polygon test that honours holes. */
export function pointInPolygonal(point: LngLat, geometry: PolygonalGeometry): boolean {
  return polygons(geometry).some((rings) => {
    const [outer, ...holes] = rings;
    return (
      outer !== undefined &&
      pointInRing(point, outer) &&
      !holes.some((hole) => pointInRing(point, hole))
    );
  });
}

export function bboxOfPolygonal(geometry: PolygonalGeometry): Bbox {
  const bbox: Bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const rings of polygons(geometry)) {
    for (const position of rings[0] ?? []) {
      const [x, y] = position as [number, number];
      bbox[0] = Math.min(bbox[0], x);
      bbox[1] = Math.min(bbox[1], y);
      bbox[2] = Math.max(bbox[2], x);
      bbox[3] = Math.max(bbox[3], y);
    }
  }
  return bbox;
}

export function bboxOfPoints(points: LngLat[]): Bbox | null {
  if (points.length === 0) return null;
  const bbox: Bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, y] of points) {
    bbox[0] = Math.min(bbox[0], x);
    bbox[1] = Math.min(bbox[1], y);
    bbox[2] = Math.max(bbox[2], x);
    bbox[3] = Math.max(bbox[3], y);
  }
  return bbox;
}

export function expandBbox(bbox: Bbox, fraction: number): Bbox {
  const dx = (bbox[2] - bbox[0]) * fraction;
  const dy = (bbox[3] - bbox[1]) * fraction;
  return [bbox[0] - dx, bbox[1] - dy, bbox[2] + dx, bbox[3] + dy];
}

export function bboxContains(bbox: Bbox, point: LngLat): boolean {
  return point[0] >= bbox[0] && point[0] <= bbox[2] && point[1] >= bbox[1] && point[1] <= bbox[3];
}

/* ---- Web Mercator (the projection of the basemap tiles) ---- */

/** Longitude/latitude to "world" coordinates in [0, 1], y growing southward. */
export function mercatorWorld([lng, lat]: LngLat): [number, number] {
  const x = (lng + 180) / 360;
  const s = Math.sin(toRad(lat));
  const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  return [x, y];
}

export function mercatorWorldToLngLat([x, y]: [number, number]): LngLat {
  const lng = x * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;
  return [lng, lat];
}

/** The point `meters` from `origin` on a compass bearing (degrees clockwise from north). */
export function destination(origin: LngLat, meters: number, bearingDegrees: number): LngLat {
  const angular = meters / EARTH_RADIUS_M;
  const bearing = toRad(bearingDegrees);
  const lat1 = toRad(origin[1]);
  const lat2 = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lng2 =
    toRad(origin[0]) +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat2),
    );
  return [(lng2 * 180) / Math.PI, (lat2 * 180) / Math.PI];
}

/** A closed ring of points `meters` from `center`, starting due north and running clockwise. */
export function circleRing(center: LngLat, meters: number, steps = 72): LngLat[] {
  return Array.from({ length: steps + 1 }, (_, i) =>
    destination(center, meters, (i % steps) * (360 / steps)),
  );
}

/** A point part of the way from `a` to `b`. Straight in degrees, which is fine at city scale. */
export function lerpLngLat(a: LngLat, b: LngLat, t: number): LngLat {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

export const METERS_PER_MILE = 1609.344;

/** 3541 → "2.2 mi"; short distances keep two decimals: 480 → "0.30 mi". */
export function formatMiles(meters: number): string {
  const miles = meters / METERS_PER_MILE;
  return `${miles.toFixed(miles < 1 ? 2 : 1)} mi`;
}

/** Ground metres covered by one world unit at a latitude (Mercator scale factor applied). */
export function metersPerWorldUnit(latitude: number): number {
  return 2 * Math.PI * 6_378_137 * Math.cos(toRad(latitude));
}

/* ---- Formatting ---- */

/** 38.5816, -121.4944 → "38.5816° N, 121.4944° W" */
export function formatLatLng(latitude: number, longitude: number, digits = 4): string {
  const lat = `${Math.abs(latitude).toFixed(digits)}° ${latitude >= 0 ? 'N' : 'S'}`;
  const lng = `${Math.abs(longitude).toFixed(digits)}° ${longitude >= 0 ? 'E' : 'W'}`;
  return `${lat}, ${lng}`;
}

/** Decimal degrees to degrees and minutes, for map-edge ticks: 38.5 → "38°30′N". */
export function formatDegMin(value: number, axis: 'lat' | 'lng'): string {
  const hemisphere = axis === 'lat' ? (value >= 0 ? 'N' : 'S') : value >= 0 ? 'E' : 'W';
  const abs = Math.abs(value);
  let degrees = Math.floor(abs + 1e-9);
  let minutes = Math.round((abs - degrees) * 60);
  if (minutes === 60) {
    degrees += 1;
    minutes = 0;
  }
  return `${degrees}°${String(minutes).padStart(2, '0')}′${hemisphere}`;
}
