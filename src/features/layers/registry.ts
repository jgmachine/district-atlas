/**
 * Layer registry: the lightweight definition every map layer the user can toggle
 * goes through. Rendering lives in features/map; this file only describes layers.
 *
 * To add a layer: add a definition here, give its style layers the matching
 * `atlas:layer` metadata in features/map, and (if it has new data) add the source
 * to the data pipeline. See docs/architecture/layers.md.
 */
export type LayerGroup = 'District' | 'Geography';

export type LayerId =
  | 'district-boundary'
  | 'site-labels'
  | 'enrollment'
  | 'logos'
  | 'roads'
  | 'green-water'
  | 'buildings'
  | 'city-limits'
  | 'terrain'
  | 'elevation'
  | 'place-names';

export type LayerDefinition = {
  id: LayerId;
  name: string;
  group: LayerGroup;
  description: string;
  geometry: 'polygon' | 'line' | 'point' | 'label' | 'raster';
  /** Where the data comes from, for the About panel and printed attribution. */
  source: string;
  defaultVisible: boolean;
  /** Zoom range in which the layer draws anything. */
  zoom?: [min: number, max: number];
  /**
   * Access needed to see the layer. Everything in the first release is public.
   * A non-public layer must be authorised on a server before its data is sent;
   * hiding it in the UI is not access control.
   */
  access: 'public';
};

export const LAYERS: LayerDefinition[] = [
  {
    id: 'district-boundary',
    name: 'District boundary',
    group: 'District',
    description: 'CDE service-area boundary, with the area outside it dimmed',
    geometry: 'polygon',
    source: 'California Department of Education',
    defaultVisible: true,
    access: 'public',
  },
  {
    id: 'site-labels',
    name: 'Site names',
    group: 'District',
    description: 'Names beside site markers',
    geometry: 'label',
    source: 'District Atlas site data',
    defaultVisible: true,
    access: 'public',
  },
  {
    id: 'logos',
    name: 'School logos',
    group: 'District',
    description: 'Each site that has a logo wears it as a badge',
    geometry: 'point',
    source: "Each school's own website",
    defaultVisible: true,
    access: 'public',
  },
  {
    id: 'enrollment',
    name: 'Enrollment',
    group: 'District',
    description: 'A circle behind each school, sized by its enrollment',
    geometry: 'point',
    source: 'California Department of Education (Census Day enrollment)',
    defaultVisible: false,
    access: 'public',
  },
  {
    id: 'roads',
    name: 'Roads',
    group: 'Geography',
    description: 'Highways, streets, paths and rail',
    geometry: 'line',
    source: 'OpenStreetMap',
    defaultVisible: true,
    access: 'public',
  },
  {
    id: 'green-water',
    name: 'Parks and water',
    group: 'Geography',
    description: 'Parks, woodland, creeks, rivers and lakes',
    geometry: 'polygon',
    source: 'OpenStreetMap',
    defaultVisible: true,
    access: 'public',
  },
  {
    id: 'place-names',
    name: 'Place and street names',
    group: 'Geography',
    description: 'Towns, neighbourhoods, streets, creeks and parks',
    geometry: 'label',
    source: 'OpenStreetMap',
    defaultVisible: true,
    access: 'public',
  },
  {
    id: 'buildings',
    name: 'Buildings',
    group: 'Geography',
    description: 'Building footprints when zoomed in',
    geometry: 'polygon',
    source: 'OpenStreetMap',
    defaultVisible: true,
    zoom: [14, 24],
    access: 'public',
  },
  {
    id: 'city-limits',
    name: 'City and county lines',
    group: 'Geography',
    description: 'City limits and the county line',
    geometry: 'line',
    source: 'OpenStreetMap',
    defaultVisible: false,
    access: 'public',
  },
  {
    id: 'terrain',
    name: 'Terrain shading',
    group: 'Geography',
    description: 'Shaded relief of the foothills',
    geometry: 'raster',
    source: 'Mapterhorn',
    defaultVisible: false,
    access: 'public',
  },
  {
    id: 'elevation',
    name: 'Elevation tint',
    group: 'Geography',
    description: 'Colours the land by height, from the valley floor up into the foothills',
    geometry: 'raster',
    source: 'Mapterhorn',
    defaultVisible: false,
    access: 'public',
  },
];

export const DEFAULT_LAYER_VISIBILITY = Object.fromEntries(
  LAYERS.map((layer) => [layer.id, layer.defaultVisible]),
) as Record<LayerId, boolean>;
