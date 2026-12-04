/**
 * Minimal hash router. Hash routes keep the build fully static: any file server can
 * host it and deep links such as #/explore/<site-id> work without rewrites.
 */
import { useSyncExternalStore } from 'react';

export type View = 'explore' | 'print' | 'display';
export type Route = { view: View; siteId: string | null; params: URLSearchParams };

const VIEWS: View[] = ['explore', 'print', 'display'];

export function parseHash(hash: string): Route {
  const [pathPart = '', queryPart = ''] = hash.replace(/^#\/?/, '').split('?');
  const [first, second] = pathPart.split('/').filter(Boolean);
  const view = VIEWS.includes(first as View) ? (first as View) : 'explore';
  const siteId = view === 'explore' && second && /^[a-z0-9-]+$/.test(second) ? second : null;
  return { view, siteId, params: new URLSearchParams(queryPart) };
}

export function formatHash(view: View, siteId?: string | null, params?: URLSearchParams): string {
  const query = params && [...params.keys()].length > 0 ? `?${params}` : '';
  return `#/${view}${siteId ? `/${siteId}` : ''}${query}`;
}

export function navigate(view: View, siteId?: string | null, params?: URLSearchParams): void {
  const next = formatHash(view, siteId, params);
  if (window.location.hash !== next) window.location.hash = next;
}

const subscribe = (callback: () => void) => {
  window.addEventListener('hashchange', callback);
  return () => window.removeEventListener('hashchange', callback);
};

let cached: { hash: string; route: Route } | undefined;
function snapshot(): Route {
  const hash = window.location.hash;
  if (!cached || cached.hash !== hash) cached = { hash, route: parseHash(hash) };
  return cached.route;
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, snapshot);
}
