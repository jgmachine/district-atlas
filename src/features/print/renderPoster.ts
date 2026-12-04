/**
 * The print renderer: a pure function from (spec, data, tiles, fonts) to an SVG
 * document sized in real points. It is deliberately independent of MapLibre and
 * of the DOM, so the same code runs in the browser (Print Studio) and in Node
 * (scripts/print/export-poster.ts), and can be unit-tested.
 *
 * Composition, drawing-sheet style: a neatline with index-grid letters around the
 * map, and a title block (strip along the bottom in portrait, column on the right
 * in landscape) holding title, legend, site index, district inset, scale and sources.
 *
 * See docs/decisions/0006-print-rendering.md for why this is not a screenshot of
 * the interactive map.
 */
import {
  CATEGORY_DEFINITIONS,
  SITE_CATEGORIES,
  categoryRank,
  type SiteCategory,
} from '@/domain/categories';
import { isMapped, type MappedSite, type Program, type Site } from '@/domain/site';
import { imperialScaleBar, metricScaleBar, representativeFraction } from '@/features/map/scale';
import { getTheme } from '@/features/themes/themes';
import type { MapPalette, Theme } from '@/features/themes/types';
import {
  bboxOfPoints,
  expandBbox,
  formatDegMin,
  polygons,
  type Bbox,
  type LngLat,
  type PolygonalGeometry,
} from '@/lib/geo';
import {
  CollisionIndex,
  clipPolyline,
  labelCircles,
  placeAlongLine,
  placeSiteLabels,
  type SiteLabelPlacement,
} from './labeling';
import { pageSize, type PosterSpec } from './posterSpec';
import { fitProjection, type MapProjection, type Rect } from './projection';
import { loadTileFeatures, type TileFeature, type TileSource } from './tileData';
import { Typesetter, type FontBuffers, type TextOptions } from './typesetter';
import { district } from '@/integrations/district';

export type PosterData = {
  sites: Site[];
  programs: Program[];
  boundary: { bbox: Bbox; geometry: PolygonalGeometry; properties: { schoolYear: string } };
  snapshotDate: string;
  osmDataDate: string | null;
};

export type PosterInfo = {
  widthIn: number;
  heightIn: number;
  scaleDenominator: number;
  mapBbox: Bbox;
  tileZoom: number;
  tilesRead: number;
  sitesDrawn: number;
  sitesWithLeader: number;
  streetLabels: number;
  warnings: string[];
};

export type PosterResult = { svg: string; widthPt: number; heightPt: number; info: PosterInfo };

const REFERENCE_SHORT_SIDE_PT = 36 * 72;

const n = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? '0' : String(rounded);
};
const esc = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/* ------------------------------ geometry to path data ------------------------------ */

/** Collects path data and flushes it in moderately sized <path> elements. */
class PathBucket {
  private chunks: string[] = [];
  private current: string[] = [];
  private size = 0;
  add(d: string): void {
    if (!d) return;
    this.current.push(d);
    this.size += d.length;
    if (this.size > 48_000) this.flush();
  }
  private flush(): void {
    if (this.current.length > 0) this.chunks.push(this.current.join(''));
    this.current = [];
    this.size = 0;
  }
  elements(attributes: string): string {
    this.flush();
    return this.chunks.map((d) => `<path d="${d}" ${attributes}/>`).join('');
  }
  get empty(): boolean {
    return this.chunks.length === 0 && this.current.length === 0;
  }
}

function partPath(
  part: Float64Array,
  projection: MapProjection,
  cull: Rect,
  close: boolean,
  minStep: number,
): string {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const points: number[] = [];
  let lastX = NaN;
  let lastY = NaN;
  const count = part.length / 2;
  for (let i = 0; i < count; i += 1) {
    const [x, y] = projection.projectWorld(part[i * 2]!, part[i * 2 + 1]!);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (i > 0 && i < count - 1 && Math.abs(x - lastX) < minStep && Math.abs(y - lastY) < minStep)
      continue;
    points.push(x, y);
    lastX = x;
    lastY = y;
  }
  if (
    points.length < 4 ||
    maxX < cull.x ||
    minX > cull.x + cull.width ||
    maxY < cull.y ||
    minY > cull.y + cull.height
  )
    return '';
  let d = `M${n(points[0]!)} ${n(points[1]!)}`;
  for (let i = 2; i < points.length; i += 2) d += `L${n(points[i]!)} ${n(points[i + 1]!)}`;
  return close ? `${d}Z` : d;
}

function ringPath(ring: number[][], projection: MapProjection): string {
  let d = '';
  ring.forEach((position, i) => {
    const [x, y] = projection.project(position as LngLat);
    d += `${i === 0 ? 'M' : 'L'}${n(x)} ${n(y)}`;
  });
  return `${d}Z`;
}

const rectPath = (r: Rect) =>
  `M${n(r.x)} ${n(r.y)}H${n(r.x + r.width)}V${n(r.y + r.height)}H${n(r.x)}Z`;

/* ------------------------------ basemap drawing ------------------------------ */

const PARK_KINDS = new Set([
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
]);
const WOOD_KINDS = new Set(['wood', 'forest', 'scrub', 'wetland']);
const FARM_KINDS = new Set(['farmland', 'orchard', 'farmyard', 'meadow', 'grass']);
const URBAN_KINDS = new Set(['residential', 'commercial', 'neighbourhood']);
const INDUSTRIAL_KINDS = new Set(['industrial', 'railway', 'aerodrome']);
const CAMPUS_KINDS = new Set(['school', 'university', 'college', 'kindergarten', 'hospital']);

type BasemapOptions = {
  detail: 'full' | 'overview';
  lineScale: number;
  buildings: boolean;
  cityLimits: boolean;
};

