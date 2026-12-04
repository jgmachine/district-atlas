/**
 * Data pipeline, step 2 of 3: BUILD (offline and deterministic).
 *
 * Reads the raw snapshots under district/data/sources/, applies district overrides, and writes:
 *   district/data/processed/sites.json                 canonical sites + programs
 *   district/data/processed/district-boundary.geojson  the district service area
 *   district/data/processed/manifest.json              what the snapshot was built from
 *   district/data/processed/verification-report.json   machine-readable check results
 *   district/verification-report.md           the same, for people
 *
 * Nothing is invented here. A record that fails a check is kept and flagged; a
 * facility without a published address is reported and left off the map.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { CATEGORY_DEFINITIONS, categoryRank, type SiteCategory } from '../../src/domain/categories';
import {
  SCHEMA_VERSION,
  SitesDatasetSchema,
  type DataSourceRef,
  type Program,
  type Site,
  type SiteLocation,
  type SitesDataset,
  type VerificationStatus,
} from '../../src/domain/site';
import {
  bboxOfPolygonal,
  haversineMeters,
  pointInPolygonal,
  type LngLat,
  type PolygonalGeometry,
} from '../../src/lib/geo';
import { DISTRICT, DISTRICT_DIR, PATHS, SOURCES } from './config';
import {
  addressKey,
  categoryFor,
  cleanCdeName,
  formatPhone,
  nameKey,
  normalizeUrl,
  parseTsv,
  shortNameFor,
  slugify,
  value,
  type CdeRow,
} from './lib/normalize';

/* ------------------------------ thresholds ------------------------------ */

/** Programs at one address should have coordinates this close together. */
const SHARED_CAMPUS_SPREAD_M = 150;
/** The CDE directory and CDE GIS layer should agree this closely for one school. */
const CROSS_SOURCE_TOLERANCE_M = 250;
/** Distinct sites closer than this are listed so a person can check they are really separate. */
const CLOSE_NEIGHBOUR_M = 200;

/* ------------------------------ file helpers ------------------------------ */

type Meta = { retrievedAt: string; url?: string; [key: string]: unknown };

function readJson<T>(file: string): T {
  return JSON.parse(readFileSync(file, 'utf-8')) as T;
}

function readMeta(file: string): Meta {
  return readJson<Meta>(`${file}.meta.json`);
}

