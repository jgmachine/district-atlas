/**
 * Basemap cartography: turns a theme's MapPalette into MapLibre layers over the
 * Protomaps v4 tile schema (https://docs.protomaps.com/basemaps/layers).
 *
 * Design intent, in order of visual weight:
 *   highways and arterials orient the reader → residential streets stay quiet →
 *   creeks and parks are recognisable → labels are sparse.
 *
 * Every layer is tagged with `atlas:layer` metadata so the layer panel can switch
 * whole groups on and off without knowing individual layer ids.
 */
import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from 'maplibre-gl';
import type { LayerId } from '@/features/layers/registry';
import type { MapPalette } from '@/features/themes/types';

export const BASEMAP_SOURCE = 'basemap';

type Stops = [zoom: number, value: number][];

const interp = (stops: Stops, base = 1.5): ExpressionSpecification =>
  ['interpolate', ['exponential', base], ['zoom'], ...stops.flat()] as ExpressionSpecification;

const kindIn = (...kinds: string[]): ExpressionSpecification => [
  'in',
  ['get', 'kind'],
  ['literal', kinds],
];
const detailIn = (...details: string[]): ExpressionSpecification => [
  'in',
  ['get', 'kind_detail'],
  ['literal', details],
];
const all = (...filters: (FilterSpecification | ExpressionSpecification)[]): FilterSpecification =>
  ['all', ...filters] as FilterSpecification;
const isLine: ExpressionSpecification = ['==', ['geometry-type'], 'LineString'];
const isPolygon: ExpressionSpecification = ['==', ['geometry-type'], 'Polygon'];

/** Font stack names declared in the style's `font-faces` (see buildStyle.ts). */
export const FONT = {
  regular: ['Atlas Regular'],
  medium: ['Atlas Medium'],
  semibold: ['Atlas SemiBold'],
  italic: ['Atlas Italic'],
  mono: ['Atlas Mono'],
};

function tag(layer: LayerId, layers: LayerSpecification[]): LayerSpecification[] {
  return layers.map((l) => ({ ...l, metadata: { 'atlas:layer': layer } }) as LayerSpecification);
}

function fill(
  id: string,
  sourceLayer: string,
  filter: FilterSpecification,
  color: string,
  opacity: number | ExpressionSpecification = 1,
  minzoom = 0,
): LayerSpecification {
  return {
    id,
    type: 'fill',
    source: BASEMAP_SOURCE,
    'source-layer': sourceLayer,
    filter,
    minzoom,
    paint: { 'fill-color': color, 'fill-opacity': opacity, 'fill-antialias': true },
  };
}

function line(
  id: string,
  sourceLayer: string,
  filter: FilterSpecification,
  color: string,
  width: Stops,
  options: {
    minzoom?: number;
    dash?: number[];
    opacity?: number | ExpressionSpecification;
    cap?: 'butt' | 'round';
  } = {},
): LayerSpecification {
  return {
    id,
    type: 'line',
    source: BASEMAP_SOURCE,
    'source-layer': sourceLayer,
    filter,
    minzoom: options.minzoom ?? 0,
    layout: { 'line-cap': options.cap ?? 'round', 'line-join': 'round' },
    paint: {
      'line-color': color,
      'line-width': interp(width),
      ...(options.dash ? { 'line-dasharray': options.dash } : {}),
      ...(options.opacity !== undefined ? { 'line-opacity': options.opacity } : {}),
    },
  };
}

export function basemapBackground(palette: MapPalette): LayerSpecification {
  return { id: 'land', type: 'background', paint: { 'background-color': palette.land } };
}

/** Area fills that sit under everything else and are always drawn. */
export function landLayers(palette: MapPalette): LayerSpecification[] {
  return [
    fill(
      'landuse-farmland',
      'landuse',
      kindIn('farmland', 'orchard', 'farmyard', 'meadow', 'grass'),
      palette.farmland,
    ),
    fill(
      'landuse-urban',
      'landuse',
      kindIn('residential', 'commercial', 'neighbourhood'),
      palette.urban,
    ),
    fill(
      'landuse-industrial',
      'landuse',
      kindIn('industrial', 'railway', 'aerodrome'),
      palette.industrial,
    ),
    fill(
      'landuse-campus',
      'landuse',
      kindIn('school', 'university', 'college', 'kindergarten', 'hospital'),
      palette.campus,
      interp(
        [
          [11, 0.5],
          [14, 1],
        ],
        1,
      ),
    ),
  ];
}

