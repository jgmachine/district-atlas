/**
 * The only module that reads the processed public dataset. UI and map code import
 * typed objects from here, never the JSON files directly, so the storage behind it
 * (bundled files today, an API later) can change without touching features.
 *
 * Everything served from here is public information (risk level 1). Internal data
 * must come through a separate, server-authorised integration; see docs/security.
 */
import boundaryJson from '@district/data/processed/district-boundary.geojson?raw';
import manifestJson from '@district/data/processed/manifest.json';
import sitesJson from '@district/data/processed/sites.json';
import { categoryRank, type SiteCategory } from '@/domain/categories';
import {
  isMapped,
  SitesDatasetSchema,
  type MappedSite,
  type Program,
  type Site,
} from '@/domain/site';
import type { Bbox, LngLat, PolygonalGeometry } from '@/lib/geo';
import { bboxOfPoints } from '@/lib/geo';
import { district } from '@/integrations/district';

export type DistrictBoundary = {
  type: 'Feature';
  properties: {
    name: string;
    cdsCode: string;
    schoolYear: string;
    source: string;
    publisher: string;
    sourceUrl: string;
    retrieved: string;
  };
  bbox: Bbox;
  geometry: PolygonalGeometry;
};

export type DataManifest = typeof manifestJson;

// Validate once at start-up: a malformed data file should fail loudly, not draw a wrong map.
const dataset = SitesDatasetSchema.parse(sitesJson);

export const boundary = JSON.parse(boundaryJson) as DistrictBoundary;
export const manifest: DataManifest = manifestJson;
export const sites: Site[] = dataset.sites;
export const programs: Program[] = dataset.programs;
export const dataSources = dataset.sources;

const programById = new Map(programs.map((program) => [program.id, program]));
const siteById = new Map(sites.map((site) => [site.id, site]));

export const mappedSites: MappedSite[] = sites.filter(isMapped);

export function getSite(id: string | null | undefined): Site | undefined {
  return id ? siteById.get(id) : undefined;
}

/**
 * The site distances are measured from: the requested one when it is on the map,
 * otherwise the district office, otherwise the first mapped district site.
 */
export function resolveBaseSite(id: string | null | undefined): MappedSite | null {
  return (
    mappedSites.find((site) => site.id === id) ??
    mappedSites.find((site) => site.id === district.homeSiteId) ??
    mappedSites.find((site) => site.operator === 'district') ??
    null
  );
}

export function programsAt(site: Site): Program[] {
  return site.programIds
    .map((id) => programById.get(id))
    .filter((program): program is Program => program !== undefined);
}

export function sitesByCategory(): { category: SiteCategory; sites: Site[] }[] {
  const groups = new Map<SiteCategory, Site[]>();
  for (const site of sites) groups.set(site.category, [...(groups.get(site.category) ?? []), site]);
  return [...groups.entries()]
    .sort(([a], [b]) => categoryRank(a) - categoryRank(b))
    .map(([category, members]) => ({
      category,
      sites: members.sort((a, b) => a.shortName.localeCompare(b.shortName)),
    }));
}

/** Students per site: the sum of CDE Census Day enrollment for the programs located there. */
export const enrollmentBySite: Record<string, number> = Object.fromEntries(
  sites.map((site) => [
    site.id,
    programsAt(site).reduce((sum, program) => sum + (program.enrollment?.count ?? 0), 0),
  ]),
);

/** Bounding box of the sites the district operates: the default "home" view. */
export const districtSitesBbox: Bbox =
  bboxOfPoints(
    mappedSites
      .filter((site) => site.operator === 'district')
      .map((site): LngLat => [site.location.longitude, site.location.latitude]),
  ) ?? boundary.bbox;

export const basemapBbox: Bbox = (manifest.basemap?.bbox as Bbox | undefined) ?? boundary.bbox;

export const ATTRIBUTION = {
  basemap: '© OpenStreetMap contributors',
  tiles: 'Protomaps',
  district: 'California Department of Education',
} as const;
