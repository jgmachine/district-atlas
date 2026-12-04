import { useEffect, useState } from 'react';
import { MapCanvas } from '@/features/map/MapCanvas';
import { mapController } from '@/features/map/mapController';
import {
  Graticule,
  MapControls,
  RangePanel,
  RangeSweep,
  SelectionPulse,
  StatusStrip,
} from '@/features/map/MapOverlays';
import { Sidebar } from '@/features/sites/Sidebar';
import { SitePanel } from '@/features/sites/SitePanel';
import { getSite } from '@/integrations/publicData';
import { navigate } from '@/lib/router';
import { AboutDialog } from './AboutDialog';
import { useAtlas } from './store';

const SIDEBAR_WIDTH = 292;
const PANEL_WIDTH = 348;

function useIsWide(): boolean {
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 900px)').matches);
  useEffect(() => {
    const query = window.matchMedia('(min-width: 900px)');
    const update = () => setWide(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

export function ExplorePage({ siteId }: { siteId: string | null }) {
  const sidebarOpen = useAtlas((s) => s.sidebarOpen);
  const setSidebarOpen = useAtlas((s) => s.setSidebarOpen);
  const showCategory = useAtlas((s) => s.showCategory);
  const [aboutOpen, setAboutOpen] = useState(false);
  const wide = useIsWide();
  const site = getSite(siteId);

  const select = (id: string | null) => {
    navigate('explore', id);
    if (id && !wide) setSidebarOpen(false);
  };

  // A site reached by link or search is always shown, even if its category was hidden.
  useEffect(() => {
    if (site) showCategory(site.category);
  }, [site, showCategory]);

  // Tell the map which part of it is covered, so "fit" and "focus" aim at the visible area.
  useEffect(() => {
    mapController.setPadding(
      wide
        ? { top: 24, left: 0, bottom: 28, right: site ? PANEL_WIDTH + 12 : 0 }
        : { top: 0, left: 0, right: 0, bottom: site ? Math.round(window.innerHeight * 0.45) : 28 },
    );
  }, [wide, site]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && siteId && !aboutOpen) navigate('explore', null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [siteId, aboutOpen]);

  return (
    <div className="relative flex min-h-0 flex-1">
      {/* Sidebar: a column on wide screens, a drawer over the map on narrow ones. */}
      {sidebarOpen && !wide && (
        <button
          type="button"
          aria-label="Close the site list"
          className="absolute inset-0 z-20 bg-black/40"
          onClick={() => setSidebarOpen(false)}
        />
      )}
      <aside
        aria-label="Sites and layers"
        hidden={!sidebarOpen}
        className={`bg-surface border-line z-20 flex-none border-r ${wide ? 'relative' : 'absolute inset-y-0 left-0 shadow-2xl'}`}
        style={{
          width: wide ? SIDEBAR_WIDTH : Math.min(SIDEBAR_WIDTH + 20, window.innerWidth - 48),
        }}
      >
        <Sidebar selectedId={siteId} onSelect={select} onAbout={() => setAboutOpen(true)} />
      </aside>

      <main className="relative min-w-0 flex-1">
        <MapCanvas selectedSiteId={site ? site.id : null} onSelect={select}>
          <RangeSweep />
          <SelectionPulse siteId={site ? site.id : null} />
          <Graticule />
          <RangePanel selectedSiteId={siteId} />
          <MapControls rightInset={wide && site ? PANEL_WIDTH + 12 : 0} top={!wide} />
          <StatusStrip onAbout={() => setAboutOpen(true)} />
        </MapCanvas>

        {site && (
          <div
            className={
              wide
                ? 'bg-surface border-line-strong absolute top-3 right-3 z-10 flex rounded-sm border shadow-[0_8px_30px_rgba(0,0,0,0.28)]'
                : 'bg-surface border-line-strong absolute inset-x-0 bottom-0 z-10 flex rounded-t-md border-t shadow-[0_-8px_30px_rgba(0,0,0,0.3)]'
            }
            style={
              wide ? { width: PANEL_WIDTH, maxHeight: 'calc(100% - 52px)' } : { maxHeight: '52%' }
            }
          >
            <div className="flex min-h-0 w-full flex-col">
              <SitePanel key={site.id} site={site} onClose={() => select(null)} />
            </div>
          </div>
        )}
        {siteId && !site && (
          <div
            className="bg-surface border-line-strong absolute top-3 right-3 z-10 max-w-xs rounded-sm border p-4 text-[13px]"
            role="alert"
          >
            <p className="font-medium">No site has the ID “{siteId}”.</p>
            <p className="text-ink-muted mt-1">
              It may have been renamed or removed. Pick a site from the list.
            </p>
          </div>
        )}
      </main>
      <AboutDialog open={aboutOpen} onClose={() => setAboutOpen(false)} />
    </div>
  );
}
