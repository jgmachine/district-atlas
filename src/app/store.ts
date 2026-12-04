/**
 * Client-side view state: theme, layer and category visibility, sidebar and search.
 * The selected site is NOT here; it lives in the URL (see lib/router.ts) so a view
 * can be shared as a link. Preferences persist in localStorage on a best-effort basis.
 */
import { create } from 'zustand';
import { CATEGORY_DEFINITIONS, SITE_CATEGORIES, type SiteCategory } from '@/domain/categories';
import { DEFAULT_LAYER_VISIBILITY, type LayerId } from '@/features/layers/registry';
import { DEFAULT_THEME, THEMES } from '@/features/themes/themes';
import type { ThemeId } from '@/features/themes/types';
import { district } from '@/integrations/district';

const STORAGE_KEY = 'district-atlas:prefs:v1';

type Prefs = {
  themeId: ThemeId;
  layers: Record<LayerId, boolean>;
  categories: Record<SiteCategory, boolean>;
  /** Site that distances are measured from in the distance view. */
  baseSiteId: string;
};

export const DEFAULT_BASE_SITE = district.homeSiteId;

const defaultCategories = Object.fromEntries(
  SITE_CATEGORIES.map((id) => [id, CATEGORY_DEFINITIONS[id].defaultVisible]),
) as Record<SiteCategory, boolean>;

function loadPrefs(): Prefs {
  const defaults: Prefs = {
    themeId: DEFAULT_THEME,
    layers: { ...DEFAULT_LAYER_VISIBILITY },
    categories: { ...defaultCategories },
    baseSiteId: DEFAULT_BASE_SITE,
  };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const saved = JSON.parse(raw) as Partial<Prefs>;
    return {
      themeId: saved.themeId && saved.themeId in THEMES ? saved.themeId : defaults.themeId,
      layers: { ...defaults.layers, ...pickBooleans(saved.layers, Object.keys(defaults.layers)) },
      categories: {
        ...defaults.categories,
        ...pickBooleans(saved.categories, Object.keys(defaults.categories)),
      },
      baseSiteId:
        typeof saved.baseSiteId === 'string' && /^[a-z0-9-]{1,80}$/.test(saved.baseSiteId)
          ? saved.baseSiteId
          : defaults.baseSiteId,
    };
  } catch {
    return defaults;
  }
}

function pickBooleans(source: unknown, keys: string[]): Record<string, boolean> {
  if (!source || typeof source !== 'object') return {};
  return Object.fromEntries(
    keys
      .filter((key) => typeof (source as Record<string, unknown>)[key] === 'boolean')
      .map((key) => [key, (source as Record<string, boolean>)[key]!]),
  );
}

function savePrefs(prefs: Prefs): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Storage can be unavailable (private mode, embedded previews); preferences are a convenience only.
  }
}

type AtlasState = Prefs & {
  query: string;
  sidebarOpen: boolean;
  /** Tilted 3D view. Not saved: every visit starts with the flat map. */
  view3d: boolean;
  toggle3d: () => void;
  /** Distance view: rings around the base site and a line to the selected one. Not saved. */
  rangeView: boolean;
  toggleRange: () => void;
  setBaseSite: (id: string) => void;
  setTheme: (id: ThemeId) => void;
  toggleLayer: (id: LayerId) => void;
  toggleCategory: (id: SiteCategory) => void;
  showCategory: (id: SiteCategory) => void;
  setQuery: (query: string) => void;
  setSidebarOpen: (open: boolean) => void;
};

export const useAtlas = create<AtlasState>((set, get) => {
  const persist = () => {
    const { themeId, layers, categories, baseSiteId } = get();
    savePrefs({ themeId, layers, categories, baseSiteId });
  };
  return {
    ...loadPrefs(),
    query: '',
    view3d: false,
    toggle3d: () => set((state) => ({ view3d: !state.view3d })),
    rangeView: false,
    toggleRange: () => set((state) => ({ rangeView: !state.rangeView })),
    setBaseSite: (baseSiteId) => {
      set({ baseSiteId });
      persist();
    },
    sidebarOpen:
      typeof window !== 'undefined' ? window.matchMedia('(min-width: 900px)').matches : true,
    setTheme: (themeId) => {
      set({ themeId });
      persist();
    },
    toggleLayer: (id) => {
      set((state) => ({ layers: { ...state.layers, [id]: !state.layers[id] } }));
      persist();
    },
    toggleCategory: (id) => {
      set((state) => ({ categories: { ...state.categories, [id]: !state.categories[id] } }));
      persist();
    },
    showCategory: (id) => {
      if (get().categories[id]) return;
      set((state) => ({ categories: { ...state.categories, [id]: true } }));
      persist();
    },
    setQuery: (query) => set({ query }),
    setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  };
});