function writeJson(file: string, data: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

const day = (iso: string) => iso.slice(0, 10);

/* ------------------------------ load sources ------------------------------ */

const pubschlsFile = path.join(PATHS.sources, 'cde', 'pubschls-district.tsv');
const boundaryFile = path.join(PATHS.sources, 'cde', 'district-area.geojson');
const gisFile = path.join(PATHS.sources, 'cde', 'school-sites.geojson');
const facilitiesFile = path.join(PATHS.sources, 'district', 'facilities.json');
const schoolListFile = path.join(PATHS.sources, 'district', 'school-list.json');
const geocodeFile = path.join(PATHS.sources, 'geocode', 'census-geocoder.json');
const overridesFile = path.join(PATHS.overrides, 'sites.overrides.json');
const registryFile = path.join(PATHS.registry, 'site-ids.json');

for (const required of [pubschlsFile, boundaryFile]) {
  if (!existsSync(required)) {
    console.error(
      `Missing ${path.relative(process.cwd(), required)}. Run \`npm run data:fetch\` first.`,
    );
    process.exit(1);
  }
}

const pubschlsMeta = readMeta(pubschlsFile);
const boundaryMeta = readMeta(boundaryFile);
const rows = parseTsv(readFileSync(pubschlsFile, 'utf-8'));

type GeoFeature = {
  properties: Record<string, unknown>;
  geometry: { type: string; coordinates: unknown };
};
const boundaryFeature = readJson<{ features: GeoFeature[] }>(boundaryFile).features[0];
if (!boundaryFeature || !['Polygon', 'MultiPolygon'].includes(boundaryFeature.geometry.type)) {
  console.error('District boundary snapshot does not contain a polygon.');
  process.exit(1);
}
const boundary = boundaryFeature.geometry as PolygonalGeometry;

type GisRecord = { coord: LngLat; enrollment?: number; year?: string; street?: string };
const gisByCds = new Map<string, GisRecord>();
let gisMeta: Meta | undefined;
if (existsSync(gisFile)) {
  gisMeta = readMeta(gisFile);
  for (const feature of readJson<{ features: GeoFeature[] }>(gisFile).features) {
    const cds = String(feature.properties.CDSCode ?? '');
    const coordinates = feature.geometry?.coordinates as number[] | undefined;
    if (!/^\d{14}$/.test(cds) || !coordinates || coordinates.length < 2) continue;
    const enrollment = Number(feature.properties.EnrollTotal);
    gisByCds.set(cds, {
      coord: [coordinates[0]!, coordinates[1]!],
      enrollment:
        Number.isFinite(enrollment) && enrollment >= 0 ? Math.round(enrollment) : undefined,
      year: typeof feature.properties.Year === 'string' ? feature.properties.Year : undefined,
      street: typeof feature.properties.Street === 'string' ? feature.properties.Street : undefined,
    });
  }
}

type SourceRef = { url?: string; retrieved: string; evidence?: string };
type FacilityEntry = {
  id: string;
  name: string;
  shortName: string;
  category: SiteCategory;
  kind?: 'program' | 'department';
  address: { street: string; city: string; state: string; postalCode: string };
  publicPhone?: string;
  website?: string;
  description?: string;
  /** Date on which district staff confirmed where this facility is. */
  staffConfirmed?: string;
  source: SourceRef;
};
type DepartmentEntry = {
  id: string;
  name: string;
  shortName: string;
  category: SiteCategory;
  locatedAt: { cdsCode: string };
  publicPhone?: string;
  website?: string;
  needsReview?: string;
  note?: string;
  source: SourceRef;
};
type UnlocatedEntry = {
  name: string;
  category: SiteCategory;
  publicPhone?: string;
  reason: string;
  source: SourceRef;
};
const facilitiesSource = existsSync(facilitiesFile)
  ? readJson<{
      facilities: FacilityEntry[];
      departments: DepartmentEntry[];
      unlocated: UnlocatedEntry[];
    }>(facilitiesFile)
  : { facilities: [], departments: [], unlocated: [] };

type ListedSchool = { name: string; url: string; group: string; key: string; matched: boolean };
const schoolList = existsSync(schoolListFile)
  ? readJson<{ source: SourceRef; groups: Record<string, { name: string; url: string }[]> }>(
      schoolListFile,
    )
  : undefined;
const listedSchools: ListedSchool[] = Object.entries(schoolList?.groups ?? {}).flatMap(
  ([group, entries]) =>
    entries.map((entry) => ({ ...entry, group, key: nameKey(entry.name), matched: false })),
);

type GeocodeMatch = { matchedAddress?: string; coordinates?: { x: number; y: number } };
const geocodeCache = existsSync(geocodeFile)
  ? readJson<Record<string, { retrievedAt: string; matches: GeocodeMatch[] }>>(geocodeFile)
  : {};

type SiteOverride = {
  name?: string;
  shortName?: string;
  category?: SiteCategory;
  location?: { latitude: number; longitude: number };
  hidden?: boolean;
  confirmedBy?: string;
  confirmedOn?: string;
  note?: string;
};
type ProgramOverride = {
  name?: string;
  shortName?: string;
  category?: SiteCategory;
  hidden?: boolean;
  note?: string;
};
const overrides = existsSync(overridesFile)
  ? readJson<{ sites: Record<string, SiteOverride>; programs: Record<string, ProgramOverride> }>(
      overridesFile,
    )
  : { sites: {}, programs: {} };

type Registry = {
  description: string;
  sites: Record<string, string>;
  programs: Record<string, string>;
};
const registry: Registry = existsSync(registryFile)
  ? readJson<Registry>(registryFile)
  : {
      description:
        'Stable identifiers. Keys are source identities (street address for a site, CDS code or facility id for a program); values are the ids used everywhere else. Entries are only ever added, never changed or reused.',
      sites: {},
      programs: {},
    };

function stableId(kind: 'sites' | 'programs', key: string, preferred: string): string {
  const existing = registry[kind][key];
  if (existing) return existing;
  const taken = new Set(Object.values(registry[kind]));
  let candidate = slugify(preferred);
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${slugify(preferred)}-${n}`;
  registry[kind][key] = candidate;
  return candidate;
}

/* ------------------------------ programs from CDE ------------------------------ */

const snapshotDay = day(pubschlsMeta.retrievedAt);
const cdeRef = (cds: string): DataSourceRef => ({
  source: SOURCES.cdePublicSchools.id,
  record: cds,
  retrieved: snapshotDay,
  url: SOURCES.cdePublicSchools.documentation,
});

function coordOf(row: CdeRow): LngLat | null {
  const lat = Number(value(row, 'Latitude'));
  const lng = Number(value(row, 'Longitude'));
  return Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 && lng !== 0 ? [lng, lat] : null;
}

type Draft = {
  program: Program;
  row?: CdeRow;
  coord: LngLat | null;
  coordSource: SiteLocation['source'];
  coordPrecision: SiteLocation['precision'];
  key: string;
  address: Site['address'];
  notes: string[];
  flags: string[];
};

const districtRow = rows.find((row) => row.CDSCode === DISTRICT.cdsCode);
const schoolRows = rows.filter((row) => row.CDSCode !== DISTRICT.cdsCode);
const liveRows = schoolRows.filter(
  (row) => row.StatusType === 'Active' || row.StatusType === 'Pending',
);
const excludedRows = schoolRows.filter(
  (row) => row.StatusType !== 'Active' && row.StatusType !== 'Pending',
);

function addressOf(row: CdeRow): Site['address'] {
  return {
    street: value(row, 'Street') ?? '',
    city: value(row, 'City') ?? '',
    state: value(row, 'State') ?? 'CA',
    postalCode: value(row, 'Zip') ?? '',
  };
}

const drafts: Draft[] = liveRows.map((row) => {
  const cds = row.CDSCode!;
  const directoryName = value(row, 'School') ?? cds;
  const charter = value(row, 'Charter') === 'Y';
  const listed = charter
    ? undefined
    : listedSchools.find((entry) => entry.key === nameKey(directoryName));
  if (listed) listed.matched = true;
  const name = listed?.name ?? cleanCdeName(directoryName);
  const category = categoryFor(row);
  const gis = gisByCds.get(cds);
  const notes: string[] = [
    `Listed as ${row.StatusType} in the CDE public schools directory (CDS ${cds}).`,
  ];
  const flags: string[] = [];

  let coord = coordOf(row);
  let coordSource: SiteLocation['source'] = 'cde-directory';
  if (!coord && gis) {
    coord = gis.coord;
    coordSource = 'cde-gis';
    notes.push(
      'The CDE directory has no coordinate for this school; the CDE GIS layer point is used.',
    );
  }
  if (!coord) flags.push('No coordinate in the CDE directory or the CDE GIS layer.');

  if (coord && gis) {
    const gap = Math.round(haversineMeters(coord, gis.coord));
    if (gap <= CROSS_SOURCE_TOLERANCE_M)
      notes.push(`CDE directory and CDE GIS layer coordinates agree within ${gap} m.`);
    else flags.push(`CDE directory and CDE GIS layer coordinates differ by ${gap} m.`);
  } else if (coord && gisMeta) {
    notes.push(
      'Not present in the CDE GIS school layer (that layer lists schools open on Census Day), so no second coordinate to compare.',
    );
  }
  if (gis?.street && addressKey(gis.street, 'x') !== addressKey(value(row, 'Street') ?? '', 'x')) {
    flags.push(
      `Street address differs between CDE sources: directory "${value(row, 'Street')}" vs GIS layer "${gis.street}".`,
    );
  }

  if (!charter) {
    if (listed) notes.push(`Appears on the district's Our Schools page as "${listed.name}".`);
    else if (schoolList)
      flags.push("Active in the CDE directory but not listed on the district's Our Schools page.");
  } else {
    notes.push(
      'Charter school (CDE: directly funded). Authorized by the district; not district-operated.',
    );
  }

  const program: Program = {
    id: stableId('programs', `cds:${cds}`, name),
    siteId: 'pending',
    name,
    shortName: shortNameFor(name),
    kind: 'school',
    category,
    operator: charter ? 'charter' : 'district',
    status: row.StatusType === 'Pending' ? 'pending' : 'active',
    grades: value(row, 'GSoffered'),
    educationOption:
      value(row, 'EdOpsName') === 'Traditional' ? undefined : value(row, 'EdOpsName'),
    directoryName: directoryName !== name ? directoryName : undefined,
    enrollment:
      gis?.enrollment !== undefined && gis.year
        ? { count: gis.enrollment, schoolYear: gis.year }
        : undefined,
    website: listed?.url ?? normalizeUrl(value(row, 'Website')),
    publicPhone: formatPhone(value(row, 'Phone'), value(row, 'Ext') ?? value(row, 'Phone Ext')),
    externalIds: {
      cdsCode: cds,
      ncesId:
        value(row, 'NCESDist') && value(row, 'NCESSchool')
          ? `${value(row, 'NCESDist')}${value(row, 'NCESSchool')}`
          : undefined,
    },
    dataSources: [
      cdeRef(cds),
      ...(gis && gisMeta
        ? [
            {
              source: SOURCES.cdeSchoolSites.id,
              record: cds,
              retrieved: day(gisMeta.retrievedAt),
              url: SOURCES.cdeSchoolSites.documentation,
            },
          ]
        : []),
      ...(listed && schoolList
        ? [
            {
              source: 'district-website',
              record: listed.name,
              retrieved: schoolList.source.retrieved,
              url: schoolList.source.url,
            },
          ]
        : []),
    ],
  };
  const address = addressOf(row);
  return {
    program,
    row,
    coord,
    coordSource,
    coordPrecision: 'site',
    key: addressKey(address.street, address.city),
    address,
    notes,
    flags,
  };
});

