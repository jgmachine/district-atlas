import { GPUInitializationError, Map as MapLibreMap, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAtlas } from '@/app/store';
import { useSiteLogos } from '@/features/sites/logos';
import { getTheme } from '@/features/themes/themes';
import type { ThemeId } from '@/features/themes/types';
import {
  basemapBbox,
  boundary,
  districtSitesBbox,
  enrollmentBySite,
  getSite,
  mappedSites,
  resolveBaseSite,
} from '@/integrations/publicData';
import { isMapped } from '@/domain/site';
import { expandBbox, type Bbox } from '@/lib/geo';
import { sunPosition } from '@/lib/sun';
import { loadArchive } from './archives';
import { buildStyle, SITE_LAYER_IDS, type StyleState } from './buildStyle';
import { mapController } from './mapController';
import { installMarkerImages, registerLogoPicture } from './markerImages';
import { metersPerPixel } from './scale';
import { district } from '@/integrations/district';

// MapLibre 6 ships as ES modules; bundlers must tell it where its worker lives.
setWorkerUrl(workerUrl);

type Status =
  { phase: 'loading'; progress: number } | { phase: 'ready' } | { phase: 'error'; message: string };

type Props = {
  selectedSiteId: string | null;
  onSelect?: (siteId: string | null) => void;
  /** False for Display Mode: no panning, zooming or clicking. */
  interactive?: boolean;
  /** Marker and label multiplier. */
  scale?: number;
  initialView?: 'sites' | 'district';
  /** Overrides the saved theme (Display Mode can be pinned to a theme by its link). */
  themeId?: ThemeId;
  /** Overrides the 3D toggle (Display Mode sets it from its link). */
  view3d?: boolean;
  /** Space to keep clear around the initial view, in pixels. */
  initialPadding?: number;
  children?: ReactNode;
};

const toBounds = (bbox: Bbox): [[number, number], [number, number]] => [
  [bbox[0], bbox[1]],
  [bbox[2], bbox[3]],
];