function drawBasemap(
  features: Map<string, TileFeature[]>,
  buildingFeatures: TileFeature[],
  projection: MapProjection,
  palette: MapPalette,
  options: BasemapOptions,
): string {
  const cull = projection.frame;
  const k = options.lineScale;
  const step = 0.18;
  const out: string[] = [];
  const fills: [Set<string>, string, string][] = [
    [FARM_KINDS, palette.farmland, 'farmland'],
    [URBAN_KINDS, palette.urban, 'urban'],
    [INDUSTRIAL_KINDS, palette.industrial, 'industrial'],
    [CAMPUS_KINDS, palette.campus, 'campus'],
    [WOOD_KINDS, palette.wood, 'wood'],
    [PARK_KINDS, palette.park, 'park'],
  ];
  const landuse = features.get('landuse') ?? [];
  for (const [kinds, color, id] of fills) {
    if (options.detail === 'overview' && (id === 'industrial' || id === 'campus')) continue;
    const bucket = new PathBucket();
    for (const feature of landuse) {
      if (feature.type !== 3 || !kinds.has(feature.kind)) continue;
      bucket.add(
        feature.parts.map((part) => partPath(part, projection, cull, true, step)).join(''),
      );
    }
    if (!bucket.empty) out.push(`<g id="land-${id}">${bucket.elements(`fill="${color}"`)}</g>`);
  }

  const water = features.get('water') ?? [];
  const waterLines: [string[], number, string][] = [
    [['stream', 'ditch', 'drain'], 0.7, 'streams'],
    [['canal'], 0.9, 'canals'],
    [['river'], 1.7, 'rivers'],
  ];
  for (const [kinds, width, id] of waterLines) {
    if (options.detail === 'overview' && id === 'streams') continue;
    const bucket = new PathBucket();
    for (const feature of water) {
      if (feature.type !== 2 || !kinds.includes(feature.kind)) continue;
      bucket.add(
        feature.parts.map((part) => partPath(part, projection, cull, false, step)).join(''),
      );
    }
    if (!bucket.empty)
      out.push(
        `<g id="water-${id}">${bucket.elements(`fill="none" stroke="${palette.waterLine}" stroke-width="${n(width * k)}" stroke-linecap="round" stroke-linejoin="round"`)}</g>`,
      );
  }
  const waterArea = new PathBucket();
  for (const feature of water) {
    if (feature.type === 3)
      waterArea.add(
        feature.parts.map((part) => partPath(part, projection, cull, true, step)).join(''),
      );
  }
  if (!waterArea.empty)
    out.push(`<g id="water-area">${waterArea.elements(`fill="${palette.water}"`)}</g>`);

  if (palette.wireframe) out.push(drawGrid(projection, palette.wireframe.grid, k));

  if (options.buildings && buildingFeatures.length > 0) {
    const bucket = new PathBucket();
    for (const feature of buildingFeatures) {
      if (feature.type !== 3 || feature.kind !== 'building') continue;
      bucket.add(
        feature.parts.map((part) => partPath(part, projection, cull, true, 0.08)).join(''),
      );
    }
    if (!bucket.empty)
      out.push(
        `<g id="buildings">${bucket.elements(
          palette.wireframe
            ? `fill="${palette.building}" fill-opacity="0.55" stroke="${palette.wireframe.line}" stroke-width="${n(0.32 * k)}" stroke-linejoin="round"`
            : `fill="${palette.building}"`,
        )}</g>`,
      );
  }

  if (options.cityLimits) {
    const bucket = new PathBucket();
    for (const feature of features.get('boundaries') ?? []) {
      if (feature.kind !== 'locality' && feature.kind !== 'county') continue;
      bucket.add(
        feature.parts.map((part) => partPath(part, projection, cull, false, step)).join(''),
      );
    }
    if (!bucket.empty)
      out.push(
        `<g id="city-and-county-lines">${bucket.elements(`fill="none" stroke="${palette.cityLimit}" stroke-width="${n(0.9 * k)}" stroke-dasharray="${n(4 * k)} ${n(3 * k)}"`)}</g>`,
      );
  }

  type RoadClass = {
    id: string;
    test: (f: TileFeature) => boolean;
    width: number;
    color: string;
    dash?: string;
    cap?: string;
  };
  const full = options.detail === 'full';
  const classes: RoadClass[] = [
    {
      id: 'runways',
      test: (f) => f.kind === 'aeroway',
      width: 5,
      color: palette.runway,
      cap: 'butt',
    },
    {
      id: 'rail',
      test: (f) => f.kind === 'rail',
      width: 0.9,
      color: palette.rail,
      dash: `${n(5 * k)} ${n(2.5 * k)}`,
      cap: 'butt',
    },
    ...(full
      ? [
          {
            id: 'service-roads',
            test: (f: TileFeature) => f.kind === 'minor_road' && f.detail === 'service',
            width: 0.42,
            color: palette.roadService,
          },
        ]
      : []),
    ...(full
      ? [
          {
            id: 'local-streets',
            test: (f: TileFeature) => f.kind === 'minor_road' && f.detail !== 'service',
            width: 0.95,
            color: palette.roadMinor,
          },
        ]
      : []),
    {
      id: 'collector-roads',
      test: (f) => f.kind === 'major_road' && f.detail.startsWith('tertiary'),
      width: full ? 1.9 : 0.6,
      color: palette.roadTertiary,
    },
    {
      id: 'ramps',
      test: (f) =>
        (f.kind === 'major_road' || f.kind === 'highway') &&
        f.isLink &&
        !f.detail.startsWith('tertiary'),
      width: full ? 1.7 : 0.6,
      color: palette.roadMajor,
    },
    {
      id: 'secondary-roads',
      test: (f) => f.kind === 'major_road' && f.detail === 'secondary' && !f.isLink,
      width: full ? 2.8 : 0.9,
      color: palette.roadMajor,
    },
    {
      id: 'primary-roads',
      test: (f) =>
        f.kind === 'major_road' && (f.detail === 'primary' || f.detail === 'trunk') && !f.isLink,
      width: full ? 3.7 : 1.2,
      color: palette.roadMajor,
    },
    {
      id: 'highways',
      test: (f) => f.kind === 'highway' && !f.isLink,
      width: full ? 4.8 : 1.9,
      color: palette.roadHighway,
    },
  ];
  const buckets = classes.map(() => new PathBucket());
  for (const feature of features.get('roads') ?? []) {
    if (feature.type !== 2) continue;
    const index = classes.findIndex((c) => c.test(feature));
    if (index >= 0)
      buckets[index]!.add(
        feature.parts.map((part) => partPath(part, projection, cull, false, step)).join(''),
      );
  }
  // "City lights": light spilling from the streets, built from wide translucent strokes
  // so the poster stays pure vector (no blur filters, which printers rasterise).
  if (palette.glow) {
    const glowing = new Set(['collector-roads', 'secondary-roads', 'primary-roads', 'highways']);
    const halo: string[] = [];
    classes.forEach((roadClass, index) => {
      const bucket = buckets[index]!;
      const major = glowing.has(roadClass.id);
      if (bucket.empty || !(major || roadClass.id === 'local-streets')) return;
      const spreads: [number, number][] = major
        ? [
            [7, 0.05],
            [4.2, 0.08],
            [2.3, 0.13],
          ]
        : [[3.2, 0.1]];
      for (const [spread, opacity] of spreads)
        halo.push(
          bucket.elements(
            `fill="none" stroke="${palette.glow}" stroke-opacity="${opacity}" stroke-width="${n(roadClass.width * k * spread)}" stroke-linecap="round" stroke-linejoin="round"`,
          ),
        );
    });
    if (halo.length > 0) out.push(`<g id="street-glow">${halo.join('')}</g>`);
  }
  classes.forEach((roadClass, index) => {
    const bucket = buckets[index]!;
    if (bucket.empty) return;
    out.push(
      `<g id="${roadClass.id}">${bucket.elements(
        `fill="none" stroke="${roadClass.color}" stroke-width="${n(roadClass.width * k)}" stroke-linecap="${roadClass.cap ?? 'round'}" stroke-linejoin="round"${roadClass.dash ? ` stroke-dasharray="${roadClass.dash}"` : ''}`,
      )}</g>`,
    );
  });
  return out.join('');
}