/* ------------------------------ district office + departments ------------------------------ */

if (districtRow) {
  const address = addressOf(districtRow);
  const coord = coordOf(districtRow);
  drafts.push({
    program: {
      id: stableId('programs', `cds:${DISTRICT.cdsCode}`, 'District Office'),
      siteId: 'pending',
      name: `${DISTRICT.fullName} Office`,
      shortName: 'District Office',
      kind: 'department',
      category: 'administrative',
      operator: 'district',
      status: 'active',
      website: normalizeUrl(value(districtRow, 'Website')),
      publicPhone: formatPhone(value(districtRow, 'Phone')),
      externalIds: { cdsCode: DISTRICT.cdsCode, ncesId: value(districtRow, 'NCESDist') },
      dataSources: [cdeRef(DISTRICT.cdsCode)],
    },
    row: districtRow,
    coord,
    coordSource: 'cde-directory',
    coordPrecision: 'site',
    key: addressKey(address.street, address.city),
    address,
    notes: [`District record in the CDE public schools directory (CDS ${DISTRICT.cdsCode}).`],
    flags: coord ? [] : ['The CDE district record has no coordinate.'],
  });
}

// Departments housed at a site that already exists (the district office, a school campus).
for (const department of facilitiesSource.departments) {
  const host = drafts.find(
    (draft) => draft.program.externalIds.cdsCode === department.locatedAt.cdsCode,
  );
  if (!host) {
    console.warn(
      `Department "${department.name}" points at CDS ${department.locatedAt.cdsCode}, which is not an active record; skipped.`,
    );
    continue;
  }
  const programNotes = [
    ...(department.needsReview ? [`Review: ${department.needsReview}`] : []),
    ...(department.note ? [department.note] : []),
  ];
  drafts.push({
    program: {
      id: stableId('programs', `facility:${department.id}`, department.id),
      siteId: 'pending',
      name: department.name,
      shortName: department.shortName,
      kind: 'department',
      category: department.category,
      operator: 'district',
      status: 'active',
      website: department.website,
      publicPhone: department.publicPhone,
      externalIds: {},
      dataSources: [
        {
          source: department.source.url ? 'district-website' : 'district-staff',
          record: department.name,
          retrieved: department.source.retrieved,
          url: department.source.url,
        },
      ],
      notes: programNotes.length > 0 ? programNotes : undefined,
    },
    coord: host.coord,
    coordSource: host.coordSource,
    coordPrecision: host.coordPrecision,
    key: host.key,
    address: host.address,
    notes: [],
    flags: [],
  });
}

