/**
 * The whole map style as a pure function of application state.
 *
 * MapCanvas calls `map.setStyle(buildStyle(state), { diff: true })` whenever state
 * changes; MapLibre works out the minimal update. Keeping the style declarative means
 * there is exactly one place that decides what the map looks like, and the same
 * inputs (theme, sites, boundary) also drive the print renderer.
 */
import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import monoUrl from '@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2?url';
import italicUrl from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-italic.woff2?url';
import regularUrl from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-normal.woff2?url';
import mediumUrl from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-500-normal.woff2?url';
import semiboldUrl from '@fontsource/ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-600-normal.woff2?url';
import { CATEGORY_DEFINITIONS, categoryRank, type SiteCategory } from '@/domain/categories';
import type { MappedSite } from '@/domain/site';
import type { LayerId } from '@/features/layers/registry';
import type { Theme } from '@/features/themes/types';
import type { DistrictBoundary } from '@/integrations/publicData';
import { circleRing, lerpLngLat, METERS_PER_MILE, polygons, type LngLat } from '@/lib/geo';
import { archiveUrl } from './archiveIds';
import {
  BASEMAP_SOURCE,
  FONT,
  basemapBackground,
  boundaryLineLayers,
  buildingLayers,
  buildingLayers3d,
  greenWaterLayers,
  labelLayers,
  landLayers,
  roadLayers,
} from './basemapStyle';
import {
  BLOCKER_IMAGE,
  LOGO_IMAGE_PREFIX,
  LOGO_IMAGE_SIZE,
  SQUARE_MARKER_PREFIX,
} from './markerImages';

export type StyleState = {
  theme: Theme;
  layers: Record<LayerId, boolean>;
  visibleCategories: Record<SiteCategory, boolean>;
  selectedSiteId: string | null;
  sites: MappedSite[];
  boundary: DistrictBoundary;
  /** The terrain archive is loaded lazily; the layer only appears once it is ready. */
  terrainReady: boolean;
  /** Multiplier for markers and site labels (Display Mode uses a larger value). */
  scale?: number;
  /** Tilted view with extruded buildings, terrain and enrollment columns. */
  view3d?: boolean;
  /** Students per site (CDE Census Day), for the height of the 3D columns. */
  enrollmentBySite?: Record<string, number>;
  /** Where the sun is now; the 3D view is lit from that direction. */
  sun?: { azimuth: number; altitude: number } | null;
  /** Ground metres per screen pixel at the current zoom, so columns keep a steady size on screen. */
  metersPerPixel?: number;
  /** Distance view: rings around a home base and a line from it towards the selected site. */
  reach?: ReachState | null;
  /** Sites whose logo image has been loaded into the map (see features/sites/logos.ts). */
  logoSiteIds?: string[];
  /** Show every site name even where names touch (Display Mode: nobody can zoom in to find a hidden one). */
  keepAllLabels?: boolean;
};

export type ReachState = {
  base: MappedSite;
  /** The selected site, when there is one and it is not the base itself. */
  target: MappedSite | null;
  /** 0 to 1: how far the line has travelled from the base to the target. */
  progress: number;
};

/** Distance rings drawn around the home base, in miles. */
export const REACH_RING_MILES = [1, 2, 3, 4, 5] as const;

export const SITE_LAYER_IDS = ['site-circle', 'site-ring', 'site-square'] as const;

const lngLatOf = (site: MappedSite): LngLat => [site.location.longitude, site.location.latitude];

const zoomScale = (stops: [number, number][], factor: number): ExpressionSpecification =>
  [
    'interpolate',
    ['linear'],
    ['zoom'],
    ...stops.flatMap(([z, v]) => [z, v * factor]),
  ] as ExpressionSpecification;

function siteFeatures(
  sites: MappedSite[],
  theme: Theme,
  logoSiteIds: string[] = [],
  enrollmentBySite: Record<string, number> = {},
) {
  const withLogo = new Set(logoSiteIds);
  return {
    type: 'FeatureCollection' as const,
    features: sites.map((site) => {
      const definition = CATEGORY_DEFINITIONS[site.category];
      return {
        type: 'Feature' as const,
        properties: {
          id: site.id,
          label: site.shortName,
          category: site.category,
          shape: definition.shape,
          color: theme.category[definition.colorToken],
          rank: categoryRank(site.category),
          logo: withLogo.has(site.id),
          enrollment: enrollmentBySite[site.id] ?? 0,
        },
        geometry: {
          type: 'Point' as const,
          coordinates: [site.location.longitude, site.location.latitude],
        },
      };
    }),
  };
}