/** Kilometre-scale grid for wireframe themes: the same lines the interactive map draws. */
function drawGrid(projection: MapProjection, color: string, lineScale: number): string {
  const { frame } = projection;
  const [west, south, east, north] = projection.bbox;
  const stepLng = 0.0125;
  const stepLat = 0.01;
  // On small-scale maps (the whole district) only every fifth line is drawn.
  const sparse = (east - west) / stepLng > 90;
  const minor: string[] = [];
  const major: string[] = [];
  for (let i = Math.ceil(west / stepLng); i * stepLng < east; i++) {
    const [x] = projection.project([i * stepLng, north]);
    (i % 5 === 0 ? major : minor).push(`M${n(x)} ${n(frame.y)}V${n(frame.y + frame.height)}`);
  }
  for (let j = Math.ceil(south / stepLat); j * stepLat < north; j++) {
    const [, y] = projection.project([west, j * stepLat]);
    (j % 5 === 0 ? major : minor).push(`M${n(frame.x)} ${n(y)}H${n(frame.x + frame.width)}`);
  }
  const stroke = (d: string[], width: number) =>
    d.length > 0
      ? `<path d="${d.join('')}" fill="none" stroke="${color}" stroke-width="${n(width * lineScale)}"/>`
      : '';
  return `<g id="grid">${sparse ? '' : stroke(minor, 0.45)}${stroke(major, 0.8)}</g>`;
}

function drawDistrict(
  boundary: PolygonalGeometry,
  projection: MapProjection,
  palette: MapPalette,
  lineScale: number,
): string {
  const rings = polygons(boundary)
    .map((polygon) => ringPath(polygon[0] ?? [], projection))
    .join('');
  const frame = projection.frame;
  // Even-odd: frame minus district = everything outside the district.
  const mask = `<path d="${rectPath({ x: frame.x - 2, y: frame.y - 2, width: frame.width + 4, height: frame.height + 4 })}${rings}" fill="${palette.outsideMask}" fill-opacity="${palette.outsideMaskOpacity}" fill-rule="evenodd"/>`;
  const glow = `<path d="${rings}" fill="none" stroke="${palette.boundaryGlow}" stroke-opacity="0.2" stroke-width="${n(9 * lineScale)}" stroke-linejoin="round"/>`;
  const line = `<path d="${rings}" fill="none" stroke="${palette.boundary}" stroke-width="${n(2.2 * lineScale)}" stroke-dasharray="${n(11 * lineScale)} ${n(5.5 * lineScale)}" stroke-linejoin="round"/>`;
  return `<g id="district-boundary">${mask}${glow}${line}</g>`;
}

/* ------------------------------ the poster ------------------------------ */

