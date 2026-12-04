import { useEffect, useState } from 'react';
import { useAtlas } from '@/app/store';
import { Icon, type IconName } from '@/components/Icon';
import {
  ATTRIBUTION,
  boundary,
  districtSitesBbox,
  getSite,
  mappedSites,
  resolveBaseSite,
} from '@/integrations/publicData';
import { isMapped } from '@/domain/site';
import {
  expandBbox,
  METERS_PER_MILE,
  formatDegMin,
  formatLatLng,
  formatMiles,
  haversineMeters,
  mercatorWorld,
} from '@/lib/geo';
import { getTheme } from '@/features/themes/themes';
import { compassWord, sunPosition } from '@/lib/sun';
import { mapController } from './mapController';
import { imperialScaleBar, metersPerPixel } from './scale';
import { saveSnapshot } from './snapshot';
import { useMapView, type MapView } from './useMapView';

function ControlButton({
  icon,
  label,
  onClick,
  rotate,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  rotate?: number;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className="text-ink-muted hover:text-ink hover:bg-raised grid h-9 w-9 place-items-center transition-colors"
    >
      <Icon name={icon} style={rotate ? { transform: `rotate(${rotate}deg)` } : undefined} />
    </button>
  );
}

/** Zoom, framing and orientation. Sits bottom-right, clear of the site panel. */
export function MapControls({
  rightInset = 0,
  top = false,
}: {
  /** Width of a panel on the right that the controls should stay clear of. */
  rightInset?: number;
  /** Narrow screens: sit top-right, above the bottom sheet. */
  top?: boolean;
}) {
  const view = useMapView();
  const rotated = view !== null && Math.abs(view.bearing) > 0.5;
  const view3d = useAtlas((s) => s.view3d);
  const toggle3d = useAtlas((s) => s.toggle3d);
  const rangeView = useAtlas((s) => s.rangeView);
  const toggleRange = useAtlas((s) => s.toggleRange);
  const themeId = useAtlas((s) => s.themeId);
  // Shown for a few seconds when a picture could not be saved.
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 8000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  return (
    <div
      className={`absolute flex flex-col gap-2 ${top ? 'top-3' : 'bottom-10'}`}
      style={{ right: 12 + rightInset }}
    >
      {notice && (
        <p
          role="alert"
          className={`bg-surface border-line-strong text-warn absolute right-full mr-2 w-60 rounded-sm border px-3 py-2 text-[12.5px] ${top ? 'top-0' : 'bottom-0'}`}
        >
          {notice}
        </p>
      )}
      <div className="bg-surface/95 border-line divide-line flex flex-col divide-y rounded-sm border">
        <button
          type="button"
          aria-pressed={view3d}
          title={
            view3d
              ? 'Back to the flat map'
              : 'Tilt into 3D: buildings, terrain and enrollment columns'
          }
          onClick={toggle3d}
          className={`font-cond grid h-9 w-9 place-items-center text-[13px] font-semibold transition-colors ${view3d ? 'bg-accent text-on-accent' : 'text-ink-muted hover:text-ink hover:bg-raised'}`}
        >
          3D
        </button>
        <button
          type="button"
          aria-pressed={rangeView}
          aria-label="Distances from a base site"
          title={
            rangeView
              ? 'Hide the distance rings'
              : 'Distances: mile rings around a base site and a line to the site you pick'
          }
          onClick={toggleRange}
          className={`grid h-9 w-9 place-items-center transition-colors ${rangeView ? 'bg-accent text-on-accent' : 'text-ink-muted hover:text-ink hover:bg-raised'}`}
        >
          <Icon name="range" />
        </button>
        <ControlButton
          icon="sites"
          label="Show all district sites"
          onClick={() => mapController.fitBbox(expandBbox(districtSitesBbox, 0.04))}
        />
        <ControlButton
          icon="district"
          label="Show the whole district"
          onClick={() => mapController.fitBbox(boundary.bbox, { extra: 24 })}
        />
      </div>
      <div className="bg-surface/95 border-line divide-line flex flex-col divide-y rounded-sm border">
        <ControlButton icon="plus" label="Zoom in" onClick={() => mapController.zoomBy(1)} />
        <ControlButton icon="minus" label="Zoom out" onClick={() => mapController.zoomBy(-1)} />
        <ControlButton
          icon="camera"
          label="Save a picture of this view"
          onClick={() => void saveSnapshot(getTheme(themeId)).then(setNotice)}
        />
        {rotated && (
          <ControlButton
            icon="north"
            label="Reset north up"
            onClick={() => mapController.resetNorth()}
            rotate={-(view?.bearing ?? 0)}
          />
        )}
      </div>
    </div>
  );
}

/**
 * A slow sweep around the base site in the distance view, like a radar screen.
 * Decoration only: it carries no data, and it is left out when motion is reduced.
 */