/* ------------------------------ facilities from the district website ------------------------------ */

for (const facility of facilitiesSource.facilities) {
  const key = addressKey(facility.address.street, facility.address.city);
  const notes = [
    facility.staffConfirmed
      ? `Location stated by district staff on ${facility.staffConfirmed}. ${facility.source.evidence ?? ''}`.trim()
      : `Address published on the district website (${facility.source.url}, read ${facility.source.retrieved}).`,
  ];
  const flags: string[] = [];
  let coord: LngLat | null = null;
  let coordSource: SiteLocation['source'] = 'census-geocoder';
  let coordPrecision: SiteLocation['precision'] = 'street';

  const sameAddress = rows.find(
    (row) =>
      coordOf(row) && addressKey(value(row, 'Street') ?? '', value(row, 'City') ?? '') === key,
  );
  const query = `${facility.address.street}, ${facility.address.city}, ${facility.address.state} ${facility.address.postalCode}`;
  const geocoded = geocodeCache[query]?.matches?.[0]?.coordinates;
  if (sameAddress) {
    coord = coordOf(sameAddress);
    coordSource = 'cde-directory';
    coordPrecision = 'site';
    notes.push(
      `Coordinate taken from CDE record ${sameAddress.CDSCode} ("${value(sameAddress, 'School')}", ${sameAddress.StatusType}) at the same street address.`,
    );
    if (geocoded && coord) {
      const gap = Math.round(haversineMeters(coord, [geocoded.x, geocoded.y]));
      notes.push(`Census geocoder places the address ${gap} m from that coordinate.`);
    }
    if (sameAddress.StatusType !== 'Active') {
      flags.push(
        'The marker position is borrowed from a closed CDE record at this address. Confirm it on the map.',
      );
    }
  } else if (geocoded) {
    coord = [geocoded.x, geocoded.y];
    notes.push(
      'Coordinate from the U.S. Census geocoder: interpolated along the street, not a surveyed campus point.',
    );
    flags.push('The marker position is a street-level estimate. Confirm it on the map.');
  } else {
    flags.push('No coordinate available yet. Run the data refresh so the address is geocoded.');
  }

  drafts.push({
    program: {
      id: stableId('programs', `facility:${facility.id}`, facility.id),
      siteId: 'pending',
      name: facility.name,
      shortName: facility.shortName,
      kind: facility.kind ?? 'department',
      category: facility.category,
      operator: 'district',
      status: 'active',
      website: facility.website,
      publicPhone: facility.publicPhone,
      externalIds: {},
      dataSources: [
        {
          source: facility.staffConfirmed ? 'district-staff' : 'district-website',
          record: facility.name,
          retrieved: facility.source.retrieved,
          url: facility.source.url,
        },
      ],
      notes: facility.description ? [facility.description] : undefined,
    },
    coord,
    coordSource,
    coordPrecision,
    key,
    address: facility.address,
    notes,
    flags,
  });
}

/* ------------------------------ group programs into sites ------------------------------ */

const visibleDrafts = drafts.filter((draft) => !overrides.programs[draft.program.id]?.hidden);
for (const draft of visibleDrafts) {
  const override = overrides.programs[draft.program.id];
  if (!override) continue;
  if (override.name) draft.program.name = override.name;
  if (override.shortName) draft.program.shortName = override.shortName;
  if (override.category) draft.program.category = override.category;
}

const groups = new Map<string, Draft[]>();
for (const draft of visibleDrafts) groups.set(draft.key, [...(groups.get(draft.key) ?? []), draft]);

function pickPrimary(members: Draft[]): Draft {
  return [...members].sort((a, b) => {
    if (a.program.operator !== b.program.operator)
      return a.program.operator === 'district' ? -1 : 1;
    const enrollment = (b.program.enrollment?.count ?? -1) - (a.program.enrollment?.count ?? -1);
    if (enrollment !== 0) return enrollment;
    const rank = categoryRank(a.program.category) - categoryRank(b.program.category);
    return rank !== 0 ? rank : a.program.name.localeCompare(b.program.name);
  })[0]!;
}

