import { lazy, Suspense, useEffect } from 'react';
import { applyTheme } from '@/features/themes/applyTheme';
import { getTheme } from '@/features/themes/themes';
import { useRoute } from '@/lib/router';
import { ExplorePage } from './ExplorePage';
import { useAtlas } from './store';
import { TopBar } from './TopBar';

// Print and Display are separate chunks: Explore loads without the poster renderer or PDF library.
const PrintStudio = lazy(() => import('@/features/print/PrintStudio'));
const DisplayMode = lazy(() => import('@/features/display/DisplayMode'));

export function App() {
  const route = useRoute();
  const themeId = useAtlas((s) => s.themeId);

  useEffect(() => {
    applyTheme(getTheme(themeId));
  }, [themeId]);

  if (route.view === 'display') {
    return (
      <Suspense fallback={null}>
        <DisplayMode params={route.params} />
      </Suspense>
    );
  }
  return (
    <div className="flex h-full flex-col">
      <TopBar view={route.view} />
      {route.view === 'explore' && <ExplorePage siteId={route.siteId} />}
      {route.view === 'print' && (
        <Suspense fallback={<p className="text-ink-muted p-6 text-sm">Opening the print studio</p>}>
          <PrintStudio />
        </Suspense>
      )}
    </div>
  );
}