export function RangeSweep() {
  const view = useMapView();
  const rangeView = useAtlas((s) => s.rangeView);
  const base = resolveBaseSite(useAtlas((s) => s.baseSiteId));
  if (!rangeView || !base || !view || view.pitch > 1) return null;
  const point = mapController.project([base.location.longitude, base.location.latitude]);
  if (!point) return null;
  const radius = (5 * METERS_PER_MILE) / metersPerPixel(base.location.latitude, view.zoom);
  return (
    <div
      aria-hidden="true"
      className="range-sweep"
      style={{
        left: point[0] - radius,
        top: point[1] - radius,
        width: radius * 2,
        height: radius * 2,
      }}
    />
  );
}

/**
 * Rings that spread from the selected site, so it is easy to find after the map moves.
 * Decoration only, and left out when motion is reduced.
 */
export function SelectionPulse({ siteId }: { siteId: string | null }) {
  const view = useMapView();
  const site = getSite(siteId);
  if (!view || !site || !isMapped(site)) return null;
  const point = mapController.visiblePosition([site.location.longitude, site.location.latitude]);
  if (!point) return null;
  return (
    <div aria-hidden="true" className="site-pulse" style={{ left: point[0], top: point[1] }} />
  );
}

const baseChoices = mappedSites
  .filter((site) => site.operator === 'district')
  .sort((a, b) => a.name.localeCompare(b.name));

/**
 * Distance view: pick the site to measure from. Distances are straight lines between
 * map positions, not driving routes, and the panel says so.
 */
export function RangePanel({ selectedSiteId }: { selectedSiteId: string | null }) {
  const rangeView = useAtlas((s) => s.rangeView);
  const baseSiteId = useAtlas((s) => s.baseSiteId);
  const setBaseSite = useAtlas((s) => s.setBaseSite);
  if (!rangeView) return null;
  const base = resolveBaseSite(baseSiteId);
  if (!base) return null;
  const selected = getSite(selectedSiteId);
  const target = selected && isMapped(selected) && selected.id !== base.id ? selected : null;
  return (
    <section
      aria-label="Distances"
      className="bg-surface/95 border-line absolute top-3 left-3 w-[min(17rem,calc(100%-4.5rem))] rounded-sm border px-3 py-2.5"
    >
      <label className="text-ink-muted block text-[12px]" htmlFor="range-base">
        Distances from
      </label>
      <select
        id="range-base"
        value={base.id}
        onChange={(event) => setBaseSite(event.target.value)}
        className="bg-raised border-line-strong text-ink mt-1 w-full rounded-xs border px-2 py-1.5 text-[13px]"
      >
        {baseChoices.map((site) => (
          <option key={site.id} value={site.id}>
            {site.name}
          </option>
        ))}
      </select>
      <p className="mt-2 text-[13px]" aria-live="polite">
        {target ? (
          <>
            <span className="figures text-accent text-[17px]">
              {formatMiles(
                haversineMeters(
                  [base.location.longitude, base.location.latitude],
                  [target.location.longitude, target.location.latitude],
                ),
              )}
            </span>{' '}
            to {target.shortName}
          </>
        ) : (
          <span className="text-ink-muted">Pick a site to measure to it.</span>
        )}
      </p>
      <p className="text-ink-faint mt-1 text-[11.5px] leading-snug">
        Straight-line distance between map positions, not a driving route. Rings are one mile apart.
      </p>
    </section>
  );
}

// Whole minutes only: the labels are written to the minute, so finer ticks would repeat a label.
const TICK_INTERVALS_ARCMIN = [60, 30, 20, 10, 5, 2, 1];

function tickInterval(spanDegrees: number, lengthPx: number): number {
  const degreesPerPx = spanDegrees / lengthPx;
  const wanted = degreesPerPx * 120 * 60; // arc-minutes covered by ~120 px
  return (TICK_INTERVALS_ARCMIN.filter((interval) => interval >= wanted).at(-1) ?? 60) / 60;
}

/**
 * Coordinate ticks along the top and left edges, like the neatline of a printed
 * sheet. Hidden while the map is rotated, when the edges no longer follow meridians.
 */