type SharedCampus = { siteId: string; address: string; programs: string[]; spreadMeters: number };
const sharedCampuses: SharedCampus[] = [];
const sites: Site[] = [];
const programs: Program[] = [];

for (const [key, members] of groups) {
  const primary = pickPrimary(members);
  const siteId = stableId(
    'sites',
    key,
    primary.program.kind === 'school' ? primary.program.name : primary.program.shortName,
  );
  const override = overrides.sites[siteId];
  if (override?.hidden) continue;

  const notes = [...primary.notes];
  const flags = [...primary.flags];
  for (const member of members) {
    if (member === primary) continue;
    flags.push(
      ...member.flags
        .filter((flag) => !primary.flags.includes(flag))
        .map((flag) => `${member.program.shortName}: ${flag}`),
    );
  }

  let location: SiteLocation | null = primary.coord
    ? {
        longitude: primary.coord[0],
        latitude: primary.coord[1],
        source: primary.coordSource,
        precision: primary.coordPrecision,
      }
    : null;

  const coords = members
    .map((member) => member.coord)
    .filter((coord): coord is LngLat => coord !== null);
  let spread = 0;
  for (const a of coords) for (const b of coords) spread = Math.max(spread, haversineMeters(a, b));
  if (members.length > 1) {
    const names = members.map((member) => member.program.shortName);
    notes.push(`Shared campus: ${names.join(', ')} are all listed at this address.`);
    if (spread > SHARED_CAMPUS_SPREAD_M)
      flags.push(`Programs at this address have coordinates up to ${Math.round(spread)} m apart.`);
    sharedCampuses.push({
      siteId,
      address: primary.address.street,
      programs: names,
      spreadMeters: Math.round(spread),
    });
  }

  if (override?.location) {
    location = { ...override.location, source: 'district-override', precision: 'site' };
    notes.push('Coordinate set by a district override.');
  }

  if (location) {
    const point: LngLat = [location.longitude, location.latitude];
    if (pointInPolygonal(point, boundary))
      notes.push(
        `Coordinate lies inside the CDE ${boundaryFeature.properties.Year ?? ''} district boundary.`.replace(
          '  ',
          ' ',
        ),
      );
    else flags.push('Coordinate lies outside the CDE district boundary.');
  }

  let status: VerificationStatus;
  if (override?.confirmedOn) {
    status = 'district-confirmed';
    notes.push(
      `Confirmed by ${override.confirmedBy ?? 'district staff'} on ${override.confirmedOn}.`,
    );
  } else if (!location) status = 'unverified';
  else if (flags.length > 0) status = 'needs-review';
  else status = 'source-verified';
  if (override?.note) notes.push(`District note: ${override.note}`);

  const category = override?.category ?? primary.program.category;
  const site: Site = {
    id: siteId,
    name: override?.name ?? primary.program.name,
    shortName: override?.shortName ?? primary.program.shortName,
    category,
    operator: members.some((member) => member.program.operator === 'district')
      ? 'district'
      : 'charter',
    address: primary.address,
    location,
    website: primary.program.website,
    publicPhone: primary.program.publicPhone,
    programIds: [],
    dataSources: primary.program.dataSources,
    verification: {
      status,
      notes: [...notes, ...flags.map((flag) => `Review: ${flag}`)],
      lastVerified: override?.confirmedOn ?? (status === 'source-verified' ? snapshotDay : null),
    },
  };
  const ordered = [
    primary,
    ...members
      .filter((member) => member !== primary)
      .sort((a, b) => a.program.name.localeCompare(b.program.name)),
  ];
  for (const member of ordered) {
    member.program.siteId = siteId;
    site.programIds.push(member.program.id);
    programs.push(member.program);
  }
  sites.push(site);
}

sites.sort(
  (a, b) => categoryRank(a.category) - categoryRank(b.category) || a.name.localeCompare(b.name),
);
programs.sort((a, b) => a.id.localeCompare(b.id));

/* ------------------------------ dataset-level checks ------------------------------ */

const boundaryBbox = bboxOfPolygonal(boundary);
const closeNeighbours: { a: string; b: string; meters: number }[] = [];
for (let i = 0; i < sites.length; i += 1) {
  for (let j = i + 1; j < sites.length; j += 1) {
    const a = sites[i]!;
    const b = sites[j]!;
    if (!a.location || !b.location) continue;
    const meters = haversineMeters(
      [a.location.longitude, a.location.latitude],
      [b.location.longitude, b.location.latitude],
    );
    if (meters < CLOSE_NEIGHBOUR_M)
      closeNeighbours.push({ a: a.id, b: b.id, meters: Math.round(meters) });
  }
}

const duplicateNames = Object.entries(
  sites.reduce<Record<string, string[]>>((acc, site) => {
    const key = nameKey(site.name);
    acc[key] = [...(acc[key] ?? []), site.id];
    return acc;
  }, {}),
).filter(([, ids]) => ids.length > 1);