/**
 * Height of a site's 3D column in screen pixels: a base so every site shows, plus its
 * enrollment. Columns are sized in pixels and converted to metres for the current zoom,
 * so they read as a bar chart standing on the map at any scale.
 */
export function columnHeightPx(enrollment: number | undefined): number {
  return 24 + (enrollment ?? 0) * 0.055;
}

const COLUMN_RADIUS_PX = 7;
/** Used until the map reports its zoom: about the scale of the opening view. */
const DEFAULT_METERS_PER_PIXEL = 11;

/** A small circle around each site, extruded in the 3D view into a column. */
function siteColumns(state: StyleState) {
  const metersPerPixel = state.metersPerPixel ?? DEFAULT_METERS_PER_PIXEL;
  const radius = COLUMN_RADIUS_PX * metersPerPixel;
  const steps = 20;
  return {
    type: 'FeatureCollection' as const,
    features: state.sites
      .filter((site) => state.visibleCategories[site.category])
      .map((site) => {
        const { latitude, longitude } = site.location;
        const dLat = radius / 111_320;
        const dLng = radius / (111_320 * Math.cos((latitude * Math.PI) / 180));
        const ring = Array.from({ length: steps + 1 }, (_, i) => {
          const angle = (i / steps) * Math.PI * 2;
          return [longitude + Math.cos(angle) * dLng, latitude + Math.sin(angle) * dLat];
        });
        return {
          type: 'Feature' as const,
          properties: {
            id: site.id,
            color: state.theme.category[CATEGORY_DEFINITIONS[site.category].colorToken],
            height: columnHeightPx(state.enrollmentBySite?.[site.id]) * metersPerPixel,
          },
          geometry: { type: 'Polygon' as const, coordinates: [ring] },
        };
      }),
  };
}

/**
 * Colours for the elevation tint, as [metres above sea level, colour] stops. The stops
 * cover valley floors near sea level up to mountains over 1,000 m.
 */
export function elevationRamp(theme: Theme): [number, string][] {
  if (theme.map.wireframe)
    return [
      [0, '#03121A'],
      [90, '#062B35'],
      [250, '#0D5563'],
      [500, '#1B8597'],
      [900, '#5CC9D8'],
      [1500, '#C9F6FC'],
    ];
  return theme.scheme === 'dark'
    ? [
        [0, '#0A2433'],
        [60, '#0F3A3A'],
        [150, '#23553A'],
        [350, '#5F6E3A'],
        [650, '#96733C'],
        [1000, '#BFA27E'],
        [1500, '#EFE9DE'],
      ]
    : [
        [0, '#BFDCCB'],
        [60, '#D3E6C2'],
        [150, '#E9E7B4'],
        [350, '#E6D29A'],
        [650, '#D6AE83'],
        [1000, '#C39A88'],
        [1500, '#F6F3F0'],
      ];
}

/** Kilometre-scale grid lines over the district, for wireframe themes. */
function consoleGrid(boundary: DistrictBoundary) {
  const [west, south, east, north] = boundary.bbox;
  const stepLng = 0.0125;
  const stepLat = 0.01;
  const minor: number[][][] = [];
  const major: number[][][] = [];
  const first = (value: number, step: number) => Math.floor(value / step) - 4;
  const last = (value: number, step: number) => Math.ceil(value / step) + 4;
  for (let i = first(west, stepLng); i <= last(east, stepLng); i++)
    (i % 5 === 0 ? major : minor).push([
      [i * stepLng, south - 0.05],
      [i * stepLng, north + 0.05],
    ]);
  for (let j = first(south, stepLat); j <= last(north, stepLat); j++)
    (j % 5 === 0 ? major : minor).push([
      [west - 0.06, j * stepLat],
      [east + 0.06, j * stepLat],
    ]);
  const feature = (coordinates: number[][][], weight: string) => ({
    type: 'Feature' as const,
    properties: { weight },
    geometry: { type: 'MultiLineString' as const, coordinates },
  });
  return {
    type: 'FeatureCollection' as const,
    features: [feature(minor, 'minor'), feature(major, 'major')],
  };
}