export function greenWaterLayers(palette: MapPalette): LayerSpecification[] {
  return tag('green-water', [
    fill('landcover-wood', 'landcover', kindIn('forest', 'scrub'), palette.wood, 0.7),
    fill('landuse-wood', 'landuse', kindIn('wood', 'forest', 'scrub', 'wetland'), palette.wood),
    fill(
      'landuse-park',
      'landuse',
      kindIn(
        'park',
        'garden',
        'recreation_ground',
        'golf_course',
        'nature_reserve',
        'protected_area',
        'national_park',
        'playground',
        'dog_park',
        'cemetery',
        'pitch',
      ),
      palette.park,
    ),
    line(
      'water-stream',
      'water',
      all(isLine, kindIn('stream', 'ditch', 'drain')),
      palette.waterLine,
      [
        [11, 0.4],
        [14, 1.1],
        [17, 2.4],
      ],
      { minzoom: 11, opacity: 0.75 },
    ),
    line(
      'water-canal',
      'water',
      all(isLine, kindIn('canal')),
      palette.waterLine,
      [
        [9, 0.4],
        [14, 1.3],
        [17, 3],
      ],
      { opacity: 0.8 },
    ),
    line('water-river', 'water', all(isLine, kindIn('river')), palette.waterLine, [
      [8, 0.7],
      [12, 1.6],
      [16, 4],
    ]),
    fill('water-area', 'water', isPolygon, palette.water),
  ]);
}

export function buildingLayers(palette: MapPalette): LayerSpecification[] {
  if (palette.wireframe)
    return tag('buildings', [
      fill('buildings', 'buildings', kindIn('building'), palette.building, 0.55, 13.5),
      line(
        'buildings-outline',
        'buildings',
        kindIn('building'),
        palette.wireframe.line,
        [
          [13.5, 0.3],
          [15, 0.8],
          [17, 1.4],
        ],
        { minzoom: 13.5, opacity: 0.85 },
      ),
    ]);
  return tag('buildings', [
    fill(
      'buildings',
      'buildings',
      kindIn('building'),
      palette.building,
      interp(
        [
          [14, 0],
          [15, 0.85],
        ],
        1,
      ),
      14,
    ),
  ]);
}

/** Extruded footprints for the 3D view. Heights are doubled: at city scale true heights read as flat. */
export function buildingLayers3d(palette: MapPalette): LayerSpecification[] {
  return tag('buildings', [
    {
      id: 'buildings-3d',
      type: 'fill-extrusion',
      source: BASEMAP_SOURCE,
      'source-layer': 'buildings',
      filter: kindIn('building'),
      minzoom: 13,
      paint: {
        'fill-extrusion-color': palette.building3d,
        'fill-extrusion-height': ['*', 2, ['coalesce', ['get', 'height'], 4]],
        // Wireframe themes keep the blocks see-through, like a model made of glass.
        'fill-extrusion-opacity': palette.wireframe ? 0.5 : 0.9,
        'fill-extrusion-vertical-gradient': true,
      },
    },
  ]);
}

export function boundaryLineLayers(palette: MapPalette): LayerSpecification[] {
  return tag('city-limits', [
    line(
      'admin-county',
      'boundaries',
      kindIn('county'),
      palette.countyLine,
      [
        [8, 0.8],
        [14, 1.6],
      ],
      { dash: [6, 3, 1, 3], cap: 'butt' },
    ),
    line(
      'admin-city',
      'boundaries',
      kindIn('locality'),
      palette.cityLimit,
      [
        [8, 0.6],
        [14, 1.3],
      ],
      { dash: [3, 2.5], cap: 'butt', minzoom: 9 },
    ),
  ]);
}