export function Graticule() {
  const view = useMapView();
  const rangeView = useAtlas((s) => s.rangeView);
  if (rangeView) return null;
  if (!view || Math.abs(view.bearing) > 0.5 || view.pitch > 1 || view.width < 640) return null;
  const [west, south, east, north] = view.bounds;
  const lngStep = tickInterval(east - west, view.width);
  const latStep = tickInterval(north - south, view.height);
  const yNorth = mercatorWorld([0, north])[1];
  const ySouth = mercatorWorld([0, south])[1];

  const lngTicks: { x: number; label: string }[] = [];
  for (let lng = Math.ceil(west / lngStep) * lngStep; lng < east; lng += lngStep) {
    const x = ((lng - west) / (east - west)) * view.width;
    if (x > 70 && x < view.width - 70) lngTicks.push({ x, label: formatDegMin(lng, 'lng') });
  }
  const latTicks: { y: number; label: string }[] = [];
  for (let lat = Math.ceil(south / latStep) * latStep; lat < north; lat += latStep) {
    const y = ((mercatorWorld([0, lat])[1] - yNorth) / (ySouth - yNorth)) * view.height;
    if (y > 44 && y < view.height - 70) latTicks.push({ y, label: formatDegMin(lat, 'lat') });
  }

  return (
    <div
      className="figures text-ink-faint pointer-events-none absolute inset-0 text-[10px]"
      aria-hidden="true"
    >
      {lngTicks.map((tick) => (
        <div
          key={tick.label}
          className="absolute top-0 flex flex-col items-center"
          style={{ left: tick.x, transform: 'translateX(-50%)' }}
        >
          <span className="bg-ink-faint h-2 w-px" />
          <span className="mt-0.5 [text-shadow:0_0_3px_var(--da-map-land),0_0_3px_var(--da-map-land)]">
            {tick.label}
          </span>
        </div>
      ))}
      {latTicks.map((tick) => (
        <div
          key={tick.label}
          className="absolute left-0 flex items-center"
          style={{ top: tick.y, transform: 'translateY(-50%)' }}
        >
          <span className="bg-ink-faint h-px w-2" />
          <span className="ml-1 [text-shadow:0_0_3px_var(--da-map-land),0_0_3px_var(--da-map-land)]">
            {tick.label}
          </span>
        </div>
      ))}
    </div>
  );
}

function ScaleBar({ view }: { view: MapView }) {
  const bar = imperialScaleBar(metersPerPixel(view.center[1], view.zoom), 110);
  return (
    <div
      className="flex items-center gap-2 whitespace-nowrap"
      title="Map scale at the centre of the view"
    >
      <span
        className="border-ink-muted block h-1.5 border-x border-b"
        style={{ width: bar.pixels }}
      />
      <span>{bar.label}</span>
    </div>
  );
}

/** One quiet line under the map: scale, centre coordinate, and the required attribution. */
export function StatusStrip({ onAbout }: { onAbout?: () => void }) {
  const view = useMapView();
  const view3d = useAtlas((s) => s.view3d);
  const terrainOn = useAtlas((s) => s.layers.terrain);
  const elevationOn = useAtlas((s) => s.layers.elevation);
  const terrain = terrainOn || elevationOn || view3d;
  const enrollmentOn = useAtlas((s) => s.layers.enrollment);
  const sun = view3d && view ? sunPosition(new Date(), view.center[1], view.center[0]) : null;
  return (
    <div className="bg-surface/90 border-line text-ink-muted absolute inset-x-0 bottom-0 flex h-7 items-center gap-4 border-t px-3 text-[11px]">
      {view && (
        <>
          <span className="figures">
            <ScaleBar view={view} />
          </span>
          <span className="figures hidden whitespace-nowrap md:inline">
            {formatLatLng(view.center[1], view.center[0], 4)}
          </span>
          {view3d && (
            <span className="hidden whitespace-nowrap xl:inline">
              Column height shows enrollment
            </span>
          )}
          {sun && (
            <span className="hidden whitespace-nowrap 2xl:inline">
              {sun.altitude > 2
                ? `Lit from the sun's position now, ${compassWord(sun.azimuth)}`
                : 'The sun is down: night lighting'}
            </span>
          )}
          {enrollmentOn && !view3d && (
            <span className="hidden whitespace-nowrap xl:inline">Circle area shows enrollment</span>
          )}
          <span className="figures hidden whitespace-nowrap lg:inline">
            z {view.zoom.toFixed(1)}
          </span>
        </>
      )}
      <span className="ml-auto min-w-0 truncate">
        Map data{' '}
        <a
          className="hover:text-ink underline decoration-dotted underline-offset-2"
          href="https://www.openstreetmap.org/copyright"
          target="_blank"
          rel="noreferrer"
        >
          {ATTRIBUTION.basemap}
        </a>
        <span className="hidden sm:inline">
          , tiles by{' '}
          <a
            className="hover:text-ink underline decoration-dotted underline-offset-2"
            href="https://protomaps.com"
            target="_blank"
            rel="noreferrer"
          >
            {ATTRIBUTION.tiles}
          </a>
          . Schools and boundary: {ATTRIBUTION.district}.
          {terrain && (
            <>
              {' '}
              Terrain{' '}
              <a
                className="hover:text-ink underline decoration-dotted underline-offset-2"
                href="https://mapterhorn.com/attribution"
                target="_blank"
                rel="noreferrer"
              >
                © Mapterhorn
              </a>
              .
            </>
          )}
        </span>
        {onAbout && (
          <button
            type="button"
            className="hover:text-ink ml-2 underline decoration-dotted underline-offset-2"
            onClick={onAbout}
          >
            About the data
          </button>
        )}
      </span>
    </div>
  );
}