const excluded = excludedRows.map((row) => {
  const coord = coordOf(row);
  const farAway =
    coord !== null &&
    (coord[0] < boundaryBbox[0] - 1 ||
      coord[0] > boundaryBbox[2] + 1 ||
      coord[1] < boundaryBbox[1] - 1 ||
      coord[1] > boundaryBbox[3] + 1);
  return {
    cdsCode: row.CDSCode!,
    name: value(row, 'School') ?? '',
    status: row.StatusType ?? '',
    closed: value(row, 'ClosedDate') ?? null,
    note: farAway
      ? `Coordinate ${coord![1]}, ${coord![0]} is far outside the district; the record appears to belong to another agency.`
      : null,
  };
});

const unmatchedListed = listedSchools
  .filter((entry) => !entry.matched)
  .map((entry) => {
    const facility = facilitiesSource.facilities.find((f) => nameKey(f.name) === entry.key);
    return {
      name: entry.name,
      group: entry.group,
      resolution: facility
        ? `Not an active school record in the CDE directory. Included from the district website as "${facility.name}".`
        : 'Not found in the CDE directory and not otherwise sourced. Not on the map.',
    };
  });

/* ------------------------------ write outputs ------------------------------ */

const latestRetrieval = [pubschlsMeta.retrievedAt, boundaryMeta.retrievedAt, gisMeta?.retrievedAt]
  .filter((v): v is string => Boolean(v))
  .sort()
  .at(-1)!;

const dataset: SitesDataset = {
  schemaVersion: SCHEMA_VERSION,
  generatedAt: latestRetrieval,
  district: { name: DISTRICT.fullName, cdsCode: DISTRICT.cdsCode },
  sources: [
    {
      id: SOURCES.cdePublicSchools.id,
      title: SOURCES.cdePublicSchools.title,
      publisher: SOURCES.cdePublicSchools.publisher,
      retrieved: snapshotDay,
      url: SOURCES.cdePublicSchools.documentation,
    },
    {
      id: SOURCES.cdeDistrictAreas.id,
      title: SOURCES.cdeDistrictAreas.title,
      publisher: SOURCES.cdeDistrictAreas.publisher,
      retrieved: day(boundaryMeta.retrievedAt),
      url: SOURCES.cdeDistrictAreas.documentation,
    },
    ...(gisMeta
      ? [
          {
            id: SOURCES.cdeSchoolSites.id,
            title: SOURCES.cdeSchoolSites.title,
            publisher: SOURCES.cdeSchoolSites.publisher,
            retrieved: day(gisMeta.retrievedAt),
            url: SOURCES.cdeSchoolSites.documentation,
          },
        ]
      : []),
    ...(schoolList
      ? [
          {
            id: 'district-website',
            title: `${DISTRICT.fullName} website`,
            publisher: DISTRICT.fullName,
            retrieved: schoolList.source.retrieved,
            url: schoolList.source.url,
          },
        ]
      : []),
    ...(drafts.some((draft) =>
      draft.program.dataSources.some((ref) => ref.source === 'district-staff'),
    )
      ? [
          {
            id: 'district-staff',
            title: 'Statements by district staff',
            publisher: DISTRICT.fullName,
            retrieved: snapshotDay,
          },
        ]
      : []),
    ...(Object.keys(geocodeCache).length > 0
      ? [
          {
            id: SOURCES.censusGeocoder.id,
            title: SOURCES.censusGeocoder.title,
            publisher: SOURCES.censusGeocoder.publisher,
            retrieved: day(Object.values(geocodeCache)[0]!.retrievedAt),
            url: SOURCES.censusGeocoder.documentation,
          },
        ]
      : []),
  ],
  sites,
  programs,
};