/** Rings, the travelling line and its markers for the distance view. */
function reachFeatures(reach: ReachState) {
  const base = lngLatOf(reach.base);
  const rings = REACH_RING_MILES.map((miles) => ({
    type: 'Feature' as const,
    properties: { kind: 'ring', label: `${miles} mi` },
    geometry: {
      type: 'LineString' as const,
      coordinates: circleRing(base, miles * METERS_PER_MILE),
    },
  }));
  const points = [
    {
      type: 'Feature' as const,
      properties: { kind: 'base' },
      geometry: { type: 'Point' as const, coordinates: base },
    },
  ];
  const lines = [];
  if (reach.target) {
    const target = lngLatOf(reach.target);
    const tip = lerpLngLat(base, target, Math.min(1, Math.max(0, reach.progress)));
    lines.push({
      type: 'Feature' as const,
      properties: { kind: 'path' },
      geometry: { type: 'LineString' as const, coordinates: [base, tip] },
    });
    points.push({
      type: 'Feature' as const,
      properties: { kind: reach.progress >= 1 ? 'arrival' : 'token' },
      geometry: { type: 'Point' as const, coordinates: tip },
    });
  }
  return { type: 'FeatureCollection' as const, features: [...rings, ...lines, ...points] };
}

function reachLayers(theme: Theme): { under: LayerSpecification[]; over: LayerSpecification[] } {
  const color = theme.ui.accent;
  const kind = (name: string): FilterSpecification => ['==', ['get', 'kind'], name];
  return {
    under: [
      {
        id: 'reach-ring',
        type: 'line',
        source: 'reach',
        filter: kind('ring'),
        paint: {
          'line-color': color,
          'line-width': 1,
          'line-opacity': 0.5,
          'line-dasharray': [2, 3],
        },
      },
      {
        id: 'reach-ring-label',
        type: 'symbol',
        source: 'reach',
        filter: kind('ring'),
        layout: {
          'symbol-placement': 'line',
          'symbol-spacing': 520,
          'text-field': ['get', 'label'],
          'text-font': FONT.mono,
          'text-size': 10.5,
          'text-letter-spacing': 0.04,
        },
        paint: {
          'text-color': color,
          'text-halo-color': theme.map.halo,
          'text-halo-width': 1.8,
        },
      },
      {
        id: 'reach-path-glow',
        type: 'line',
        source: 'reach',
        filter: kind('path'),
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': color, 'line-width': 9, 'line-blur': 7, 'line-opacity': 0.35 },
      },
      {
        id: 'reach-path',
        type: 'line',
        source: 'reach',
        filter: kind('path'),
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': color, 'line-width': 2.2 },
      },
      {
        id: 'reach-base',
        type: 'circle',
        source: 'reach',
        filter: kind('base'),
        paint: {
          'circle-radius': 15,
          'circle-color': color,
          'circle-opacity': 0.1,
          'circle-stroke-color': color,
          'circle-stroke-width': 2,
        },
      },
      {
        id: 'reach-arrival',
        type: 'circle',
        source: 'reach',
        filter: kind('arrival'),
        paint: {
          'circle-radius': 21,
          'circle-color': color,
          'circle-opacity': 0.12,
          'circle-stroke-color': color,
          'circle-stroke-width': 2.5,
        },
      },
    ],
    over: [
      {
        id: 'reach-token',
        type: 'circle',
        source: 'reach',
        filter: kind('token'),
        paint: {
          'circle-radius': 6,
          'circle-color': color,
          'circle-stroke-color': theme.map.land,
          'circle-stroke-width': 2,
        },
      },
    ],
  };
}

/** A polygon covering the world with the district cut out, used to dim everything outside it. */
function outsideMask(boundary: DistrictBoundary) {
  const world = [
    [-180, -85],
    [180, -85],
    [180, 85],
    [-180, 85],
    [-180, -85],
  ];
  const holes = polygons(boundary.geometry).map((rings) => rings[0] ?? []);
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: { type: 'Polygon' as const, coordinates: [world, ...holes] },
  };
}

