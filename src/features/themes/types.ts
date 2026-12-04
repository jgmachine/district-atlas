/**
 * A theme is one object that colours three things from a single source:
 * the application chrome, the interactive basemap and the printed poster.
 * Adding a theme means adding one object in ./themes.ts; no component changes.
 */
export type ThemeId = 'midnight' | 'executive' | 'blueprint' | 'citylights' | 'console';

export type UiPalette = {
  bg: string;
  surface: string;
  surfaceRaised: string;
  line: string;
  lineStrong: string;
  text: string;
  textMuted: string;
  textFaint: string;
  accent: string;
  /** Text colour that reads on top of `accent`. */
  onAccent: string;
  focus: string;
  warn: string;
};

export type MapPalette = {
  land: string;
  /** Tint laid over everything outside the district boundary. */
  outsideMask: string;
  outsideMaskOpacity: number;
  urban: string;
  farmland: string;
  park: string;
  wood: string;
  campus: string;
  industrial: string;
  water: string;
  waterLine: string;
  building: string;
  roadPath: string;
  roadService: string;
  roadMinor: string;
  roadTertiary: string;
  roadMajor: string;
  roadHighway: string;
  rail: string;
  runway: string;
  cityLimit: string;
  countyLine: string;
  boundary: string;
  boundaryGlow: string;
  labelCity: string;
  labelPlace: string;
  labelRoad: string;
  labelWater: string;
  labelPark: string;
  halo: string;
  hillShadow: string;
  hillHighlight: string;
  /** 3D view: extruded building colour, and the sky above the horizon. */
  building3d: string;
  sky: string;
  horizon: string;
  /** When set, roads get a soft halo of this colour (the "city lights" look). */
  glow?: string;
  /**
   * When set, the map is drawn as line work: buildings as outlines in `line`, over a
   * kilometre `grid`, the way a city shows on a dispatcher's console.
   */
  wireframe?: { line: string; grid: string };
};

export type CategoryColorToken =
  'cyan' | 'violet' | 'amber' | 'green' | 'rose' | 'neutral' | 'muted';

export type Theme = {
  id: ThemeId;
  name: string;
  description: string;
  scheme: 'dark' | 'light';
  ui: UiPalette;
  map: MapPalette;
  category: Record<CategoryColorToken, string>;
  /** Marker outline and label colours on the map. */
  marker: { outline: string; label: string; selected: string };
};
