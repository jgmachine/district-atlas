/**
 * The Display Mode tour: the camera flies from site to site, pauses over each one while
 * turning slowly, and comes back to the whole district between laps. Everything it shows
 * is the same public site data as the rest of the app.
 */
import { useEffect } from 'react';
import { CategoryMark } from '@/components/CategoryMark';
import { CATEGORY_DEFINITIONS } from '@/domain/categories';
import type { MappedSite } from '@/domain/site';
import { mapController } from '@/features/map/mapController';
import { programsAt } from '@/integrations/publicData';
import { haversineMeters, type Bbox, type LngLat } from '@/lib/geo';

const FLY_MS = 5200;
const DWELL_MS = 8200;
const OVERVIEW_MS = 11000;

const lngLatOf = (site: MappedSite): LngLat => [site.location.longitude, site.location.latitude];

/**
 * Orders sites so that each stop is the nearest one not yet visited, starting from
 * `startId` when it is among them. Keeps the flight from zigzagging across town.
 */
export function tourOrder(sites: MappedSite[], startId?: string): MappedSite[] {
  const remaining = [...sites].sort((a, b) => a.id.localeCompare(b.id));
  const startIndex = Math.max(
    0,
    remaining.findIndex((site) => site.id === startId),
  );
  const ordered: MappedSite[] = [];
  let current = remaining.splice(startIndex, 1)[0];
  while (current) {
    ordered.push(current);
    const from = lngLatOf(current);
    let nearest = -1;
    let nearestDistance = Infinity;
    remaining.forEach((site, index) => {
      const distance = haversineMeters(from, lngLatOf(site));
      if (distance < nearestDistance) {
        nearest = index;
        nearestDistance = distance;
      }
    });
    current = nearest >= 0 ? remaining.splice(nearest, 1)[0] : undefined;
  }
  return ordered;
}

/** Compass bearing from one point to another, in degrees clockwise from north. */
export function bearingBetween(from: LngLat, to: LngLat): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLng = toRad(to[0] - from[0]);
  const y = Math.sin(dLng) * Math.cos(toRad(to[1]));
  const x =
    Math.cos(toRad(from[1])) * Math.sin(toRad(to[1])) -
    Math.sin(toRad(from[1])) * Math.cos(toRad(to[1])) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Drives the camera. Step 0 is the overview; steps 1..n are the sites in order.
 * Rendered inside MapCanvas, so it only exists once the map is ready.
 */
export function TourDirector({
  sites,
  overview,
  step,
  onAdvance,
  onArrive,
}: {
  sites: MappedSite[];
  overview: Bbox;
  step: number;
  onAdvance: (next: number) => void;
  /** Called with the step once the camera has reached that step's site. */
  onArrive: (step: number) => void;
}) {
  useEffect(() => {
    const timers: number[] = [];
    const later = (run: () => void, ms: number) => timers.push(window.setTimeout(run, ms));
    const site = step > 0 ? sites[step - 1] : undefined;
    if (!site) {
      // Runs after MapCanvas has applied its own tilt, so this flight is the one that plays.
      later(() => mapController.flyToBbox(overview, { pitch: 48, bearing: -18 }, 4200), 0);
      later(() => mapController.drift(26, OVERVIEW_MS - 4200), 4300);
      later(() => onAdvance(sites.length > 0 ? 1 : 0), OVERVIEW_MS);
    } else {
      const previous = step > 1 ? sites[step - 2] : undefined;
      const heading = previous ? bearingBetween(lngLatOf(previous), lngLatOf(site)) : -30;
      later(
        () =>
          mapController.flyTo(
            { center: lngLatOf(site), zoom: 15.6, pitch: 62, bearing: heading },
            FLY_MS,
          ),
        0,
      );
      later(() => onArrive(step), FLY_MS);
      later(() => mapController.drift(42, DWELL_MS), FLY_MS + 80);
      later(() => onAdvance(step >= sites.length ? 0 : step + 1), FLY_MS + DWELL_MS);
    }
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [step, sites, overview, onAdvance, onArrive]);
  return null;
}

/** The card shown while the camera is over a site. */
export function TourCaption({
  site,
  position,
  total,
  logo,
}: {
  site: MappedSite;
  position: number;
  total: number;
  logo?: string;
}) {
  const located = programsAt(site);
  const primary = located[0];
  const students = located.reduce((sum, program) => sum + (program.enrollment?.count ?? 0), 0);
  const schoolYear = located.find((program) => program.enrollment)?.enrollment?.schoolYear;
  const others = located.slice(1).map((program) => program.shortName);
  return (
    <section
      aria-label={`Tour stop: ${site.name}`}
      className="tour-caption bg-surface/92 border-line-strong absolute bottom-[3.2vh] left-[2.6vw] max-w-[min(46rem,70vw)] rounded-sm border px-[1.5vw] py-[1.6vh]"
    >
      <div className="flex items-center gap-[1.1vw]">
        {logo && (
          <img
            src={logo}
            alt=""
            className="h-[clamp(48px,5.4vw,104px)] w-[clamp(48px,5.4vw,104px)] flex-none rounded-sm bg-white object-contain p-[0.4vw]"
          />
        )}
        <div className="min-w-0">
          <p className="text-ink-muted flex items-center gap-[0.6vw] text-[clamp(12px,1vw,19px)]">
            <CategoryMark category={site.category} size={12} />
            {CATEGORY_DEFINITIONS[site.category].singular}
          </p>
          <h2 className="font-cond mt-[0.3vh] text-[clamp(24px,2.7vw,54px)] leading-[1.05] font-semibold">
            {site.name}
          </h2>
        </div>
      </div>
      <p className="text-ink-muted mt-[0.9vh] text-[clamp(13px,1.1vw,21px)]">
        {site.address.street}, {site.address.city}
      </p>
      <dl className="mt-[0.9vh] flex flex-wrap gap-x-[2vw] gap-y-[0.3vh] text-[clamp(13px,1.1vw,21px)]">
        {primary?.grades && located.length === 1 && (
          <div className="flex gap-[0.5vw]">
            <dt className="text-ink-faint">Grades</dt>
            <dd className="figures">{primary.grades}</dd>
          </div>
        )}
        {students > 0 && (
          <div className="flex gap-[0.5vw]">
            <dt className="text-ink-faint">Students</dt>
            <dd>
              <span className="figures">{students.toLocaleString('en-US')}</span>
              {schoolYear && <span className="text-ink-faint"> ({schoolYear}, CDE)</span>}
            </dd>
          </div>
        )}
        {others.length > 0 && (
          <div className="flex gap-[0.5vw]">
            <dt className="text-ink-faint">Also here</dt>
            <dd>{others.join(', ')}</dd>
          </div>
        )}
      </dl>
      <p className="text-ink-faint mt-[1vh] flex justify-between gap-[2vw] text-[clamp(10px,0.75vw,14px)]">
        <span>
          {site.location.precision === 'street' ? 'Map position is a street-level estimate.' : ''}
        </span>
        <span className="figures">
          {position} of {total}
        </span>
      </p>
    </section>
  );
}