export function roadLayers(palette: MapPalette): LayerSpecification[] {
  const notLink: ExpressionSpecification = ['!', ['coalesce', ['get', 'is_link'], false]];
  // A blurred, wider copy under the bright roads reads as light spilling from them.
  const glow = (
    id: string,
    filter: FilterSpecification,
    width: Stops,
    opacity: number,
    minzoom = 0,
  ): LayerSpecification => ({
    id,
    type: 'line',
    source: BASEMAP_SOURCE,
    'source-layer': 'roads',
    filter,
    minzoom,
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: {
      'line-color': palette.glow ?? palette.roadMajor,
      'line-width': interp(width),
      'line-blur': interp(width.map(([z, w]) => [z, w * 0.75] as [number, number])),
      'line-opacity': opacity,
    },
  });
  const glowLayers: LayerSpecification[] = palette.glow
    ? [
        glow(
          'glow-minor',
          all(kindIn('minor_road'), ['!', detailIn('service')]),
          [
            [12, 1.5],
            [15, 7],
            [17, 18],
          ],
          0.16,
          12,
        ),
        glow(
          'glow-major',
          all(kindIn('major_road'), notLink),
          [
            [8, 2],
            [12, 7],
            [15, 18],
            [17, 40],
          ],
          0.26,
        ),
        glow(
          'glow-highway',
          all(kindIn('highway'), notLink),
          [
            [6, 3],
            [10, 8],
            [13, 14],
            [15, 26],
            [17, 54],
          ],
          0.34,
        ),
      ]
    : [];
  return tag('roads', [
    ...glowLayers,
    line(
      'aeroway',
      'roads',
      kindIn('aeroway'),
      palette.runway,
      [
        [10, 0.8],
        [13, 4],
        [16, 24],
      ],
      { cap: 'butt', minzoom: 10 },
    ),
    line(
      'road-path',
      'roads',
      kindIn('path'),
      palette.roadPath,
      [
        [14, 0.5],
        [17, 1.4],
      ],
      { minzoom: 14, dash: [2, 1.5], cap: 'butt' },
    ),
    line(
      'rail',
      'roads',
      all(kindIn('rail'), ['!', ['has', 'service']]),
      palette.rail,
      [
        [9, 0.5],
        [14, 1.2],
        [17, 2],
      ],
      { minzoom: 9, dash: [5, 2], cap: 'butt' },
    ),
    line(
      'road-service',
      'roads',
      all(kindIn('minor_road'), detailIn('service')),
      palette.roadService,
      [
        [14, 0.5],
        [17, 3],
      ],
      { minzoom: 14 },
    ),
    line(
      'road-minor',
      'roads',
      all(kindIn('minor_road'), ['!', detailIn('service')]),
      palette.roadMinor,
      [
        [11, 0.25],
        [13, 0.7],
        [15, 2.2],
        [17, 7],
      ],
      {
        minzoom: 11,
        opacity: interp(
          [
            [11, 0.4],
            [13, 0.9],
          ],
          1,
        ),
      },
    ),
    line(
      'road-tertiary',
      'roads',
      all(kindIn('major_road'), detailIn('tertiary', 'tertiary_link')),
      palette.roadTertiary,
      [
        [10, 0.35],
        [13, 1.2],
        [15, 3.4],
        [17, 10],
      ],
      { minzoom: 10 },
    ),
    line(
      'road-link',
      'roads',
      all(kindIn('major_road', 'highway'), ['coalesce', ['get', 'is_link'], false]),
      palette.roadMajor,
      [
        [10, 0.4],
        [13, 1.2],
        [15, 3],
        [17, 9],
      ],
      { minzoom: 10 },
    ),
    line(
      'road-secondary',
      'roads',
      all(kindIn('major_road'), detailIn('secondary'), notLink),
      palette.roadMajor,
      [
        [8, 0.4],
        [11, 1],
        [13, 1.9],
        [15, 4.4],
        [17, 13],
      ],
    ),
    line(
      'road-primary',
      'roads',
      all(kindIn('major_road'), detailIn('primary', 'trunk'), notLink),
      palette.roadMajor,
      [
        [7, 0.5],
        [11, 1.4],
        [13, 2.4],
        [15, 5.5],
        [17, 15],
      ],
    ),
    line('road-highway', 'roads', all(kindIn('highway'), notLink), palette.roadHighway, [
      [6, 0.7],
      [10, 1.6],
      [13, 3],
      [15, 6.5],
      [17, 18],
    ]),
  ]);
}

