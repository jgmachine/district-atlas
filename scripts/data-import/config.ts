/**
 * Single place for the data pipeline's external endpoints and district identity.
 * Everything here is public information. Do not add credentials to this file.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DistrictSchema } from '../../src/domain/district';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
/** The district pack: this district's settings, data, map files and logos. */
export const DISTRICT_DIR = path.join(REPO_ROOT, 'district');

export const PATHS = {
  sources: path.join(DISTRICT_DIR, 'data', 'sources'),
  processed: path.join(DISTRICT_DIR, 'data', 'processed'),
  overrides: path.join(DISTRICT_DIR, 'data', 'overrides'),
  registry: path.join(DISTRICT_DIR, 'data', 'registry'),
  mapAssets: path.join(DISTRICT_DIR, 'public', 'map-assets'),
  siteLogos: path.join(DISTRICT_DIR, 'public', 'site-logos'),
  docs: path.join(REPO_ROOT, 'docs'),
} as const;

/** The district's settings, from the pack. */
export const SETTINGS = DistrictSchema.parse(
  JSON.parse(readFileSync(path.join(DISTRICT_DIR, 'district.json'), 'utf-8')),
);

/** California Department of Education identity for the district. */
export const DISTRICT = {
  name: SETTINGS.shortName,
  fullName: SETTINGS.name,
  /** 2-digit county + 5-digit district. */
  cdCode: SETTINGS.cdCode,
  /** 14-digit CDS code; the trailing 0000000 marks the district record itself. */
  cdsCode: `${SETTINGS.cdCode}0000000`,
  county: SETTINGS.county,
} as const;

export const USER_AGENT = `district-atlas-data-refresh/0.1 (${SETTINGS.contact}; public data snapshot)`;

export const SOURCES = {
  cdePublicSchools: {
    id: 'cde-pubschls',
    title: 'CDE Public Schools and Districts data file',
    publisher: 'California Department of Education',
    url: 'https://www.cde.ca.gov/schooldirectory/report?rid=dl1&tp=txt',
    documentation: 'https://www.cde.ca.gov/ds/si/ds/fspubschls.asp',
  },
  cdeDistrictAreas: {
    id: 'cde-district-areas',
    title: 'California School District Areas 2025-26',
    publisher: 'California Department of Education',
    vintage: '2025-26',
    url: 'https://services3.arcgis.com/fdvHcZVgB2QSRNkL/arcgis/rest/services/DistrictAreas2526/FeatureServer/0',
    documentation: 'https://data.ca.gov/dataset/california-school-district-areas-2025-26',
  },
  cdeSchoolSites: {
    id: 'cde-school-sites',
    title: 'California Public Schools 2025-26',
    publisher: 'California Department of Education',
    vintage: '2025-26',
    url: 'https://services3.arcgis.com/fdvHcZVgB2QSRNkL/arcgis/rest/services/SchoolSites2526/FeatureServer/0',
    documentation: 'https://data.ca.gov/dataset/california-public-schools-2025-26',
  },
  protomaps: {
    id: 'protomaps-basemap',
    title: 'Protomaps Basemap (OpenStreetMap) daily build',
    publisher: 'Protomaps / OpenStreetMap contributors',
    buildsBaseUrl: 'https://build.protomaps.com',
    documentation: 'https://docs.protomaps.com/basemaps/downloads',
    attribution: '© OpenStreetMap contributors · Protomaps',
    license: 'ODbL 1.0 (OpenStreetMap data); tiles are an ODbL Produced Work',
  },
  mapterhorn: {
    id: 'mapterhorn-terrain',
    title: 'Mapterhorn terrain tiles (Terrarium encoding)',
    publisher: 'Mapterhorn',
    url: 'https://download.mapterhorn.com/planet.pmtiles',
    documentation: 'https://mapterhorn.com/',
  },
  censusGeocoder: {
    id: 'census-geocoder',
    title: 'U.S. Census Bureau Geocoder (Public_AR_Current benchmark)',
    publisher: 'U.S. Census Bureau',
    url: 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress',
    documentation: 'https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html',
  },
} as const;

/** Basemap extract settings. The bounding box itself is derived from the district boundary. */
export const BASEMAP = {
  /** Degrees of context kept around the district boundary (about 5-6 km at this latitude). */
  bboxMarginDeg: 0.06,
  maxZoom: 15,
  /**
   * Used only for tile coverage when the boundary download fails; it is a generous
   * rectangle set in the pack, not a statement about the district.
   */
  fallbackBbox: SETTINGS.basemapFallbackBbox,
  outFile: path.join(PATHS.mapAssets, 'basemap', 'basemap.pmtiles'),
  demFile: path.join(PATHS.mapAssets, 'terrain', 'terrain.pmtiles'),
  demMaxZoom: 12,
} as const;