export async function renderPoster(
  spec: PosterSpec,
  data: PosterData,
  resources: { tiles: TileSource; fonts: FontBuffers },
): Promise<PosterResult> {
  const theme: Theme = getTheme(spec.themeId);
  const palette = theme.map;
  const type = new Typesetter(resources.fonts);
  const { widthPt: W, heightPt: H, widthIn, heightIn } = pageSize(spec);
  const k = Math.min(W, H) / REFERENCE_SHORT_SIDE_PT; // geometry scale
  const kt = Math.max(k, 0.5); // type never shrinks below half the reference size
  const warnings: string[] = [];
  const ink = theme.ui.text;
  const inkMuted = theme.ui.textMuted;
  const inkFaint = theme.ui.textFaint;
  const rule = theme.ui.lineStrong;
  const svg: string[] = [];

  /* ---------- text helpers ---------- */
  type DrawText = TextOptions & {
    fill?: string;
    halo?: boolean;
    haloWidth?: number;
    rotate?: number;
    opacity?: number;
  };
  const text = (raw: string, x: number, y: number, options: DrawText): string => {
    const prepared = type.prepare(raw, options.font);
    if (!prepared) return '';
    const { d } = type.outline(prepared, x, y, options);
    const fill = `<path d="${d}" fill="${options.fill ?? ink}"${options.opacity !== undefined ? ` fill-opacity="${options.opacity}"` : ''}/>`;
    const halo = options.halo
      ? `<path d="${d}" fill="none" stroke="${palette.halo}" stroke-width="${n(options.haloWidth ?? options.size * 0.26)}" stroke-linejoin="round" stroke-opacity="0.92"/>`
      : '';
    return options.rotate
      ? `<g transform="rotate(${n(options.rotate)} ${n(x)} ${n(y)})">${halo}${fill}</g>`
      : halo + fill;
  };
  const wrap = (raw: string, maxWidth: number, options: TextOptions): string[] => {
    const lines: string[] = [];
    let line = '';
    for (const word of raw.split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : word;
      if (line && type.width(candidate, options) > maxWidth) {
        lines.push(line);
        line = word;
      } else line = candidate;
    }
    if (line) lines.push(line);
    return lines;
  };

  /* ---------- page layout ---------- */
  const margin = Math.max(54 * k, 22);
  const band = Math.max(20 * kt, 10);
  const gap = 14 * k;
  const portrait = H >= W;
  const panelDepth = (portrait ? 500 : 620) * kt;
  const sheet: Rect = { x: margin, y: margin, width: W - margin * 2, height: H - margin * 2 };
  const mapOuter: Rect = portrait
    ? { ...sheet, height: sheet.height - panelDepth - gap }
    : { ...sheet, width: sheet.width - panelDepth - gap };
  const panel: Rect = portrait
    ? { x: sheet.x, y: sheet.y + sheet.height - panelDepth, width: sheet.width, height: panelDepth }
    : {
        x: sheet.x + sheet.width - panelDepth,
        y: sheet.y,
        width: panelDepth,
        height: sheet.height,
      };
  const frame: Rect = {
    x: mapOuter.x + band,
    y: mapOuter.y + band,
    width: mapOuter.width - band * 2,
    height: mapOuter.height - band * 2,
  };

  /* ---------- extent and tiles ---------- */
  const drawn = data.sites.filter(
    (site): site is MappedSite => isMapped(site) && spec.categories[site.category],
  );
  const districtRun = data.sites.filter(
    (site): site is MappedSite => isMapped(site) && site.operator === 'district',
  );
  const sitesBbox =
    bboxOfPoints(
      districtRun.map((site): LngLat => [site.location.longitude, site.location.latitude]),
    ) ?? data.boundary.bbox;
  const targetBbox = spec.extent === 'district' ? data.boundary.bbox : sitesBbox;
  const projection = fitProjection(
    targetBbox,
    frame,
    spec.extent === 'district' ? Math.max(0.03, spec.framing * 0.4) : spec.framing,
  );
  const worldMeters =
    projection.metersPerUnit * (frame.width / (projection.world[2] - projection.world[0]));
  const tileZoom = Math.max(
    9,
    Math.min(14, Math.ceil(Math.log2(worldMeters / (projection.metersPerUnit * 400)))),
  );
  // Line weights follow map scale: lighter when more ground is squeezed onto the sheet.
  const lineScale =
    k * Math.max(0.5, Math.min(1.5, Math.sqrt(5.2 / (projection.metersPerUnit * k))));
  let tilesRead = 0;

  const main = await loadTileFeatures(resources.tiles, projection.world, tileZoom, [
    'landuse',
    'water',
    'roads',
    'boundaries',
  ]);
  tilesRead += main.tiles;
  let buildings: TileFeature[] = [];
  const wantBuildings = spec.show.buildings && projection.metersPerUnit * k < 9;
  if (wantBuildings) {
    const result = await loadTileFeatures(resources.tiles, projection.world, 15, ['buildings']);
    buildings = result.features.get('buildings') ?? [];
    tilesRead += result.tiles;
  }
  const labelZoom = Math.max(9, tileZoom - 1);
  const labelData = await loadTileFeatures(resources.tiles, projection.world, labelZoom, [
    'roads',
    'water',
    'places',
    'pois',
  ]);
  tilesRead += labelData.tiles;

  /* ---------- document ---------- */
  svg.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(widthIn)}in" height="${n(heightIn)}in" viewBox="0 0 ${n(W)} ${n(H)}">`,
    `<title>${esc(`${spec.titleLines.join(' ')} - ${spec.subtitle}`)}</title>`,
    `<desc>${esc(`District Atlas poster, ${widthIn} x ${heightIn} in. Site data snapshot ${data.snapshotDate}. Basemap © OpenStreetMap contributors (ODbL), tiles by Protomaps. Schools and district boundary: California Department of Education.`)}</desc>`,
    `<rect width="${n(W)}" height="${n(H)}" fill="${theme.ui.bg}"/>`,
    `<defs><clipPath id="map-clip"><path d="${rectPath(frame)}"/></clipPath></defs>`,
  );

  /* ---------- main map ---------- */
  svg.push(
    `<g id="map" clip-path="url(#map-clip)">`,
    `<path d="${rectPath(frame)}" fill="${palette.land}"/>`,
  );
  svg.push(
    drawBasemap(main.features, buildings, projection, palette, {
      detail: 'full',
      lineScale,
      buildings: wantBuildings,
      cityLimits: spec.show.cityLimits,
    }),
  );
  svg.push(drawDistrict(data.boundary.geometry, projection, palette, lineScale));

  /* ---------- labels: sites first, then everything else around them ---------- */
  const collisions = new CollisionIndex();
  const markerRadius = 8.6 * kt * spec.markerScale;
  const siteFont: TextOptions = { font: 'cond-medium', size: 17 * kt * spec.labelScale };
  const siteCap = type.capHeight(siteFont);
  const positioned = drawn
    .map((site) => {
      const [x, y] = projection.project([site.location.longitude, site.location.latitude]);
      return { site, x, y };
    })
    .filter(
      ({ x, y }) =>
        x > frame.x && x < frame.x + frame.width && y > frame.y && y < frame.y + frame.height,
    );
  const offSheet = drawn.length - positioned.length;
  if (offSheet > 0)
    warnings.push(
      `${offSheet} selected ${offSheet === 1 ? 'site lies' : 'sites lie'} outside this map extent and ${offSheet === 1 ? 'is' : 'are'} not drawn.`,
    );

  const placements = placeSiteLabels(
    positioned.map(({ site, x, y }) => ({
      id: site.id,
      x,
      y,
      radius: markerRadius,
      width: type.width(type.prepare(site.shortName, siteFont.font) ?? site.shortName, siteFont),
      priority: categoryRank(site.category),
    })),
    frame,
    siteFont.size,
    siteCap,
    collisions,
  );
  const placementById = new Map<string, SiteLabelPlacement>(placements.map((p) => [p.id, p]));
  const crowded = placements.filter((p) => p.crowded).length;
  if (crowded > 0)
    warnings.push(
      `${crowded} site ${crowded === 1 ? 'label overlaps' : 'labels overlap'} a neighbour; try a larger size or a wider framing.`,
    );

  const mapLabels: string[] = [];
  let streetLabels = 0;
  const placedNames: { name: string; x: number; y: number }[] = [];
  const farFromSameName = (name: string, x: number, y: number, distance: number) =>
    !placedNames.some((p) => p.name === name && Math.hypot(p.x - x, p.y - y) < distance);

  const alongLines = (
    features: TileFeature[],
    accept: (f: TileFeature) => boolean,
    label: (f: TileFeature) => string | undefined,
    options: DrawText,
    repeatDistance: number,
    badge = false,
  ) => {
    const candidates: { name: string; points: number[]; length: number }[] = [];
    for (const feature of features) {
      if (feature.type !== 2 || !accept(feature)) continue;
      const name = label(feature);
      if (!name) continue;
      for (const part of feature.parts) {
        const projected: number[] = [];
        for (let i = 0; i < part.length; i += 2)
          projected.push(...projection.projectWorld(part[i]!, part[i + 1]!));
        for (const piece of clipPolyline(projected, {
          x: frame.x + 8,
          y: frame.y + 8,
          width: frame.width - 16,
          height: frame.height - 16,
        })) {
          let length = 0;
          for (let i = 2; i < piece.length; i += 2)
            length += Math.hypot(piece[i]! - piece[i - 2]!, piece[i + 1]! - piece[i - 1]!);
          candidates.push({ name, points: piece, length });
        }
      }
    }
    candidates.sort((a, b) => b.length - a.length);
    for (const candidate of candidates) {
      const prepared = type.prepare(candidate.name, options.font);
      if (!prepared) continue;
      const width = type.width(prepared, options);
      const spot = placeAlongLine(
        candidate.points,
        badge ? width + options.size * 1.2 : width,
        options.size,
      );
      if (!spot || !farFromSameName(candidate.name, spot.x, spot.y, repeatDistance)) continue;
      const circles = labelCircles(
        badge ? { ...spot, angle: 0 } : spot,
        badge ? width + options.size : width,
        options.size,
      );
      if (!collisions.circlesFree(circles)) continue;
      circles.forEach((circle) => collisions.addCircle(circle));
      placedNames.push({ name: candidate.name, x: spot.x, y: spot.y });
      const baseline = spot.y + type.capHeight(options) / 2;
      if (badge) {
        const bw = width + options.size * 0.9;
        const bh = options.size * 1.45;
        mapLabels.push(
          `<rect x="${n(spot.x - bw / 2)}" y="${n(spot.y - bh / 2)}" width="${n(bw)}" height="${n(bh)}" rx="${n(bh * 0.22)}" fill="${palette.land}" stroke="${palette.roadHighway}" stroke-width="${n(0.9 * kt)}"/>`,
          text(prepared, spot.x, baseline, { ...options, anchor: 'middle' }),
        );
      } else {
        mapLabels.push(
          `<g transform="rotate(${n(spot.angle)} ${n(spot.x)} ${n(spot.y)})">${text(prepared, spot.x, baseline, { ...options, anchor: 'middle', halo: true })}</g>`,
        );
        streetLabels += 1;
      }
    }
  };

  const labelRoads = labelData.features.get('roads') ?? [];
  const labelWater = labelData.features.get('water') ?? [];
  alongLines(
    labelRoads,
    (f) => f.kind === 'highway' && !f.isLink,
    (f) => f.ref?.replace(/^[A-Z]+\s+/, ''),
    { font: 'mono', size: 10.5 * kt, fill: palette.labelCity },
    620 * kt,
    true,
  );

  // Place names sit at points; draw the city large and quiet, smaller places smaller.
  const seenPlaces = new Set<string>();
  const placeLabels = (labelData.features.get('places') ?? [])
    .filter((f) => f.type === 1 && f.name)
    .map((f) => ({
      f,
      rank:
        f.detail === 'city'
          ? 0
          : f.detail === 'town' || f.detail === 'village'
            ? 1
            : f.kind === 'neighbourhood'
              ? 3
              : 2,
    }))
    .sort((a, b) => a.rank - b.rank);
  for (const { f, rank } of placeLabels) {
    if (seenPlaces.has(f.name!)) continue;
    const [x, y] = projection.projectWorld(f.parts[0]![0]!, f.parts[0]![1]!);
    if (
      x < frame.x + 30 ||
      x > frame.x + frame.width - 30 ||
      y < frame.y + 20 ||
      y > frame.y + frame.height - 20
    )
      continue;
    const options: DrawText =
      rank === 0
        ? {
            font: 'cond-semibold',
            size: 30 * kt,
            tracking: 0.16,
            fill: palette.labelCity,
            opacity: 0.82,
          }
        : rank === 1
          ? { font: 'cond-medium', size: 15 * kt, tracking: 0.08, fill: palette.labelPlace }
          : { font: 'cond-regular', size: 11.5 * kt, tracking: 0.1, fill: palette.labelPlace };
    const prepared = type.prepare(f.name!, options.font);
    if (!prepared) continue;
    const width = type.width(prepared, options);
    const circles = labelCircles({ x, y, angle: 0 }, width, options.size);
    if (!collisions.circlesFree(circles)) continue;
    circles.forEach((circle) => collisions.addCircle(circle));
    seenPlaces.add(f.name!);
    mapLabels.push(
      text(prepared, x, y + type.capHeight(options) / 2, {
        ...options,
        anchor: 'middle',
        halo: true,
      }),
    );
  }

  if (spec.show.streetNames) {
    alongLines(
      labelWater,
      (f) => f.kind === 'river' || f.kind === 'stream' || f.kind === 'canal',
      (f) => f.name,
      { font: 'cond-italic', size: 10.5 * kt, tracking: 0.06, fill: palette.labelWater },
      700 * kt,
    );
    alongLines(
      labelRoads,
      (f) => f.kind === 'major_road' && !f.isLink,
      (f) => f.name,
      { font: 'cond-medium', size: 9.5 * kt, tracking: 0.02, fill: palette.labelRoad },
      520 * kt,
    );
    const seenParks = new Set<string>();
    for (const f of labelData.features.get('pois') ?? []) {
      if (
        f.type !== 1 ||
        !f.name ||
        seenParks.has(f.name) ||
        !['park', 'nature_reserve', 'golf_course', 'forest'].includes(f.kind)
      )
        continue;
      const [x, y] = projection.projectWorld(f.parts[0]![0]!, f.parts[0]![1]!);
      if (
        x < frame.x + 40 ||
        x > frame.x + frame.width - 40 ||
        y < frame.y + 20 ||
        y > frame.y + frame.height - 20
      )
        continue;
      const options: DrawText = {
        font: 'cond-italic',
        size: 10.5 * kt,
        tracking: 0.04,
        fill: palette.labelPark,
      };
      const prepared = type.prepare(f.name, options.font);
      if (!prepared) continue;
      const circles = labelCircles({ x, y, angle: 0 }, type.width(prepared, options), options.size);
      if (!collisions.circlesFree(circles)) continue;
      circles.forEach((circle) => collisions.addCircle(circle));
      seenParks.add(f.name);
      mapLabels.push(
        text(prepared, x, y + type.capHeight(options) / 2, {
          ...options,
          anchor: 'middle',
          halo: true,
        }),
      );
    }
    if (projection.metersPerUnit * k < 7) {
      alongLines(
        labelRoads,
        (f) => f.kind === 'minor_road' && f.detail !== 'service',
        (f) => f.name,
        {
          font: 'cond-regular',
          size: 6.6 * kt,
          tracking: 0.02,
          fill: palette.labelRoad,
          opacity: 0.9,
        },
        420 * kt,
      );
    }
  }
  svg.push(`<g id="map-labels">${mapLabels.join('')}</g>`);

  /* ---------- site markers and labels ---------- */
  const marker = (category: SiteCategory, x: number, y: number, r: number): string => {
    const definition = CATEGORY_DEFINITIONS[category];
    const color = theme.category[definition.colorToken];
    const stroke = Math.max(1.1, r * 0.2);
    if (definition.shape === 'square')
      return `<rect x="${n(x - r * 0.86)}" y="${n(y - r * 0.86)}" width="${n(r * 1.72)}" height="${n(r * 1.72)}" rx="${n(r * 0.16)}" fill="${color}" stroke="${theme.marker.outline}" stroke-width="${n(stroke)}"/>`;
    if (definition.shape === 'ring')
      return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r * 0.82)}" fill="${palette.land}" stroke="${color}" stroke-width="${n(stroke * 1.2)}"/>`;
    return `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r)}" fill="${color}" stroke="${theme.marker.outline}" stroke-width="${n(stroke)}"/>`;
  };
  const siteLayer: string[] = [];
  let sitesWithLeader = 0;
  for (const { site } of positioned) {
    const placement = placementById.get(site.id);
    if (placement?.leader) {
      sitesWithLeader += 1;
      const [x0, y0, x1, y1] = placement.leader;
      siteLayer.push(
        `<path d="M${n(x0)} ${n(y0)}L${n(x1)} ${n(y1)}" stroke="${theme.marker.label}" stroke-opacity="0.75" stroke-width="${n(0.8 * kt)}" fill="none"/>`,
      );
    }
  }
  for (const { site, x, y } of positioned)
    siteLayer.push(marker(site.category, x, y, markerRadius));
  for (const { site } of positioned) {
    const placement = placementById.get(site.id);
    if (placement)
      siteLayer.push(
        text(site.shortName, placement.textX, placement.textY, {
          ...siteFont,
          fill: theme.marker.label,
          halo: true,
          haloWidth: siteFont.size * 0.3,
        }),
      );
  }
  svg.push(`<g id="sites">${siteLayer.join('')}</g>`, `</g>`);

  /* ---------- neatline and index grid ---------- */
  const columns = Math.max(3, Math.round(frame.width / (410 * kt)));
  const rows = Math.max(3, Math.round(frame.height / (410 * kt)));
  const columnLetter = (i: number) => String.fromCharCode(65 + i);
  const gridRef = (x: number, y: number) =>
    `${columnLetter(Math.min(columns - 1, Math.max(0, Math.floor(((x - frame.x) / frame.width) * columns))))}${Math.min(rows, Math.max(1, Math.floor(((y - frame.y) / frame.height) * rows) + 1))}`;
  const border: string[] = [
    `<path d="${rectPath(mapOuter)}" fill="none" stroke="${rule}" stroke-width="${n(1.4 * k)}"/>`,
    `<path d="${rectPath(frame)}" fill="none" stroke="${rule}" stroke-width="${n(0.8 * k)}"/>`,
  ];
  const refFont: TextOptions = { font: 'mono', size: Math.min(band * 0.52, 11 * kt) };
  const refCap = type.capHeight(refFont);
  for (let c = 0; c < columns; c += 1) {
    const x0 = frame.x + (frame.width / columns) * c;
    const cx = x0 + frame.width / columns / 2;
    if (c > 0)
      border.push(
        `<path d="M${n(x0)} ${n(mapOuter.y)}V${n(frame.y)}M${n(x0)} ${n(frame.y + frame.height)}V${n(mapOuter.y + mapOuter.height)}" stroke="${rule}" stroke-width="${n(0.8 * k)}"/>`,
      );
    border.push(
      text(columnLetter(c), cx, mapOuter.y + band / 2 + refCap / 2, {
        ...refFont,
        anchor: 'middle',
        fill: inkMuted,
      }),
    );
    border.push(
      text(columnLetter(c), cx, frame.y + frame.height + band / 2 + refCap / 2, {
        ...refFont,
        anchor: 'middle',
        fill: inkMuted,
      }),
    );
  }
  for (let r = 0; r < rows; r += 1) {
    const y0 = frame.y + (frame.height / rows) * r;
    const cy = y0 + frame.height / rows / 2;
    if (r > 0)
      border.push(
        `<path d="M${n(mapOuter.x)} ${n(y0)}H${n(frame.x)}M${n(frame.x + frame.width)} ${n(y0)}H${n(mapOuter.x + mapOuter.width)}" stroke="${rule}" stroke-width="${n(0.8 * k)}"/>`,
      );
    border.push(
      text(String(r + 1), mapOuter.x + band / 2, cy + refCap / 2, {
        ...refFont,
        anchor: 'middle',
        fill: inkMuted,
      }),
    );
    border.push(
      text(String(r + 1), frame.x + frame.width + band / 2, cy + refCap / 2, {
        ...refFont,
        anchor: 'middle',
        fill: inkMuted,
      }),
    );
  }
  // Corner coordinates tie the sheet to the ground.
  const cornerFont: TextOptions = { font: 'mono', size: 7.6 * kt };
  const [west, south, east, north] = projection.bbox;
  const cornerPad = 7 * kt;
  border.push(
    text(
      `${formatDegMin(north, 'lat')} ${formatDegMin(west, 'lng')}`,
      frame.x + cornerPad,
      frame.y + cornerPad + type.capHeight(cornerFont),
      { ...cornerFont, fill: inkMuted, halo: true },
    ),
    text(
      `${formatDegMin(south, 'lat')} ${formatDegMin(east, 'lng')}`,
      frame.x + frame.width - cornerPad,
      frame.y + frame.height - cornerPad,
      { ...cornerFont, anchor: 'end', fill: inkMuted, halo: true },
    ),
  );
  svg.push(`<g id="neatline">${border.join('')}</g>`);

  /* ---------- title block ---------- */
  const pad = 26 * kt;
  const heading: TextOptions = { font: 'cond-medium', size: 14 * kt };
  const body: TextOptions = { font: 'sans-regular', size: 10.5 * kt };
  const leading = 15.5 * kt;
  const block: string[] = [
    `<path d="${rectPath(panel)}" fill="${theme.ui.surface}" stroke="${rule}" stroke-width="${n(1.4 * k)}"/>`,
  ];
  const divider = (x0: number, y0: number, x1: number, y1: number) =>
    block.push(
      `<path d="M${n(x0)} ${n(y0)}L${n(x1)} ${n(y1)}" stroke="${rule}" stroke-width="${n(0.8 * k)}"/>`,
    );

  const counts = new Map<SiteCategory, number>();
  for (const { site } of positioned)
    counts.set(site.category, (counts.get(site.category) ?? 0) + 1);
  const legendCategories = SITE_CATEGORIES.filter((category) => counts.has(category));
  const scaleDenominator = representativeFraction(projection.metersPerUnit);
  const roundedScale = Math.round(scaleDenominator / 100) * 100;

  const drawTitle = (r: Rect) => {
    const maxWidth = r.width - pad * 2;
    let size = 66 * kt;
    const titleOptions = (s: number): TextOptions => ({
      font: 'cond-semibold',
      size: s,
      tracking: 0.03,
    });
    const lines = spec.titleLines.map((line) => line.toUpperCase()).filter(Boolean);
    while (
      size > 18 * kt &&
      lines.some(
        (line) =>
          type.width(type.prepare(line, 'cond-semibold') ?? line, titleOptions(size)) > maxWidth,
      )
    )
      size *= 0.96;
    let baseline = r.y + pad + type.capHeight(titleOptions(size)) - size * 1.04;
    for (const line of lines) {
      baseline += size * 1.04;
      block.push(text(line, r.x + pad, baseline, { ...titleOptions(size), fill: ink }));
    }
    const sub: TextOptions = {
      font: 'cond-medium',
      size: Math.min(19 * kt, size * 0.34),
      tracking: 0.09,
    };
    block.push(
      text(spec.subtitle.toUpperCase(), r.x + pad, baseline + sub.size * 2.1, {
        ...sub,
        fill: theme.ui.accent,
      }),
    );
    const meta = [
      `${positioned.length} sites shown. Site data as of ${data.snapshotDate}.`,
      `Boundary: CDE school district areas, ${data.boundary.properties.schoolYear}.`,
    ];
    let my = r.y + r.height - pad - (meta.length - 1) * leading;
    for (const line of meta) {
      block.push(text(line, r.x + pad, my, { ...body, fill: inkMuted }));
      my += leading;
    }
  };

  const drawLegend = (r: Rect) => {
    let y = r.y + pad + type.capHeight(heading);
    block.push(text('Sites', r.x + pad, y, { ...heading, fill: inkMuted }));
    y += leading * 1.5;
    const mr = 5.6 * kt;
    for (const category of legendCategories) {
      block.push(marker(category, r.x + pad + mr, y - type.capHeight(body) / 2, mr));
      block.push(
        text(CATEGORY_DEFINITIONS[category].label, r.x + pad + mr * 2 + 9 * kt, y, {
          ...body,
          fill: ink,
        }),
      );
      block.push(
        text(String(counts.get(category)), r.x + r.width - pad, y, {
          font: 'mono',
          size: body.size * 0.92,
          anchor: 'end',
          fill: inkFaint,
        }),
      );
      y += leading * 1.12;
    }
    y += leading * 0.9;
    block.push(text('Map', r.x + pad, y, { ...heading, fill: inkMuted }));
    y += leading * 1.5;
    const sw = 30 * kt;
    const lineRow = (label: string, draw: (x0: number, x1: number, cy: number) => string) => {
      if (y > r.y + r.height - pad) return;
      block.push(draw(r.x + pad, r.x + pad + sw, y - type.capHeight(body) / 2));
      block.push(text(label, r.x + pad + sw + 10 * kt, y, { ...body, fill: ink }));
      y += leading * 1.12;
    };
    const stroke =
      (color: string, width: number, dash?: string) => (x0: number, x1: number, cy: number) =>
        `<path d="M${n(x0)} ${n(cy)}H${n(x1)}" stroke="${color}" stroke-width="${n(width)}" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
    lineRow('District boundary', stroke(palette.boundary, 2 * kt, `${n(7 * kt)} ${n(3.5 * kt)}`));
    lineRow('Highway', stroke(palette.roadHighway, 4.2 * kt));
    lineRow('Major road', stroke(palette.roadMajor, 2.6 * kt));
    lineRow('Local street', stroke(palette.roadMinor, 1.1 * kt));
    lineRow('Creek, river or canal', stroke(palette.waterLine, 1.5 * kt));
    lineRow(
      'Park or open space',
      (x0, x1, cy) =>
        `<rect x="${n(x0)}" y="${n(cy - 5 * kt)}" width="${n(x1 - x0)}" height="${n(10 * kt)}" fill="${palette.park}" stroke="${rule}" stroke-width="${n(0.5 * kt)}"/>`,
    );
    lineRow(
      'Outside the district',
      (x0, x1, cy) =>
        `<rect x="${n(x0)}" y="${n(cy - 5 * kt)}" width="${n(x1 - x0)}" height="${n(10 * kt)}" fill="${palette.outsideMask}" stroke="${rule}" stroke-width="${n(0.5 * kt)}"/>`,
    );
  };

  const programById = new Map<string, Program>(
    data.programs.map((program) => [program.id, program]),
  );

  const drawIndex = (r: Rect) => {
    const entryFont: TextOptions = { font: 'cond-regular', size: 11.2 * kt };
    const groupFont: TextOptions = { font: 'cond-medium', size: 11.2 * kt };
    const line = 14.6 * kt;
    const y = r.y + pad + type.capHeight(heading);
    block.push(text('Site index', r.x + pad, y, { ...heading, fill: inkMuted }));
    const top = y + leading * 1.5;
    type Row =
      | { kind: 'group'; label: string }
      | { kind: 'site'; label: string; ref: string; category: SiteCategory }
      | { kind: 'sub'; label: string };
    const rowsOut: Row[] = [];
    for (const category of legendCategories) {
      rowsOut.push({ kind: 'group', label: CATEGORY_DEFINITIONS[category].label });
      for (const { site, x, y: sy } of positioned
        .filter((p) => p.site.category === category)
        .sort((a, b) => a.site.shortName.localeCompare(b.site.shortName))) {
        rowsOut.push({ kind: 'site', label: site.shortName, ref: gridRef(x, sy), category });
        // Other programs sharing the campus are listed under the site they belong to.
        for (const programId of site.programIds.slice(1)) {
          const program = programById.get(programId);
          if (program) rowsOut.push({ kind: 'sub', label: program.shortName });
        }
      }
    }
    const perColumn = Math.max(4, Math.floor((r.y + r.height - pad - top) / line) + 1);
    for (let i = 0; i < rowsOut.length; i += 1) {
      if (rowsOut[i]!.kind === 'group' && i % perColumn === perColumn - 1)
        rowsOut.splice(i, 0, { kind: 'sub', label: '' });
    }
    const columnCount = Math.max(1, Math.ceil(rowsOut.length / perColumn));
    const columnWidth = (r.width - pad * 2 - (columnCount - 1) * 18 * kt) / columnCount;
    if (columnWidth < 96 * kt)
      warnings.push('The site index is too long for this layout; some entries are tight.');
    rowsOut.forEach((row, i) => {
      const cx = r.x + pad + Math.floor(i / perColumn) * (columnWidth + 18 * kt);
      const cy = top + (i % perColumn) * line;
      if (row.kind === 'group')
        block.push(text(row.label, cx, cy, { ...groupFont, fill: inkMuted }));
      else if (row.kind === 'sub')
        block.push(text(row.label, cx + 22 * kt, cy, { ...entryFont, fill: inkFaint }));
      else {
        block.push(
          marker(row.category, cx + 4.4 * kt, cy - type.capHeight(entryFont) / 2, 3.6 * kt),
        );
        block.push(text(row.label, cx + 14 * kt, cy, { ...entryFont, fill: ink }));
        block.push(
          text(row.ref, cx + columnWidth, cy, {
            font: 'mono',
            size: entryFont.size * 0.86,
            anchor: 'end',
            fill: inkMuted,
          }),
        );
      }
    });
  };

  const drawInset = async (r: Rect) => {
    const caption: TextOptions = { font: 'sans-regular', size: 9.6 * kt };
    const size = Math.min(r.width - pad * 2, r.height - pad * 2 - leading * 1.6);
    const insetFrame: Rect = {
      x: r.x + (r.width - size) / 2,
      y: r.y + pad,
      width: size,
      height: size,
    };
    // The inset always shows the other scale: the whole district beside a map of the
    // main area, or that area in detail beside a whole-district map.
    const detailInset = spec.extent === 'district';
    const insetProjection = detailInset
      ? fitProjection(sitesBbox, insetFrame, 0.1)
      : fitProjection(data.boundary.bbox, insetFrame, 0.07);
    const insetWorldMeters =
      insetProjection.metersPerUnit *
      (insetFrame.width / (insetProjection.world[2] - insetProjection.world[0]));
    const insetZoom = Math.max(
      8,
      Math.min(13, Math.ceil(Math.log2(insetWorldMeters / (insetProjection.metersPerUnit * 380)))),
    );
    const insetData = await loadTileFeatures(resources.tiles, insetProjection.world, insetZoom, [
      'landuse',
      'water',
      'roads',
    ]);
    tilesRead += insetData.tiles;
    block.push(
      `<defs><clipPath id="inset-clip"><path d="${rectPath(insetFrame)}"/></clipPath></defs>`,
      `<g id="inset-map" clip-path="url(#inset-clip)">`,
      `<path d="${rectPath(insetFrame)}" fill="${palette.land}"/>`,
    );
    block.push(
      drawBasemap(insetData.features, [], insetProjection, palette, {
        detail: detailInset ? 'full' : 'overview',
        lineScale: kt * (detailInset ? 0.42 : 0.9),
        buildings: false,
        cityLimits: false,
      }),
    );
    block.push(drawDistrict(data.boundary.geometry, insetProjection, palette, kt * 0.62));
    for (const { site } of positioned) {
      if (!detailInset && site.operator !== 'district') continue;
      const [x, y] = insetProjection.project([site.location.longitude, site.location.latitude]);
      if (detailInset) block.push(marker(site.category, x, y, 3.4 * kt));
      else
        block.push(
          `<circle cx="${n(x)}" cy="${n(y)}" r="${n(1.7 * kt)}" fill="${theme.category[CATEGORY_DEFINITIONS[site.category].colorToken]}"/>`,
        );
    }
    if (!detailInset) {
      const [x0, y0] = insetProjection.projectWorld(projection.world[0], projection.world[1]);
      const [x1, y1] = insetProjection.projectWorld(projection.world[2], projection.world[3]);
      block.push(
        `<path d="${rectPath({ x: x0, y: y0, width: x1 - x0, height: y1 - y0 })}" fill="${theme.marker.selected}" fill-opacity="0.08" stroke="${theme.marker.selected}" stroke-width="${n(1.2 * kt)}"/>`,
      );
    }
    block.push(
      `</g>`,
      `<path d="${rectPath(insetFrame)}" fill="none" stroke="${rule}" stroke-width="${n(0.8 * k)}"/>`,
    );
    const insetBar = imperialScaleBar(insetProjection.metersPerUnit, size * 0.3);
    const by = insetFrame.y + size + leading * 1.25;
    block.push(
      text(
        detailInset
          ? `${district.areaName} in detail`
          : 'District service area. The box marks this map.',
        insetFrame.x,
        by,
        { ...caption, fill: inkMuted },
      ),
    );
    block.push(
      `<path d="M${n(insetFrame.x + size - insetBar.pixels)} ${n(by - 2 * kt)}h${n(insetBar.pixels)}" stroke="${inkMuted}" stroke-width="${n(1.2 * kt)}"/>`,
    );
    block.push(
      text(insetBar.label, insetFrame.x + size - insetBar.pixels - 6 * kt, by, {
        ...caption,
        font: 'mono',
        size: caption.size * 0.92,
        anchor: 'end',
        fill: inkMuted,
      }),
    );
  };

  const drawNotes = (r: Rect) => {
    const x = r.x + pad;
    const width = r.width - pad * 2;
    let y = r.y + pad;
    // North arrow: Web Mercator keeps north straight up everywhere on the sheet.
    const ax = x + 9 * kt;
    const arrowHeight = 44 * kt;
    block.push(
      `<path d="M${n(ax)} ${n(y + arrowHeight)}V${n(y + 9 * kt)}" stroke="${ink}" stroke-width="${n(1.3 * kt)}"/>`,
      `<path d="M${n(ax)} ${n(y)}l${n(6 * kt)} ${n(13 * kt)}h${n(-12 * kt)}z" fill="${ink}"/>`,
    );
    block.push(
      text('N', ax + 14 * kt, y + type.capHeight({ font: 'cond-semibold', size: 17 * kt }), {
        font: 'cond-semibold',
        size: 17 * kt,
        fill: ink,
      }),
    );
    // Scale bars sit to the right of the arrow when there is room, otherwise below it.
    const barMax = Math.min(width - 60 * kt, 210 * kt);
    const miles = imperialScaleBar(projection.metersPerUnit, barMax);
    const metric = metricScaleBar(projection.metersPerUnit, barMax);
    const small: TextOptions = { font: 'mono', size: 8.8 * kt };
    const bx = x + 52 * kt;
    let barY = y + 12 * kt;
    for (const bar of [miles, metric]) {
      const half = bar.pixels / 2;
      block.push(
        `<rect x="${n(bx)}" y="${n(barY)}" width="${n(half)}" height="${n(4.5 * kt)}" fill="${ink}"/>`,
        `<rect x="${n(bx)}" y="${n(barY)}" width="${n(bar.pixels)}" height="${n(4.5 * kt)}" fill="none" stroke="${ink}" stroke-width="${n(0.8 * kt)}"/>`,
        text('0', bx, barY + 15 * kt, { ...small, anchor: 'middle', fill: inkMuted }),
        text(bar.label, bx + bar.pixels, barY + 15 * kt, {
          ...small,
          anchor: 'end',
          fill: inkMuted,
        }),
      );
      barY += 27 * kt;
    }
    y += Math.max(arrowHeight, 58 * kt) + leading * 1.3;
    const facts = [
      `Scale 1:${roundedScale.toLocaleString('en-US')} at ${n(widthIn)} × ${n(heightIn)} in`,
      `Web Mercator; scale is exact at ${Math.abs(projection.centerLatitude).toFixed(2)}° N`,
    ];
    for (const fact of facts) {
      for (const lineText of wrap(fact, width, small)) {
        block.push(text(lineText, x, y, { ...small, fill: inkMuted }));
        y += leading * 0.95;
      }
    }
    y += leading * 0.7;
    block.push(text('Sources', x, y, { ...heading, fill: inkMuted }));
    y += leading * 1.4;
    const review = data.sites.filter(
      (site) =>
        spec.categories[site.category] &&
        (site.verification.status === 'needs-review' || site.verification.status === 'unverified'),
    ).length;
    const sources = [
      `Schools and district boundary: California Department of Education (${data.boundary.properties.schoolYear}). Other district sites: ${district.website.domain}.`,
      `Basemap © OpenStreetMap contributors, Open Database License${data.osmDataDate ? `, data as of ${data.osmDataDate}` : ''}. Tiles by Protomaps.`,
      review > 0
        ? `${review} ${review === 1 ? 'site awaits' : 'sites await'} district review. Positions are for orientation, not survey.`
        : 'Positions are for orientation, not survey.',
    ];
    const fine: TextOptions = { font: 'sans-regular', size: 8.6 * kt };
    for (const source of sources) {
      for (const lineText of wrap(source, width, fine)) {
        if (y > r.y + r.height - pad * 0.6) break;
        block.push(text(lineText, x, y, { ...fine, fill: inkMuted }));
        y += leading * 0.86;
      }
      y += leading * 0.3;
    }
  };

  // Which blocks fit: small sheets drop the index first (names are already on the map).
  const panelUnits = (portrait ? panel.width : panel.height) / kt;
  const showIndex = spec.show.siteIndex && panelUnits > 1900;
  if (spec.show.siteIndex && !showIndex)
    warnings.push('The site index is left off at this size; site names are printed on the map.');
  const showInset = spec.show.inset;

  if (portrait) {
    const insetWidth = showInset ? panel.height : 0;
    const weights: [string, number][] = [
      ['title', showIndex ? 0.3 : 0.48],
      ['legend', 0.18],
      ...(showIndex ? ([['index', 0.3]] as [string, number][]) : []),
      ['notes', showIndex ? 0.22 : 0.34],
    ];
    const flexible = panel.width - insetWidth;
    const total = weights.reduce((sum, [, w]) => sum + w, 0);
    let x = panel.x;
    const rects = new Map<string, Rect>();
    for (const [key, weight] of weights) {
      const width = (flexible * weight) / total;
      rects.set(key, { x, y: panel.y, width, height: panel.height });
      x += width;
      if (key !== 'notes' || showInset) divider(x, panel.y, x, panel.y + panel.height);
      if (key === (showIndex ? 'index' : 'legend') && showInset) {
        rects.set('inset', { x, y: panel.y, width: insetWidth, height: panel.height });
        x += insetWidth;
        divider(x, panel.y, x, panel.y + panel.height);
      }
    }
    drawTitle(rects.get('title')!);
    drawLegend(rects.get('legend')!);
    if (showIndex) drawIndex(rects.get('index')!);
    if (showInset) await drawInset(rects.get('inset')!);
    drawNotes(rects.get('notes')!);
  } else {
    const titleHeight = 250 * kt;
    const legendHeight = (legendCategories.length + 7) * leading * 1.12 + leading * 5.2 + pad;
    const insetHeight = showInset ? panel.width + leading * 1.2 : 0;
    const notesHeight = 300 * kt;
    let y = panel.y;
    const next = (height: number): Rect => {
      const r = { x: panel.x, y, width: panel.width, height };
      y += height;
      if (y < panel.y + panel.height - 1) divider(panel.x, y, panel.x + panel.width, y);
      return r;
    };
    drawTitle(next(titleHeight));
    drawLegend(next(legendHeight));
    const remaining = panel.y + panel.height - y - insetHeight - notesHeight;
    if (showIndex && remaining > 120 * kt) drawIndex(next(remaining));
    else if (remaining > 0) next(remaining);
    if (showInset) await drawInset(next(insetHeight));
    drawNotes({ x: panel.x, y, width: panel.width, height: panel.y + panel.height - y });
  }
  svg.push(`<g id="title-block">${block.join('')}</g>`, `</svg>`);

  return {
    svg: svg.join('\n'),
    widthPt: W,
    heightPt: H,
    info: {
      widthIn,
      heightIn,
      scaleDenominator: roundedScale,
      mapBbox: expandBbox(projection.bbox, 0),
      tileZoom,
      tilesRead,
      sitesDrawn: positioned.length,
      sitesWithLeader,
      streetLabels,
      warnings,
    },
  };
}
