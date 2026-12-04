/**
 * Imperative handle on the live map for controls that sit outside MapCanvas
 * (zoom buttons, the site directory, the title block). Keeps MapLibre calls in
 * one place so the rest of the UI never touches the map instance directly.
 */
import type { Map as MapLibreMap } from 'maplibre-gl';
import type { MappedSite } from '@/domain/site';
import { haversineMeters, type Bbox, type LngLat } from '@/lib/geo';

type Listener = () => void;

let map: MapLibreMap | null = null;
export type ViewPadding = { top: number; right: number; bottom: number; left: number };
let padding: ViewPadding = { top: 0, right: 0, bottom: 0, left: 0 };
let tilted = false;
export const TILT_PITCH = 58;
export const TILT_BEARING = -22;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((listener) => listener());

const reducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const duration = (ms: number) => (reducedMotion() ? 0 : ms);

export const mapController = {
  attach(instance: MapLibreMap): void {
    map = instance;
    instance.on('move', notify);
    instance.on('resize', notify);
    notify();
  },
  detach(instance: MapLibreMap): void {
    if (map !== instance) return;
    map = null;
    notify();
  },
  get map(): MapLibreMap | null {
    return map;
  },
  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
  /** Screen space covered by panels, so "fit" and "focus" keep content in the visible part. */
  setPadding(next: ViewPadding): void {
    padding = next;
  },
  /** Tilts into, or back out of, the 3D view. */
  setTilted(on: boolean, animate = true): void {
    tilted = on;
    map?.easeTo({
      pitch: on ? TILT_PITCH : 0,
      bearing: on ? TILT_BEARING : 0,
      duration: animate ? duration(900) : 0,
    });
  },
  /** Screen position of a map coordinate, in CSS pixels from the map's top-left corner. */
  project(point: LngLat): [number, number] | null {
    if (!map) return null;
    const { x, y } = map.project(point);
    return [x, y];
  },
  /**
   * Like `project`, but null unless the point is really in view. In a tilted view a place
   * behind the camera or beyond the horizon still projects to some pixel, and an overlay
   * drawn there would sit on the wrong spot. The test: the ground under that pixel must be
   * the place asked for.
   */
  visiblePosition(point: LngLat): [number, number] | null {
    if (!map) return null;
    const { x, y } = map.project(point);
    const container = map.getContainer();
    if (x < 0 || y < 0 || x > container.clientWidth || y > container.clientHeight) return null;
    const ground = map.unproject([x, y]);
    return haversineMeters(point, [ground.lng, ground.lat]) < 150 ? [x, y] : null;
  },
  /**
   * A copy of the map as it is drawn right now. The copy is taken inside a render
   * callback, which is the only moment a WebGL canvas can be read without keeping
   * its drawing buffer around all the time.
   */
  capture(): Promise<{ canvas: HTMLCanvasElement; cssWidth: number } | null> {
    return new Promise((resolve) => {
      const instance = map;
      if (!instance) return resolve(null);
      instance.once('render', () => {
        const source = instance.getCanvas();
        const copy = document.createElement('canvas');
        copy.width = source.width;
        copy.height = source.height;
        const ctx = copy.getContext('2d');
        if (!ctx) return resolve(null);
        ctx.drawImage(source, 0, 0);
        resolve({ canvas: copy, cssWidth: instance.getContainer().clientWidth });
      });
      instance.triggerRepaint();
    });
  },
  /** Camera flight for the Display Mode tour. Jumps instead when motion should be reduced. */
  flyTo(
    camera: { center: LngLat; zoom: number; pitch: number; bearing: number },
    ms: number,
  ): void {
    if (!map) return;
    if (reducedMotion() || ms <= 0) map.jumpTo(camera);
    else map.flyTo({ ...camera, duration: ms, curve: 1.25 });
  },
  /** Flies to a framing of `bbox` at the given tilt and heading. */
  flyToBbox(bbox: Bbox, view: { pitch: number; bearing: number }, ms: number): void {
    if (!map) return;
    const camera = map.cameraForBounds(
      [
        [bbox[0], bbox[1]],
        [bbox[2], bbox[3]],
      ],
      { padding: 72, bearing: view.bearing },
    );
    if (!camera?.center || camera.zoom === undefined) return;
    const center = Array.isArray(camera.center)
      ? (camera.center as LngLat)
      : ([
          (camera.center as { lng: number }).lng,
          (camera.center as { lat: number }).lat,
        ] as LngLat);
    this.flyTo({ center, zoom: camera.zoom, ...view }, ms);
  },
  /** A slow turn around the current centre. Skipped when motion should be reduced. */
  drift(degrees: number, ms: number): void {
    if (!map || reducedMotion()) return;
    map.easeTo({ bearing: map.getBearing() + degrees, duration: ms, easing: (t) => t });
  },
  zoomBy(delta: number): void {
    map?.easeTo({ zoom: map.getZoom() + delta, duration: duration(220) });
  },
  resetNorth(): void {
    map?.easeTo({ bearing: 0, pitch: tilted ? TILT_PITCH : 0, duration: duration(350) });
  },
  fitBbox(bbox: Bbox, options: { animate?: boolean; maxZoom?: number; extra?: number } = {}): void {
    if (!map) return;
    const extra = options.extra ?? 56;
    map.fitBounds(
      [
        [bbox[0], bbox[1]],
        [bbox[2], bbox[3]],
      ],
      {
        padding: {
          top: padding.top + extra,
          right: padding.right + extra,
          bottom: padding.bottom + extra,
          left: padding.left + extra,
        },
        maxZoom: options.maxZoom ?? 15,
        bearing: tilted ? map.getBearing() : 0,
        pitch: tilted ? TILT_PITCH : 0,
        duration: options.animate === false ? 0 : duration(700),
      },
    );
  },
  focusSite(site: MappedSite): void {
    if (!map) return;
    const target: [number, number] = [site.location.longitude, site.location.latitude];
    const zoom = Math.max(map.getZoom(), 14.2);
    map.easeTo({ center: target, zoom, padding, duration: duration(650) });
  },
};