export function MapCanvas({
  selectedSiteId,
  onSelect,
  interactive = true,
  scale = 1,
  initialView = 'sites',
  initialPadding = 64,
  themeId: themeOverride,
  view3d: view3dOverride,
  children,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const onSelectRef = useRef(onSelect);
  const [status, setStatus] = useState<Status>({ phase: 'loading', progress: 0 });
  const [terrainReady, setTerrainReady] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const savedThemeId = useAtlas((s) => s.themeId);
  const themeId = themeOverride ?? savedThemeId;
  const layers = useAtlas((s) => s.layers);
  const savedView3d = useAtlas((s) => s.view3d);
  const view3d = view3dOverride ?? savedView3d;
  const categories = useAtlas((s) => s.categories);
  // Zoom rounded to half levels: enough to resize the 3D columns without restyling every frame.
  const [zoomBucket, setZoomBucket] = useState<number | null>(null);
  const columnScale =
    view3d && zoomBucket !== null
      ? metersPerPixel((districtSitesBbox[1] + districtSitesBbox[3]) / 2, zoomBucket)
      : undefined;

  // Distance view (Explore only): rings around the base and a line that travels to the selection.
  const rangeView = useAtlas((s) => s.rangeView) && interactive;
  const baseSiteId = useAtlas((s) => s.baseSiteId);
  const base = rangeView ? resolveBaseSite(baseSiteId) : null;
  const selectedSite = getSite(selectedSiteId);
  const target =
    base && selectedSite && isMapped(selectedSite) && selectedSite.id !== base.id
      ? selectedSite
      : null;
  const travelKey = base && target ? `${base.id}>${target.id}` : '';
  const [travel, setTravel] = useState({ key: '', progress: 1 });
  const travelProgress = travel.key === travelKey ? travel.progress : 0;

  const logos = useSiteLogos();
  const [logoSiteIds, setLogoSiteIds] = useState<string[]>([]);

  // The 3D view is lit from the sun's real position, refreshed every few minutes.
  const [clock, setClock] = useState(() => Date.now());
  useEffect(() => {
    if (!view3d) return;
    const timer = window.setInterval(() => setClock(Date.now()), 5 * 60_000);
    return () => window.clearInterval(timer);
  }, [view3d]);
  const sun = useMemo(
    () =>
      view3d
        ? sunPosition(
            new Date(clock),
            (districtSitesBbox[1] + districtSitesBbox[3]) / 2,
            (districtSitesBbox[0] + districtSitesBbox[2]) / 2,
          )
        : null,
    [view3d, clock],
  );

  const styleState: StyleState = {
    theme: getTheme(themeId),
    layers,
    visibleCategories: categories,
    selectedSiteId,
    sites: mappedSites,
    boundary,
    terrainReady,
    scale,
    keepAllLabels: !interactive,
    view3d,
    enrollmentBySite,
    metersPerPixel: columnScale,
    sun,
    reach: base ? { base, target, progress: travelProgress } : null,
    logoSiteIds,
  };
  const styleStateRef = useRef(styleState);

  useEffect(() => {
    onSelectRef.current = onSelect;
    styleStateRef.current = styleState;
  });

  // Create the map once the basemap archive is in memory.
  useEffect(() => {
    let cancelled = false;
    let instance: MapLibreMap | undefined;
    const container = containerRef.current;
    if (!container) return;

    loadArchive('basemap', (progress) => !cancelled && setStatus({ phase: 'loading', progress }))
      .then(() => {
        if (cancelled) return;
        try {
          instance = new MapLibreMap({
            container,
            style: buildStyle(styleStateRef.current),
            bounds: toBounds(
              initialView === 'district' ? boundary.bbox : expandBbox(districtSitesBbox, 0.04),
            ),
            fitBoundsOptions: { padding: initialPadding },
            maxBounds: toBounds(basemapBbox),
            maxZoom: 17.5,
            maxPitch: 75,
            attributionControl: false,
            interactive,
            fadeDuration: 120,
          });
        } catch (error) {
          setStatus({
            phase: 'error',
            message:
              error instanceof GPUInitializationError
                ? 'This browser cannot draw the map because WebGL 2 is unavailable. Try a current version of Chrome, Edge, Firefox or Safari.'
                : `The map could not start. ${error instanceof Error ? error.message : ''}`,
          });
          return;
        }
        const map = instance;
        mapRef.current = map;
        // Development and test aid only; stripped from production builds.
        if (import.meta.env.DEV)
          (window as unknown as { __atlasMap?: MapLibreMap }).__atlasMap = map;
        installMarkerImages(map);
        mapController.attach(map);
        const noteZoom = () => setZoomBucket(Math.round(map.getZoom() * 2) / 2);
        map.on('zoom', noteZoom);
        noteZoom();
        map.once('load', () => !cancelled && setStatus({ phase: 'ready' }));
        map.on('idle', () => container.setAttribute('data-map-idle', 'true'));
        map.on('movestart', () => container.setAttribute('data-map-idle', 'false'));
        map.on('error', (event) => console.error('Map error:', event.error?.message ?? event));

        if (!interactive) return;
        const hitLayers = () => SITE_LAYER_IDS.filter((id) => map.getLayer(id));
        const siteAt = (point: { x: number; y: number }): string | null => {
          const reach = 7;
          const hits = map.queryRenderedFeatures(
            [
              [point.x - reach, point.y - reach],
              [point.x + reach, point.y + reach],
            ],
            { layers: hitLayers() },
          );
          const id = hits[0]?.properties?.id;
          return typeof id === 'string' ? id : null;
        };
        let hovered: string | null = null;
        const setHover = (id: string | null) => {
          if (id === hovered) return;
          if (hovered) map.setFeatureState({ source: 'sites', id: hovered }, { hover: false });
          hovered = id;
          if (id) map.setFeatureState({ source: 'sites', id }, { hover: true });
          map.getCanvas().style.cursor = id ? 'pointer' : '';
        };
        map.on('mousemove', (event) => setHover(siteAt(event.point)));
        map.on('mouseout', () => setHover(null));
        map.on('click', (event) => onSelectRef.current?.(siteAt(event.point)));
      })
      .catch((error: unknown) => {
        if (!cancelled)
          setStatus({
            phase: 'error',
            message: `The basemap could not be loaded. ${error instanceof Error ? error.message : ''}`,
          });
      });

    return () => {
      cancelled = true;
      if (instance) {
        mapController.detach(instance);
        instance.remove();
      }
      mapRef.current = null;
    };
    // The map is created once per mount; later changes flow through setStyle below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // Terrain is optional and several MB: fetch it only when the layer is switched on.
  useEffect(() => {
    if (!(layers.terrain || layers.elevation || view3d) || terrainReady) return;
    let cancelled = false;
    loadArchive('terrain')
      .then(() => !cancelled && setTerrainReady(true))
      .catch((error: unknown) => console.error('Terrain shading is unavailable:', error));
    return () => {
      cancelled = true;
    };
  }, [layers.terrain, layers.elevation, view3d, terrainReady]);

  // Style = f(state). MapLibre diffs the new style against the current one.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || status.phase !== 'ready') return;
    map.setStyle(buildStyle(styleStateRef.current), { diff: true });
  }, [
    themeId,
    layers,
    categories,
    selectedSiteId,
    terrainReady,
    scale,
    view3d,
    columnScale,
    base,
    target,
    travelProgress,
    logoSiteIds,
    sun,
    status.phase,
  ]);

  // Send the line out from the base whenever the pair of sites changes.
  useEffect(() => {
    if (!travelKey) return;
    const instant = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const started = performance.now();
    let frame = requestAnimationFrame(function step(now: number) {
      const t = instant ? 1 : Math.min(1, (now - started) / 1000);
      setTravel({ key: travelKey, progress: 1 - (1 - t) ** 3 });
      if (t < 1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [travelKey]);

  // Logos the district has supplied: load each picture, then let the style place it.
  useEffect(() => {
    if (status.phase !== 'ready' || logos.size === 0) return;
    let cancelled = false;
    const loaded: string[] = [];
    let waiting = logos.size;
    const settle = () => {
      waiting -= 1;
      if (waiting === 0 && !cancelled) setLogoSiteIds(loaded.sort());
    };
    for (const [siteId, logo] of logos) {
      const picture = new Image();
      picture.onload = () => {
        registerLogoPicture(siteId, picture);
        loaded.push(siteId);
        settle();
      };
      picture.onerror = settle;
      picture.src = logo.emblem;
    }
    return () => {
      cancelled = true;
    };
  }, [logos, status.phase]);

  // Tilt the camera when the 3D view is switched on or off.
  useEffect(() => {
    if (status.phase === 'ready') mapController.setTilted(view3d);
  }, [view3d, status.phase]);

  // Bring a newly selected site into the unobstructed part of the view.
  useEffect(() => {
    const map = mapRef.current;
    const site = getSite(selectedSiteId);
    if (!map || status.phase !== 'ready' || !site || !isMapped(site) || !interactive) return;
    const point = map.project([site.location.longitude, site.location.latitude]);
    const { clientWidth: width, clientHeight: height } = map.getContainer();
    const pad = map.getPadding();
    const margin = 48;
    const inView =
      point.x > (pad.left ?? 0) + margin &&
      point.x < width - (pad.right ?? 0) - margin &&
      point.y > (pad.top ?? 0) + margin &&
      point.y < height - (pad.bottom ?? 0) - margin;
    if (!inView || map.getZoom() < 12) mapController.focusSite(site);
  }, [selectedSiteId, status.phase, interactive]);

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-[var(--da-map-land)]"
      data-map-status={status.phase}
      data-view3d={view3d}
      data-range-view={rangeView}
      data-visible-sites={mappedSites.filter((site) => categories[site.category]).length}
    >
      {/* MapLibre sets position: relative on its container, so size it explicitly. */}
      <div
        ref={containerRef}
        className="h-full w-full"
        aria-label={`Map of ${district.name} sites`}
      />
      <div className="map-screen-effect" aria-hidden="true" />
      {status.phase === 'ready' && children}
      {status.phase === 'loading' && (
        <div className="absolute inset-0 grid place-items-center" role="status" aria-live="polite">
          <div className="w-56">
            <p className="font-cond text-ink-muted mb-2 text-sm">Loading the basemap</p>
            <div className="bg-line h-px w-full">
              <div
                className="bg-accent h-px transition-[width] duration-150"
                style={{ width: `${Math.round(status.progress * 100)}%` }}
              />
            </div>
          </div>
        </div>
      )}
      {status.phase === 'error' && (
        <div className="absolute inset-0 grid place-items-center p-6" role="alert">
          <div className="max-w-sm">
            <p className="font-cond text-lg font-medium">The map is not available</p>
            <p className="text-ink-muted mt-1 text-sm">{status.message}</p>
            <p className="text-ink-muted mt-1 text-sm">
              The site directory still works without it.
            </p>
            <button
              type="button"
              className="border-line-strong hover:border-accent mt-4 rounded-xs border px-3 py-1.5 text-sm"
              onClick={() => {
                setStatus({ phase: 'loading', progress: 0 });
                setAttempt((n) => n + 1);
              }}
            >
              Try again
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