function districtLayers(theme: Theme): LayerSpecification[] {
  const { map } = theme;
  return [
    {
      id: 'district-outside',
      type: 'fill',
      source: 'district-mask',
      paint: { 'fill-color': map.outsideMask, 'fill-opacity': map.outsideMaskOpacity },
    },
    {
      id: 'district-glow',
      type: 'line',
      source: 'district',
      layout: { 'line-join': 'round' },
      paint: {
        'line-color': map.boundaryGlow,
        'line-width': zoomScale(
          [
            [8, 5],
            [14, 12],
          ],
          1,
        ),
        'line-blur': 7,
        'line-opacity': 0.22,
      },
    },
    {
      id: 'district-line',
      type: 'line',
      source: 'district',
      layout: { 'line-join': 'round', 'line-cap': 'butt' },
      paint: {
        'line-color': map.boundary,
        'line-width': zoomScale(
          [
            [8, 1.1],
            [14, 2],
          ],
          1,
        ),
        'line-dasharray': [5, 2.5],
        'line-opacity': 0.9,
      },
    },
  ].map(
    (layer) =>
      ({ ...layer, metadata: { 'atlas:layer': 'district-boundary' } }) as LayerSpecification,
  );
}

function siteLayers(state: StyleState): LayerSpecification[] {
  const { theme, selectedSiteId } = state;
  const k = state.scale ?? 1;
  const visible = Object.entries(state.visibleCategories)
    .filter(([, on]) => on)
    .map(([category]) => category);
  const isVisible: FilterSpecification = ['in', ['get', 'category'], ['literal', visible]];
  const shape = (name: string): FilterSpecification => [
    'all',
    isVisible,
    ['==', ['get', 'shape'], name],
  ];
  const selected: FilterSpecification = ['==', ['get', 'id'], selectedSiteId ?? ''];
  const radius = zoomScale(
    [
      [9, 3],
      [11.5, 5],
      [14, 7.5],
      [16, 9.5],
    ],
    k,
  );

  const glow: LayerSpecification[] = theme.map.glow
    ? [
        {
          id: 'site-glow',
          type: 'circle',
          source: 'sites',
          filter: isVisible,
          paint: {
            'circle-radius': zoomScale(
              [
                [9, 8],
                [14, 24],
              ],
              k,
            ),
            'circle-color': ['get', 'color'],
            'circle-blur': 1,
            'circle-opacity': 0.5,
          },
        },
      ]
    : [];
  // A site with a logo gets a white disc ringed in its category colour, with the logo on it.
  const hasLogo: FilterSpecification = ['all', isVisible, ['get', 'logo']];
  const logoRadius: [number, number][] = [
    [11.5, 10],
    [14, 18],
    [16, 26],
  ];
  const logos: LayerSpecification[] =
    (state.logoSiteIds?.length ?? 0) > 0
      ? [
          {
            id: 'site-logo-disc',
            type: 'circle',
            source: 'sites',
            metadata: { 'atlas:layer': 'logos' },
            minzoom: 11.5,
            filter: hasLogo,
            paint: {
              'circle-radius': zoomScale(logoRadius, k),
              'circle-color': '#FFFFFF',
              'circle-stroke-color': ['get', 'color'],
              'circle-stroke-width': 2.5 * k,
            },
          },
          {
            id: 'site-logo',
            type: 'symbol',
            source: 'sites',
            metadata: { 'atlas:layer': 'logos' },
            minzoom: 11.5,
            filter: hasLogo,
            layout: {
              'icon-image': ['concat', LOGO_IMAGE_PREFIX, ['get', 'id']],
              // The image is LOGO_IMAGE_SIZE px square; keep it inside the disc.
              'icon-size': zoomScale(logoRadius, (k * 2) / LOGO_IMAGE_SIZE),
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            },
          },
        ]
      : [];

  // Circle area follows enrollment: the radius grows with its square root.
  const studentsRoot: ExpressionSpecification = ['sqrt', ['get', 'enrollment']];
  const enrollment: LayerSpecification[] = [
    {
      id: 'site-enrollment',
      type: 'circle',
      source: 'sites',
      metadata: { 'atlas:layer': 'enrollment' },
      filter: ['all', isVisible, ['>', ['get', 'enrollment'], 0]],
      paint: {
        'circle-radius': [
          'interpolate',
          ['exponential', 1.6],
          ['zoom'],
          9,
          ['*', studentsRoot, 0.12 * k],
          12.5,
          ['*', studentsRoot, 0.8 * k],
          15,
          ['*', studentsRoot, 2.4 * k],
        ],
        'circle-color': ['get', 'color'],
        'circle-opacity': 0.2,
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 1.2,
        'circle-stroke-opacity': 0.75,
        'circle-pitch-alignment': 'map',
      },
    },
  ];

  const layers: LayerSpecification[] = [
    ...enrollment,
    ...glow,
    {
      id: 'site-hover',
      type: 'circle',
      source: 'sites',
      filter: isVisible,
      paint: {
        'circle-radius': zoomScale(
          [
            [9, 9],
            [14, 16],
          ],
          k,
        ),
        'circle-color': theme.marker.selected,
        'circle-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.16, 0],
      },
    },
    {
      id: 'site-selected-halo',
      type: 'circle',
      source: 'sites',
      filter: selected,
      paint: {
        'circle-radius': zoomScale(
          [
            [9, 11],
            [14, 18],
          ],
          k,
        ),
        'circle-color': theme.marker.selected,
        'circle-opacity': 0.12,
        'circle-stroke-color': theme.marker.selected,
        'circle-stroke-width': 1.5,
      },
    },
    {
      id: 'site-ring',
      type: 'circle',
      source: 'sites',
      filter: shape('ring'),
      paint: {
        'circle-radius': zoomScale(
          [
            [9, 2.4],
            [11.5, 4],
            [14, 6],
            [16, 8],
          ],
          k,
        ),
        'circle-color': theme.map.land,
        'circle-opacity': 0.85,
        'circle-stroke-color': ['get', 'color'],
        'circle-stroke-width': 1.6 * k,
      },
    },
    {
      id: 'site-circle',
      type: 'circle',
      source: 'sites',
      filter: shape('circle'),
      paint: {
        'circle-radius': radius,
        'circle-color': ['get', 'color'],
        'circle-stroke-color': theme.marker.outline,
        'circle-stroke-width': zoomScale(
          [
            [9, 1],
            [14, 2],
          ],
          k,
        ),
      },
    },
    {
      id: 'site-square',
      type: 'symbol',
      source: 'sites',
      filter: shape('square'),
      layout: {
        'icon-image': [
          'concat',
          SQUARE_MARKER_PREFIX,
          ['get', 'color'],
          `:${theme.marker.outline}`,
        ],
        'icon-size': zoomScale(
          [
            [9, 0.55],
            [11.5, 0.8],
            [14, 1.05],
            [16, 1.3],
          ],
          k,
        ),
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
    ...logos,
  ];

  // Symbol layers nearer the top are placed first, so this one (added last) reserves
  // each marker's footprint before any name is placed.
  const blocker: LayerSpecification = {
    id: 'site-footprint',
    type: 'symbol',
    source: 'sites',
    filter: isVisible,
    layout: {
      'icon-image': BLOCKER_IMAGE,
      'icon-size': [
        'interpolate',
        ['linear'],
        ['zoom'],
        ...(
          [
            [9, 0.42],
            [11.5, 0.68],
            [14, 1],
            [16, 1.25],
          ] as [number, number][]
        ).flatMap(([z, v]) => [z, ['case', ['get', 'logo'], v * k * 2.5, v * k]]),
      ] as ExpressionSpecification,
      'icon-allow-overlap': true,
    },
  };

  if (state.layers['site-labels']) {
    const text = {
      'text-field': ['get', 'label'] as ExpressionSpecification,
      'text-variable-anchor': [
        'left',
        'right',
        'top',
        'bottom',
        'top-left',
        'top-right',
        'bottom-left',
        'bottom-right',
      ] as (
        | 'left'
        | 'right'
        | 'top'
        | 'bottom'
        | 'top-left'
        | 'top-right'
        | 'bottom-left'
        | 'bottom-right'
      )[],
      // Names step further out from a logo badge, which is larger than a plain marker.
      'text-radial-offset': [
        'interpolate',
        ['linear'],
        ['zoom'],
        11.5,
        ['case', ['get', 'logo'], 1.35, 0.95],
        14,
        ['case', ['get', 'logo'], 2.4, 0.95],
        16,
        ['case', ['get', 'logo'], 3.2, 0.95],
      ] as ExpressionSpecification,
      'text-justify': 'auto' as const,
      'text-max-width': 9,
      'text-letter-spacing': 0.01,
    };
    layers.push(
      {
        id: 'site-label',
        type: 'symbol',
        source: 'sites',
        minzoom: 10.3,
        filter: ['all', isVisible, ['!=', ['get', 'id'], selectedSiteId ?? '']],
        layout: {
          ...text,
          'text-font': FONT.medium,
          'text-size': zoomScale(
            [
              [10, 10.5],
              [13, 12.5],
              [16, 14.5],
            ],
            k,
          ),
          'text-padding': 3,
          'symbol-sort-key': ['get', 'rank'],
          'text-allow-overlap': state.keepAllLabels ?? false,
        },
        paint: {
          'text-color': theme.marker.label,
          'text-halo-color': theme.map.halo,
          'text-halo-width': 1.7,
          'text-halo-blur': 0.3,
        },
      },
      {
        id: 'site-label-selected',
        type: 'symbol',
        source: 'sites',
        filter: selected,
        layout: {
          ...text,
          'text-font': FONT.semibold,
          'text-size': zoomScale(
            [
              [9, 12.5],
              [13, 14.5],
              [16, 16.5],
            ],
            k,
          ),
          'text-radial-offset': 1.25,
          'text-allow-overlap': true,
          'text-ignore-placement': true,
        },
        paint: {
          'text-color': theme.marker.selected,
          'text-halo-color': theme.map.halo,
          'text-halo-width': 2.2,
        },
      },
    );
  }
  layers.push(blocker);
  return layers;
}

export function buildStyle(state: StyleState): StyleSpecification {
  const { theme, layers } = state;
  const palette = theme.map;
  const on = (layer: LayerSpecification): boolean => {
    const id = (layer.metadata as { 'atlas:layer'?: LayerId } | undefined)?.['atlas:layer'];
    return id === undefined || layers[id];
  };
  const view3d = state.view3d ?? false;
  const reach = state.reach ? reachLayers(theme) : null;
  const daylight = view3d && Boolean(state.sun) && state.sun!.altitude > 2;
  // Relief is hard to read on flat colour, so the 3D view always shades the terrain it raises.
  const showTerrain = (layers.terrain || view3d) && state.terrainReady;
  const showTint = layers.elevation && state.terrainReady;

  const styleLayers: LayerSpecification[] = [
    basemapBackground(palette),
    ...landLayers(palette),
    ...greenWaterLayers(palette),
    ...(showTint
      ? [
          {
            id: 'terrain-tint',
            type: 'color-relief',
            source: 'terrain-tint',
            metadata: { 'atlas:layer': 'elevation' },
            paint: {
              'color-relief-color': [
                'interpolate',
                ['linear'],
                ['elevation'],
                ...elevationRamp(theme).flat(),
              ],
              'color-relief-opacity': 0.62,
            },
          } as LayerSpecification,
        ]
      : []),
    ...(showTerrain
      ? [
          {
            id: 'terrain-shade',
            type: 'hillshade',
            source: 'terrain',
            metadata: { 'atlas:layer': 'terrain' },
            paint: {
              'hillshade-shadow-color': palette.hillShadow,
              'hillshade-highlight-color': palette.hillHighlight,
              'hillshade-accent-color': palette.hillShadow,
              'hillshade-exaggeration': 0.45,
              ...(daylight
                ? {
                    'hillshade-illumination-direction': Math.round(state.sun!.azimuth),
                    'hillshade-illumination-anchor': 'map' as const,
                  }
                : { 'hillshade-illumination-direction': 315 }),
            },
          } as LayerSpecification,
        ]
      : []),
    ...(palette.wireframe
      ? ([
          {
            id: 'grid-minor',
            type: 'line',
            source: 'console-grid',
            minzoom: 10.5,
            filter: ['==', ['get', 'weight'], 'minor'],
            paint: { 'line-color': palette.wireframe.grid, 'line-width': 0.6 },
          },
          {
            id: 'grid-major',
            type: 'line',
            source: 'console-grid',
            filter: ['==', ['get', 'weight'], 'major'],
            paint: { 'line-color': palette.wireframe.grid, 'line-width': 1.1 },
          },
        ] as LayerSpecification[])
      : []),
    ...(view3d ? [] : buildingLayers(palette)),
    ...boundaryLineLayers(palette),
    ...roadLayers(palette),
    ...districtLayers(theme),
    ...(view3d
      ? [
          ...buildingLayers3d(palette),
          {
            id: 'site-column',
            type: 'fill-extrusion',
            source: 'site-columns',
            paint: {
              'fill-extrusion-color': ['get', 'color'],
              'fill-extrusion-height': ['get', 'height'],
              'fill-extrusion-opacity': 0.82,
              'fill-extrusion-vertical-gradient': true,
            },
          } as LayerSpecification,
        ]
      : []),
    ...labelLayers(palette),
    ...(reach?.under ?? []),
    ...siteLayers(state),
    ...(reach?.over ?? []),
  ].filter(on);

  return {
    version: 8,
    name: `District Atlas · ${theme.name}`,
    // Glyphs come from the bundled font files below; no glyph server is contacted.
    'font-faces': {
      [FONT.regular[0]!]: regularUrl,
      [FONT.medium[0]!]: mediumUrl,
      [FONT.semibold[0]!]: semiboldUrl,
      [FONT.italic[0]!]: italicUrl,
      [FONT.mono[0]!]: monoUrl,
    },
    sources: {
      [BASEMAP_SOURCE]: {
        type: 'vector',
        url: archiveUrl('basemap'),
        attribution: '© OpenStreetMap contributors',
      },
      ...(showTerrain
        ? {
            terrain: {
              type: 'raster-dem' as const,
              url: archiveUrl('terrain'),
              encoding: 'terrarium' as const,
              tileSize: 512,
            },
          }
        : {}),
      ...(showTint
        ? {
            'terrain-tint': {
              type: 'raster-dem' as const,
              url: archiveUrl('terrain'),
              encoding: 'terrarium' as const,
              tileSize: 512,
            },
          }
        : {}),
      district: { type: 'geojson', data: state.boundary as never },
      'district-mask': { type: 'geojson', data: outsideMask(state.boundary) as never },
      sites: {
        type: 'geojson',
        data: siteFeatures(
          state.sites,
          theme,
          // With the logo layer off, sites go back to plain markers and normal label spacing.
          layers.logos ? state.logoSiteIds : [],
          state.enrollmentBySite,
        ) as never,
        promoteId: 'id',
      },
      ...(palette.wireframe
        ? {
            'console-grid': {
              type: 'geojson' as const,
              data: consoleGrid(state.boundary) as never,
            },
          }
        : {}),
      ...(state.reach
        ? { reach: { type: 'geojson' as const, data: reachFeatures(state.reach) as never } }
        : {}),
      ...(view3d
        ? { 'site-columns': { type: 'geojson' as const, data: siteColumns(state) as never } }
        : {}),
      ...(view3d && state.terrainReady
        ? {
            'terrain-3d': {
              type: 'raster-dem' as const,
              url: archiveUrl('terrain'),
              encoding: 'terrarium' as const,
              tileSize: 512,
            },
          }
        : {}),
    },
    ...(view3d && state.terrainReady
      ? { terrain: { source: 'terrain-3d', exaggeration: 1.5 } }
      : {}),
    // Light the extruded buildings from where the sun is; after sunset, a dim light from above.
    ...(view3d && state.sun
      ? {
          light: daylight
            ? {
                anchor: 'map' as const,
                position: [1.5, Math.round(state.sun.azimuth), Math.round(90 - state.sun.altitude)],
                intensity: Number(
                  (0.25 + 0.4 * Math.sin((state.sun.altitude * Math.PI) / 180)).toFixed(2),
                ),
              }
            : { anchor: 'map' as const, position: [1.5, 315, 30], intensity: 0.18 },
        }
      : {}),
    ...(view3d
      ? {
          sky: {
            'sky-color': palette.sky,
            'horizon-color': palette.horizon,
            'fog-color': palette.land,
            'fog-ground-blend': 0.75,
            'horizon-fog-blend': 0.6,
            'sky-horizon-blend': 0.75,
            'atmosphere-blend': 0,
          },
        }
      : {}),
    layers: styleLayers,
  };
}
