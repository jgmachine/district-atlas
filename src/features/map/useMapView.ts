import { useEffect, useState } from 'react';
import { oncePerFrame } from '@/lib/frame';
import type { Bbox } from '@/lib/geo';
import { mapController } from './mapController';

export type MapView = {
  zoom: number;
  center: [number, number];
  bearing: number;
  pitch: number;
  width: number;
  height: number;
  bounds: Bbox;
};

function read(): MapView | null {
  const map = mapController.map;
  if (!map) return null;
  const bounds = map.getBounds();
  const center = map.getCenter();
  const container = map.getContainer();
  return {
    zoom: map.getZoom(),
    center: [center.lng, center.lat],
    bearing: map.getBearing(),
    pitch: map.getPitch(),
    width: container.clientWidth,
    height: container.clientHeight,
    bounds: [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()],
  };
}

/**
 * Live camera state for overlays (graticule, scale bar, the pulse on the selected site).
 * Updates once per frame for as long as the map is moving.
 */
export function useMapView(): MapView | null {
  const [view, setView] = useState<MapView | null>(read);
  useEffect(() => {
    const throttle = oncePerFrame(() => setView(read()));
    throttle.schedule();
    const unsubscribe = mapController.subscribe(throttle.schedule);
    return () => {
      throttle.cancel();
      unsubscribe();
    };
  }, []);
  return view;
}
