import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAtlas } from '@/app/store';
import { Mark } from '@/app/TopBar';
import { CategoryMark } from '@/components/CategoryMark';
import { Icon } from '@/components/Icon';
import { CATEGORY_DEFINITIONS, SITE_CATEGORIES } from '@/domain/categories';
import { MapCanvas } from '@/features/map/MapCanvas';
import { SelectionPulse } from '@/features/map/MapOverlays';
import { mapController } from '@/features/map/mapController';
import { applyTheme } from '@/features/themes/applyTheme';
import { useSiteLogos } from '@/features/sites/logos';
import { getTheme, THEME_ORDER, THEMES } from '@/features/themes/themes';
import type { ThemeId } from '@/features/themes/types';
import {
  ATTRIBUTION,
  boundary,
  districtSitesBbox,
  manifest,
  mappedSites,
} from '@/integrations/publicData';
import { expandBbox } from '@/lib/geo';
import { formatHash } from '@/lib/router';
import { sunPosition } from '@/lib/sun';
import { TourCaption, TourDirector, tourOrder } from './tour';
import { district } from '@/integrations/district';

/**
 * Display Mode: the district at a glance for a wall-mounted screen. No navigation,
 * no panels, nothing to click. Options come from the link, so a kiosk can be
 * pointed at one URL and left alone:
 *
 *   #/display?view=district&theme=blueprint&clock=off
 *
 * view   sites (default) | district
 * theme  a theme id (defaults to the saved theme), "cycle" to change theme on every lap,
 *        or "auto" for City lights between sunset and sunrise and the saved theme by day
 * clock  on (default) | off
 * 3d     on | off: tilted view with buildings, terrain and enrollment columns
 * tour   on | off: fly from site to site with a caption for each (implies 3d unless 3d=off)
 *
 * Keys: Esc exits, F toggles full screen, T toggles the tour, 3 toggles the 3D view.
 */
const CYCLE_SECONDS = 45;