const parsed = SitesDatasetSchema.safeParse(dataset);
if (!parsed.success) {
  console.error('The generated dataset does not satisfy the canonical schema:');
  for (const issue of parsed.error.issues)
    console.error(`  - ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

writeJson(path.join(PATHS.processed, 'sites.json'), parsed.data);
writeJson(registryFile, registry);

writeJson(path.join(PATHS.processed, 'district-boundary.geojson'), {
  type: 'Feature',
  properties: {
    name: DISTRICT.fullName,
    cdsCode: DISTRICT.cdsCode,
    schoolYear: boundaryFeature.properties.Year ?? SOURCES.cdeDistrictAreas.vintage,
    source: SOURCES.cdeDistrictAreas.title,
    publisher: SOURCES.cdeDistrictAreas.publisher,
    sourceUrl: SOURCES.cdeDistrictAreas.documentation,
    retrieved: day(boundaryMeta.retrievedAt),
    sourceUpdateNotes: boundaryFeature.properties.UpdateNotes ?? null,
  },
  bbox: boundaryBbox,
  geometry: boundary,
});

const basemapMetaFile = path.join(PATHS.mapAssets, 'basemap', 'basemap.pmtiles.meta.json');
const terrainMetaFile = path.join(PATHS.mapAssets, 'terrain', 'terrain.pmtiles.meta.json');
type TileMeta = {
  buildId?: string;
  retrievedAt: string;
  bytes: number;
  bbox: number[];
  maxZoom: number;
  archive?: Record<string, string>;
  attribution?: string;
  url?: string;
};
const basemapMeta = existsSync(basemapMetaFile) ? readJson<TileMeta>(basemapMetaFile) : undefined;
const terrainMeta = existsSync(terrainMetaFile) ? readJson<TileMeta>(terrainMetaFile) : undefined;

const count = (status: VerificationStatus) =>
  sites.filter((site) => site.verification.status === status).length;
const districtSites = sites.filter((site) => site.operator === 'district');
const manifest = {
  generatedAt: latestRetrieval,
  snapshotDate: snapshotDay,
  district: {
    name: DISTRICT.fullName,
    cdsCode: DISTRICT.cdsCode,
    boundaryBbox,
    boundarySchoolYear: boundaryFeature.properties.Year ?? null,
  },
  counts: {
    sites: sites.length,
    districtOperatedSites: districtSites.length,
    charterSites: sites.length - districtSites.length,
    programs: programs.length,
    mappedSites: sites.filter((site) => site.location).length,
    byStatus: {
      'district-confirmed': count('district-confirmed'),
      'source-verified': count('source-verified'),
      'needs-review': count('needs-review'),
      unverified: count('unverified'),
    },
  },
  sources: dataset.sources,
  basemap: basemapMeta
    ? {
        file: 'map-assets/basemap/basemap.pmtiles',
        buildId: basemapMeta.buildId ?? null,
        retrieved: day(basemapMeta.retrievedAt),
        osmDataTime: basemapMeta.archive?.['planetiler:osm:osmosisreplicationtime'] ?? null,
        tilesetVersion: basemapMeta.archive?.version ?? null,
        bbox: basemapMeta.bbox,
        maxZoom: basemapMeta.maxZoom,
        bytes: basemapMeta.bytes,
        attribution: SOURCES.protomaps.attribution,
      }
    : null,
  terrain: terrainMeta
    ? {
        file: 'map-assets/terrain/terrain.pmtiles',
        retrieved: day(terrainMeta.retrievedAt),
        bbox: terrainMeta.bbox,
        maxZoom: terrainMeta.maxZoom,
        bytes: terrainMeta.bytes,
      }
    : null,
};
writeJson(path.join(PATHS.processed, 'manifest.json'), manifest);

const report = {
  generatedAt: latestRetrieval,
  summary: manifest.counts,
  sites: sites.map((site) => ({
    id: site.id,
    name: site.name,
    category: site.category,
    operator: site.operator,
    status: site.verification.status,
    mapped: site.location !== null,
    coordinateSource: site.location?.source ?? null,
    notes: site.verification.notes,
  })),
  sharedCampuses,
  closeNeighbours,
  duplicateNames: duplicateNames.map(([key, ids]) => ({ key, siteIds: ids })),
  missingCoordinates: sites.filter((site) => !site.location).map((site) => site.id),
  programReviews: programs.flatMap((program) =>
    (program.notes ?? [])
      .filter((note) => note.startsWith('Review:'))
      .map((note) => ({ program: program.name, note })),
  ),
  districtListNotInDirectory: unmatchedListed,
  unlocatedDepartments: facilitiesSource.unlocated,
  excludedDirectoryRecords: excluded,
};
writeJson(path.join(PATHS.processed, 'verification-report.json'), report);

/* ------------------------------ human-readable report ------------------------------ */

const STATUS_LABEL: Record<VerificationStatus, string> = {
  'district-confirmed': 'District confirmed',
  'source-verified': 'Source verified',
  'needs-review': 'Needs review',
  unverified: 'Unverified',
};
const siteName = (id: string) => sites.find((site) => site.id === id)?.name ?? id;
const reviewSites = sites.filter(
  (site) =>
    site.verification.status === 'needs-review' || site.verification.status === 'unverified',
);

const md: string[] = [
  '# Data verification report',
  '',
  '> Generated by `npm run data:build`. Do not edit by hand; change the sources or `district/data/overrides/` and rebuild.',
  '',
  `Snapshot date: **${snapshotDay}** · District: **${DISTRICT.fullName}** (CDS ${DISTRICT.cdsCode})`,
  '',
  '## What "verified" means here',
  '',
  '- **Source verified**: the site is an active record in the CDE public schools directory, has a coordinate inside the CDE district boundary, the CDE directory and CDE GIS layer agree on the position, and (for district-run schools) the district lists it on its own website. These are automated checks against authoritative sources, not a site visit.',
  '- **Needs review**: the site is sourced, but at least one check failed or the position rests on something weaker than a CDE school record.',
  '- **Unverified**: no usable coordinate. Listed in the directory, not drawn on the map.',
  '- **District confirmed**: a district staff member confirmed it through `district/data/overrides/sites.overrides.json`.',
  '',
  '## Summary',
  '',
  '| Measure | Count |',
  '| --- | ---: |',
  `| Physical sites | ${sites.length} |`,
  `| District-operated sites | ${districtSites.length} |`,
  `| Charter school sites (not district-operated) | ${sites.length - districtSites.length} |`,
  `| Schools, programs and departments | ${programs.length} |`,
  `| Sites drawn on the map | ${manifest.counts.mappedSites} |`,
  ...(['district-confirmed', 'source-verified', 'needs-review', 'unverified'] as const).map(
    (status) => `| ${STATUS_LABEL[status]} | ${count(status)} |`,
  ),
  '',
  '## Records that need district staff review',
  '',
  ...(reviewSites.length === 0 ? ['None.', ''] : []),
  ...reviewSites.flatMap((site) => [
    `### ${site.name}`,
    '',
    `Status: ${STATUS_LABEL[site.verification.status]} · ${site.address.street}, ${site.address.city}`,
    '',
    ...site.verification.notes.map((note) => `- ${note}`),
    '',
  ]),
  ...(report.programReviews.length > 0
    ? [
        '### Departments',
        '',
        ...report.programReviews.map(
          (item) => `- **${item.program}**: ${item.note.replace(/^Review:\s*/, '')}`,
        ),
        '',
      ]
    : []),
  '## Departments with no published location',
  '',
  'These appear on the district website without a street address, so they are not on the map. Add them to `district/data/sources/district/facilities.json` once the location is confirmed.',
  '',
  ...(facilitiesSource.unlocated.length === 0
    ? ['None.']
    : facilitiesSource.unlocated.map(
        (entry) =>
          `- **${entry.name}**: ${entry.reason} ([source](${entry.source.url}), read ${entry.source.retrieved})`,
      )),
  '',
  '## District website and CDE directory compared',
  '',
  ...(unmatchedListed.length === 0
    ? ["Every school on the district's Our Schools page matches an active CDE record."]
    : unmatchedListed.map(
        (entry) => `- **${entry.name}** (listed under "${entry.group}"): ${entry.resolution}`,
      )),
  '',
  '## Shared campuses',
  '',
  ...(sharedCampuses.length === 0
    ? ['None found.']
    : [
        '| Site | Address | Programs | Coordinate spread |',
        '| --- | --- | --- | ---: |',
        ...sharedCampuses.map(
          (campus) =>
            `| ${siteName(campus.siteId)} | ${campus.address} | ${campus.programs.join(', ')} | ${campus.spreadMeters} m |`,
        ),
      ]),
  '',
  '## Possible duplicates and close neighbours',
  '',
  ...(duplicateNames.length === 0
    ? ['No two sites share a name.']
    : duplicateNames.map(([, ids]) => `- Same name: ${ids.join(', ')}`)),
  '',
  ...(closeNeighbours.length === 0
    ? [`No two sites are within ${CLOSE_NEIGHBOUR_M} m of each other.`]
    : [
        `Distinct sites within ${CLOSE_NEIGHBOUR_M} m of each other (check they are separate campuses; their map labels may crowd):`,
        '',
        ...closeNeighbours.map(
          (pair) => `- ${siteName(pair.a)} and ${siteName(pair.b)}: ${pair.meters} m`,
        ),
      ]),
  '',
  '## Missing coordinates',
  '',
  report.missingCoordinates.length === 0
    ? 'None.'
    : report.missingCoordinates.map((id) => `- ${siteName(id)}`).join('\n'),
  '',
  '## All sites',
  '',
  '| Site | Category | Operator | Status | Coordinate source |',
  '| --- | --- | --- | --- | --- |',
  ...sites.map(
    (site) =>
      `| ${site.name} | ${CATEGORY_DEFINITIONS[site.category].singular} | ${site.operator} | ${STATUS_LABEL[site.verification.status]} | ${site.location?.source ?? 'none'} |`,
  ),
  '',
  '## Directory records left out',
  '',
  `${excluded.length} closed or merged records in the CDE directory carry this district's code. They are not sites.`,
  '',
  '| CDS code | Name | Status | Closed | Note |',
  '| --- | --- | --- | --- | --- |',
  ...excluded.map(
    (row) =>
      `| ${row.cdsCode} | ${row.name} | ${row.status} | ${row.closed ?? ''} | ${row.note ?? ''} |`,
  ),
  '',
  '## Sources',
  '',
  ...dataset.sources.map(
    (source) =>
      `- **${source.title}**, ${source.publisher}. Retrieved ${source.retrieved}.${source.url ? ` ${source.url}` : ''}`,
  ),
  ...(manifest.basemap
    ? [
        `- **Basemap**: Protomaps build ${manifest.basemap.buildId}, OpenStreetMap data as of ${manifest.basemap.osmDataTime}. ${manifest.basemap.attribution}.`,
      ]
    : []),
  '',
];
writeFileSync(path.join(DISTRICT_DIR, 'verification-report.md'), md.join('\n'));

console.log(
  `Sites: ${sites.length} (${districtSites.length} district-operated, ${sites.length - districtSites.length} charter) · programs: ${programs.length}`,
);
console.log(
  `Status: ${(['district-confirmed', 'source-verified', 'needs-review', 'unverified'] as const).map((s) => `${STATUS_LABEL[s]} ${count(s)}`).join(' · ')}`,
);
console.log(
  `Shared campuses: ${sharedCampuses.length} · close neighbours: ${closeNeighbours.length} · excluded records: ${excluded.length}`,
);
