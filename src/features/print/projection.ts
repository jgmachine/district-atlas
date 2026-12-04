import {
  mercatorWorld,
  mercatorWorldToLngLat,
  metersPerWorldUnit,
  type Bbox,
  type LngLat,
} from '@/lib/geo';
import type { WorldBox } from './tileData';

export type Rect = { x: number; y: number; width: number; height: number };

export type MapProjection = {
  frame: Rect;
  /** World-space rectangle shown in the frame. */
  world: WorldBox;
  /** Geographic bounds of the frame. */
  bbox: Bbox;
  /** Ground metres represented by one output unit (point), at the centre latitude. */
  metersPerUnit: number;
  centerLatitude: number;
  project(point: LngLat): [number, number];
  projectWorld(wx: number, wy: number): [number, number];
};

/**
 * Fits a geographic box into a frame, growing the box where needed so it has the
 * frame's proportions. Web Mercator is used because the basemap tiles are in it;
 * over an area this small it is conformal with a scale change of well under 1 %.
 */
export function fitProjection(bbox: Bbox, frame: Rect, marginFraction = 0): MapProjection {
  const [wx0, wyNorth] = mercatorWorld([bbox[0], bbox[3]]);
  const [wx1, wySouth] = mercatorWorld([bbox[2], bbox[1]]);
  let width = (wx1 - wx0) * (1 + marginFraction * 2);
  let height = (wySouth - wyNorth) * (1 + marginFraction * 2);
  const cx = (wx0 + wx1) / 2;
  const cy = (wyNorth + wySouth) / 2;
  const aspect = frame.width / frame.height;
  if (width / height > aspect) height = width / aspect;
  else width = height * aspect;
  const world: WorldBox = [cx - width / 2, cy - height / 2, cx + width / 2, cy + height / 2];
  const scale = frame.width / width;
  const [west, north] = mercatorWorldToLngLat([world[0], world[1]]);
  const [east, south] = mercatorWorldToLngLat([world[2], world[3]]);
  const centerLatitude = mercatorWorldToLngLat([cx, cy])[1];
  const projectWorld = (wx: number, wy: number): [number, number] => [
    frame.x + (wx - world[0]) * scale,
    frame.y + (wy - world[1]) * scale,
  ];
  return {
    frame,
    world,
    bbox: [west, south, east, north],
    metersPerUnit: metersPerWorldUnit(centerLatitude) / scale,
    centerLatitude,
    projectWorld,
    project: (point) => {
      const [wx, wy] = mercatorWorld(point);
      return projectWorld(wx, wy);
    },
  };
}