export default function DisplayMode({ params }: { params: URLSearchParams }) {
  const savedTheme = useAtlas((s) => s.themeId);
  const categories = useAtlas((s) => s.categories);
  const requested = params.get('theme');
  const cycle = requested === 'cycle';
  const [laps, setLaps] = useState(0);
  const [now, setNow] = useState(() => new Date());
  // "auto": City lights between sunset and sunrise, the saved theme by day.
  const sunIsDown =
    requested === 'auto' &&
    sunPosition(
      now,
      (districtSitesBbox[1] + districtSitesBbox[3]) / 2,
      (districtSitesBbox[0] + districtSitesBbox[2]) / 2,
    ).altitude < -1;
  const themeId: ThemeId = sunIsDown
    ? 'citylights'
    : cycle
      ? THEME_ORDER[(THEME_ORDER.indexOf(savedTheme) + laps) % THEME_ORDER.length]!
      : requested && requested in THEMES
        ? (requested as ThemeId)
        : savedTheme;
  const view = params.get('view') === 'district' ? 'district' : 'sites';
  const showClock = params.get('clock') !== 'off';
  const tour = params.get('tour') === 'on';
  const view3d = tour ? params.get('3d') !== 'off' : params.get('3d') === 'on';
  const [step, setStep] = useState(0);
  // The step whose site the camera has reached. The pulse waits for this, so it never
  // hangs in mid-air while the camera is travelling.
  const [arrivedStep, setArrivedStep] = useState(0);
  const logos = useSiteLogos();

  const tourSites = useMemo(
    () =>
      tourOrder(
        mappedSites.filter((site) => site.operator === 'district' && categories[site.category]),
        district.homeSiteId,
      ),
    [categories],
  );
  const overview = useMemo(
    () => (view === 'district' ? boundary.bbox : expandBbox(districtSitesBbox, 0.04)),
    [view],
  );
  const stop = tour && step > 0 ? tourSites[step - 1] : undefined;
  const advance = useCallback((next: number) => {
    setStep(next);
    if (next === 0) setLaps((count) => count + 1);
  }, []);
  /** Link to this display with some options changed. */
  const linkWith = (changes: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(changes)) next.set(key, value);
    return formatHash('display', null, next);
  };
  const tourLink = linkWith({ tour: tour ? 'off' : 'on' });
  const view3dLink = linkWith({ '3d': view3d ? 'off' : 'on' });
  const rootRef = useRef<HTMLDivElement>(null);
  const [hintVisible, setHintVisible] = useState(true);

  useEffect(() => {
    applyTheme(getTheme(themeId));
    return () => applyTheme(getTheme(useAtlas.getState().themeId));
  }, [themeId]);

  useEffect(() => {
    if (!showClock && requested !== 'auto') return;
    const timer = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(timer);
  }, [showClock, requested]);

  // Without the tour, a themed display can still rotate through the themes on a timer.
  useEffect(() => {
    if (!cycle || tour) return;
    const timer = window.setInterval(() => setLaps((count) => count + 1), CYCLE_SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, [cycle, tour]);

  // Keep the framing right when the screen changes size, and restore it when the tour stops.
  useEffect(() => {
    if (tour) return;
    const refit = () => mapController.fitBbox(overview, { animate: false, extra: 72, maxZoom: 14 });
    refit();
    window.addEventListener('resize', refit);
    return () => window.removeEventListener('resize', refit);
  }, [overview, tour, view3d]);

  const tourLinkRef = useRef(tourLink);
  const view3dLinkRef = useRef(view3dLink);
  useEffect(() => {
    tourLinkRef.current = tourLink;
    view3dLinkRef.current = view3dLink;
  });

  // The exit hint shows briefly, and again whenever someone moves a pointer or presses a key.
  useEffect(() => {
    let timer = window.setTimeout(() => setHintVisible(false), 5000);
    const wake = () => {
      setHintVisible(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setHintVisible(false), 6000);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') window.location.hash = formatHash('explore');
      else if (event.key.toLowerCase() === 't') window.location.hash = tourLinkRef.current;
      else if (event.key === '3') window.location.hash = view3dLinkRef.current;
      else if (event.key.toLowerCase() === 'f') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void rootRef.current?.requestFullscreen?.().catch(() => undefined);
      } else wake();
    };
    window.addEventListener('pointermove', wake);
    window.addEventListener('pointerdown', wake);
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', wake);
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  const legend = useMemo(() => {
    const counts = new Map<string, number>();
    for (const site of mappedSites)
      if (categories[site.category])
        counts.set(site.category, (counts.get(site.category) ?? 0) + 1);
    return SITE_CATEGORIES.filter((category) => counts.has(category)).map((category) => ({
      category,
      count: counts.get(category)!,
    }));
  }, [categories]);
  const total = legend.reduce((sum, entry) => sum + entry.count, 0);

  return (
    <div ref={rootRef} className="bg-bg relative h-full w-full cursor-default overflow-hidden">
      <MapCanvas
        selectedSiteId={stop ? stop.id : null}
        interactive={false}
        scale={1.25}
        initialView={view}
        initialPadding={96}
        themeId={themeId}
        view3d={view3d}
      >
        <SelectionPulse siteId={stop && arrivedStep === step ? stop.id : null} />
        {tour && (
          <TourDirector
            sites={tourSites}
            overview={overview}
            step={step}
            onAdvance={advance}
            onArrive={setArrivedStep}
          />
        )}
        <div className="pointer-events-none absolute inset-0">
          <header className="absolute top-[3.2vh] left-[2.6vw] flex items-center gap-[1vw] [text-shadow:0_0_14px_var(--da-map-land),0_0_6px_var(--da-map-land),0_0_2px_var(--da-map-land)]">
            <Mark size={44} />
            <div>
              <p className="font-cond text-[clamp(22px,2.3vw,44px)] leading-none font-semibold tracking-[0.01em]">
                {district.name}
              </p>
              <p className="font-cond text-accent mt-[0.5vh] text-[clamp(13px,1.05vw,20px)] tracking-[0.04em]">
                District Atlas
              </p>
            </div>
          </header>

          {stop && (
            <TourCaption
              key={stop.id}
              site={stop}
              position={step}
              total={tourSites.length}
              logo={logos.get(stop.id)?.emblem}
            />
          )}
          <section
            aria-label="Legend"
            hidden={Boolean(stop)}
            className="bg-surface/88 border-line absolute bottom-[3.2vh] left-[2.6vw] rounded-sm border px-[1.1vw] py-[1.2vh]"
          >
            <p className="font-cond text-ink-muted mb-[0.6vh] text-[clamp(12px,0.95vw,18px)]">
              <span className="figures text-ink">{total}</span> sites
            </p>
            <ul className="space-y-[0.45vh]">
              {legend.map(({ category, count }) => (
                <li
                  key={category}
                  className="flex items-center gap-[0.6vw] text-[clamp(12px,0.95vw,18px)]"
                >
                  <CategoryMark category={category} size={11} />
                  <span className="flex-1">{CATEGORY_DEFINITIONS[category].label}</span>
                  <span className="figures text-ink-muted ml-[1.2vw]">{count}</span>
                </li>
              ))}
            </ul>
          </section>

          <footer className="absolute right-[2.6vw] bottom-[3.2vh] text-right [text-shadow:0_0_10px_var(--da-map-land),0_0_5px_var(--da-map-land),0_0_2px_var(--da-map-land)]">
            {showClock && (
              <p className="figures text-[clamp(20px,2vw,40px)] leading-none">
                {now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
              </p>
            )}
            {showClock && (
              <p className="text-ink-muted mt-[0.4vh] text-[clamp(12px,0.9vw,17px)]">
                {now.toLocaleDateString('en-US', {
                  weekday: 'long',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            )}
            <p className="text-ink-faint mt-[0.8vh] text-[clamp(10px,0.7vw,13px)]">
              Site data {manifest.snapshotDate}. Map {ATTRIBUTION.basemap}, {ATTRIBUTION.tiles}.
              Schools and boundary: CDE.
            </p>
          </footer>
        </div>
        <div
          role="group"
          aria-label="Display options"
          className={`absolute top-[3.2vh] right-[2.6vw] flex gap-2 text-[13px] transition-opacity duration-500 ${hintVisible ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        >
          <a
            href={tourLink}
            aria-current={tour ? 'true' : undefined}
            className={`border-line-strong inline-flex items-center gap-1.5 rounded-xs border px-3 py-1.5 ${tour ? 'bg-accent text-on-accent' : 'bg-surface text-ink-muted hover:text-ink'}`}
          >
            <Icon name="play" size={12} />
            {tour ? 'Stop tour' : 'Start tour'}
          </a>
          <a
            href={view3dLink}
            aria-current={view3d ? 'true' : undefined}
            className={`border-line-strong font-cond rounded-xs border px-3 py-1.5 font-semibold ${view3d ? 'bg-accent text-on-accent' : 'bg-surface text-ink-muted hover:text-ink'}`}
          >
            3D
          </a>
          <a
            href={formatHash('explore')}
            className="bg-surface border-line-strong text-ink-muted hover:text-ink rounded-xs border px-3 py-1.5"
          >
            Exit display <span className="figures text-ink-faint ml-1">Esc</span>
          </a>
        </div>
      </MapCanvas>
    </div>
  );
}