function label(
  id: string,
  sourceLayer: string,
  filter: FilterSpecification,
  color: string,
  halo: string,
  size: Stops,
  options: {
    font?: string[];
    minzoom?: number;
    maxzoom?: number;
    along?: boolean;
    field?: ExpressionSpecification;
    spacing?: number;
    letterSpacing?: number;
    transform?: 'uppercase' | 'none';
    maxWidth?: number;
    padding?: number;
    sortKey?: ExpressionSpecification;
  } = {},
): LayerSpecification {
  return {
    id,
    type: 'symbol',
    source: BASEMAP_SOURCE,
    'source-layer': sourceLayer,
    filter,
    minzoom: options.minzoom ?? 0,
    maxzoom: options.maxzoom ?? 24,
    layout: {
      'text-field': options.field ?? ['get', 'name'],
      'text-font': options.font ?? FONT.regular,
      'text-size': interp(size, 1),
      'text-letter-spacing': options.letterSpacing ?? 0.01,
      'text-transform': options.transform ?? 'none',
      'text-max-width': options.maxWidth ?? 8,
      'text-padding': options.padding ?? 6,
      ...(options.along
        ? {
            'symbol-placement': 'line' as const,
            'symbol-spacing': options.spacing ?? 380,
            'text-max-angle': 28,
          }
        : {}),
      ...(options.sortKey ? { 'symbol-sort-key': options.sortKey } : {}),
    },
    paint: {
      'text-color': color,
      'text-halo-color': halo,
      'text-halo-width': 1.4,
      'text-halo-blur': 0.4,
    },
  };
}

export function labelLayers(palette: MapPalette): LayerSpecification[] {
  const named: ExpressionSpecification = ['has', 'name'];
  return tag('place-names', [
    label(
      'label-stream',
      'water',
      all(isLine, named, kindIn('stream', 'canal', 'river')),
      palette.labelWater,
      palette.halo,
      [
        [12, 10.5],
        [16, 13],
      ],
      { font: FONT.italic, along: true, minzoom: 12, spacing: 420, letterSpacing: 0.06 },
    ),
    label(
      'label-water-area',
      'water',
      all(['==', ['geometry-type'], 'Point'], named),
      palette.labelWater,
      palette.halo,
      [
        [11, 10.5],
        [16, 13],
      ],
      { font: FONT.italic, minzoom: 11, letterSpacing: 0.04 },
    ),
    label(
      'label-road-minor',
      'roads',
      all(named, kindIn('minor_road'), ['!', detailIn('service')]),
      palette.labelRoad,
      palette.halo,
      [
        [15, 10],
        [17, 12],
      ],
      { along: true, minzoom: 15, spacing: 300 },
    ),
    label(
      'label-road-major',
      'roads',
      all(named, kindIn('major_road')),
      palette.labelRoad,
      palette.halo,
      [
        [12, 10],
        [15, 12],
        [17, 13.5],
      ],
      { font: FONT.medium, along: true, minzoom: 12.5 },
    ),
    label(
      'label-highway-ref',
      'roads',
      all(['has', 'ref'], kindIn('highway')),
      palette.labelCity,
      palette.halo,
      [
        [9, 9.5],
        [14, 11.5],
      ],
      {
        font: FONT.mono,
        along: true,
        field: ['get', 'ref'],
        minzoom: 9,
        spacing: 520,
        letterSpacing: 0.02,
      },
    ),
    label(
      'label-park',
      'pois',
      all(named, kindIn('park', 'nature_reserve', 'national_park', 'forest', 'golf_course')),
      palette.labelPark,
      palette.halo,
      [
        [11, 10.5],
        [15, 12.5],
      ],
      { font: FONT.italic, minzoom: 11, maxWidth: 7, padding: 10 },
    ),
    label(
      'label-neighbourhood',
      'places',
      all(named, kindIn('neighbourhood', 'macrohood')),
      palette.labelPlace,
      palette.halo,
      [
        [13, 10.5],
        [16, 12.5],
      ],
      { minzoom: 13, letterSpacing: 0.08, padding: 12 },
    ),
    label(
      'label-hamlet',
      'places',
      all(
        named,
        kindIn('locality'),
        detailIn('hamlet', 'locality', 'isolated_dwelling', 'farm', 'allotments'),
      ),
      palette.labelPlace,
      palette.halo,
      [
        [11, 10.5],
        [15, 12.5],
      ],
      { minzoom: 11.5, padding: 10 },
    ),
    label(
      'label-town',
      'places',
      all(named, kindIn('locality'), detailIn('town', 'village')),
      palette.labelPlace,
      palette.halo,
      [
        [8, 10.5],
        [12, 13],
        [15, 15],
      ],
      { font: FONT.medium, minzoom: 8, sortKey: ['-', 0, ['coalesce', ['get', 'population'], 0]] },
    ),
    label(
      'label-city',
      'places',
      all(named, kindIn('locality'), detailIn('city')),
      palette.labelCity,
      palette.halo,
      [
        [6, 12],
        [10, 15],
        [13, 19],
      ],
      { font: FONT.semibold, letterSpacing: 0.04, maxzoom: 14.5 },
    ),
  ]);
}
