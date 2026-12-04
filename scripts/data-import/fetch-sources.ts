/**
 * Data pipeline, step 1 of 3: FETCH (needs open internet).
 *
 * Downloads the authoritative public sources, filters them to the district and writes
 * raw snapshots under district/data/sources/ and district/public/map-assets/. Every snapshot gets a
 * sibling *.meta.json recording where it came from, when, and a SHA-256 of the bytes.
 *
 * This step never invents data: a source that cannot be reached is recorded as failed
 * in district/data/sources/_fetch-log.json and the later steps report the gap.
 *
 * All downloaded content is treated as untrusted input: it is parsed as data only,
 * size-limited, and never executed.
 *
 * Usage: npm run data:fetch [-- --only=pubschls,boundary,sites,basemap,terrain,geocode]
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BASEMAP, DISTRICT, PATHS, REPO_ROOT, SOURCES, USER_AGENT } from './config';

type StepResult = { step: string; ok: boolean; detail: string; error?: string };
type Bbox = [number, number, number, number];

const MAX_DOWNLOAD_BYTES = 80 * 1024 * 1024;
const now = new Date();
const retrievedAt = now.toISOString();
const results: StepResult[] = [];

const only = process.argv
  .find((a) => a.startsWith('--only='))
  ?.slice('--only='.length)
  .split(',');
const wants = (step: string) => !only || only.includes(step);

function rel(p: string): string {
  return path.relative(REPO_ROOT, p);
}

function sha256(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function writeWithMeta(file: string, data: Buffer | string, meta: Record<string, unknown>): void {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
  const bytes = typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength;
  writeFileSync(
    `${file}.meta.json`,
    `${JSON.stringify({ file: path.basename(file), retrievedAt, bytes, sha256: sha256(data), ...meta }, null, 2)}\n`,
  );
}

async function download(url: string, accept = '*/*'): Promise<Buffer> {
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: accept },
    redirect: 'follow',
    signal: AbortSignal.timeout(180_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} ${response.statusText} for ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.byteLength > MAX_DOWNLOAD_BYTES) {
    throw new Error(`Response from ${url} is larger than the ${MAX_DOWNLOAD_BYTES} byte limit`);
  }
  return buffer;
}

function decodeText(buffer: Buffer): { text: string; encoding: string } {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(buffer), encoding: 'utf-8' };
  } catch {
    return { text: new TextDecoder('windows-1252').decode(buffer), encoding: 'windows-1252' };
  }
}

async function runStep(step: string, fn: () => Promise<string>): Promise<void> {
  if (!wants(step)) return;
  process.stdout.write(`\n▸ ${step}\n`);
  try {
    const detail = await fn();
    results.push({ step, ok: true, detail });
    console.log(`  ✓ ${detail}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    results.push({ step, ok: false, detail: 'failed', error: message });
    console.error(`  ✗ ${message}`);
  }
}

/* ------------------------------------------------------------------ */
/* 1. CDE public schools directory                                     */
/* ------------------------------------------------------------------ */

async function fetchPublicSchools(): Promise<string> {
  const source = SOURCES.cdePublicSchools;
  const { text, encoding } = decodeText(await download(source.url, 'text/plain,*/*'));
  const lines = text.split(/\r?\n/).filter((line) => line.length > 0);
  const header = lines[0];
  if (!header || !header.includes('CDSCode')) {
    throw new Error(`Unexpected file layout: first line is "${(header ?? '').slice(0, 120)}"`);
  }
  const columns = header.split('\t').map((c) => c.replace(/^"|"$/g, ''));
  const cdsIndex = columns.indexOf('CDSCode');
  const countyIndex = columns.indexOf('County');
  const cell = (line: string, index: number) =>
    (line.split('\t')[index] ?? '').replace(/^"|"$/g, '');

  const district = lines
    .slice(1)
    .filter((line) => cell(line, cdsIndex).startsWith(DISTRICT.cdCode));
  const county = lines.slice(1).filter((line) => cell(line, countyIndex) === DISTRICT.county);
  if (district.length === 0) throw new Error(`No rows found for CD code ${DISTRICT.cdCode}`);

  const common = {
    source: source.id,
    title: source.title,
    publisher: source.publisher,
    url: source.url,
    documentation: source.documentation,
    sourceEncoding: encoding,
    totalRowsInSourceFile: lines.length - 1,
    columns,
  };
  const dir = path.join(PATHS.sources, 'cde');
  writeWithMeta(path.join(dir, 'pubschls-district.tsv'), `${[header, ...district].join('\n')}\n`, {
    ...common,
    filter: `CDSCode starts with ${DISTRICT.cdCode}`,
    rows: district.length,
  });
  writeWithMeta(path.join(dir, 'pubschls-county.tsv'), `${[header, ...county].join('\n')}\n`, {
    ...common,
    filter: `County = ${DISTRICT.county}`,
    rows: county.length,
    note: 'Context only: used to recognise public schools inside the district area that the district does not operate.',
  });
  return `${district.length} district rows, ${county.length} ${DISTRICT.county} County rows (of ${lines.length - 1} statewide)`;
}

/* ------------------------------------------------------------------ */
/* 2 + 3. CDE ArcGIS layers (district boundary, school points)         */
/* ------------------------------------------------------------------ */

type ArcgisField = { name: string; type: string; alias?: string };
type ArcgisLayerInfo = {
  name?: string;
  fields?: ArcgisField[];
  copyrightText?: string;
  description?: string;
  editingInfo?: { lastEditDate?: number; dataLastEditDate?: number };
};
type FeatureCollection = {
  type: 'FeatureCollection';
  features: { type: 'Feature'; properties: Record<string, unknown>; geometry: unknown }[];
};

async function arcgisLayerInfo(layerUrl: string): Promise<ArcgisLayerInfo> {
  const info = JSON.parse(
    (await download(`${layerUrl}?f=json`, 'application/json')).toString('utf-8'),
  );
  if (info.error) throw new Error(`ArcGIS error: ${JSON.stringify(info.error)}`);
  return info as ArcgisLayerInfo;
}

async function arcgisQuery(
  layerUrl: string,
  params: Record<string, string>,
): Promise<FeatureCollection> {
  const query = new URLSearchParams({ outFields: '*', outSR: '4326', f: 'geojson', ...params });
  const body = JSON.parse(
    (await download(`${layerUrl}/query?${query}`, 'application/json')).toString('utf-8'),
  );
  if (body.error) throw new Error(`ArcGIS query error: ${JSON.stringify(body.error)}`);
  if (body.type !== 'FeatureCollection' || !Array.isArray(body.features)) {
    throw new Error('ArcGIS query did not return a GeoJSON FeatureCollection');
  }
  return body as FeatureCollection;
}

function findField(info: ArcgisLayerInfo, pattern: RegExp): string | undefined {
  return info.fields?.find((f) => pattern.test(f.name))?.name;
}

/** Where-clauses to try, most specific first, based on which fields the layer really has. */
function districtWhereClauses(info: ArcgisLayerInfo, kind: 'district' | 'schools'): string[] {
  const clauses: string[] = [];
  const cds = findField(info, /^cds_?code$/i);
  const cd = findField(info, /^cd_?code$/i);
  const districtName = findField(info, /^district_?name$/i) ?? findField(info, /^district$/i);
  if (kind === 'district') {
    if (cds) clauses.push(`${cds} = '${DISTRICT.cdsCode}'`);
    if (cd) clauses.push(`${cd} = '${DISTRICT.cdCode}'`);
    if (districtName) clauses.push(`${districtName} = '${DISTRICT.name}'`);
  } else {
    if (cds) clauses.push(`${cds} LIKE '${DISTRICT.cdCode}%'`);
    if (cd) clauses.push(`${cd} = '${DISTRICT.cdCode}'`);
    if (districtName) clauses.push(`${districtName} = '${DISTRICT.name}'`);
  }
  return clauses;
}

function bboxOfGeometry(geometry: unknown): Bbox {
  const bbox: Bbox = [Infinity, Infinity, -Infinity, -Infinity];
  const visit = (node: unknown): void => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === 'number' && typeof node[1] === 'number') {
      bbox[0] = Math.min(bbox[0], node[0]);
      bbox[1] = Math.min(bbox[1], node[1]);
      bbox[2] = Math.max(bbox[2], node[0]);
      bbox[3] = Math.max(bbox[3], node[1]);
      return;
    }
    node.forEach(visit);
  };
  visit((geometry as { coordinates?: unknown })?.coordinates);
  if (!Number.isFinite(bbox[0])) throw new Error('Geometry has no coordinates');
  return bbox;
}

function layerMeta(
  source: { id: string; title: string; publisher: string; url: string; documentation: string },
  info: ArcgisLayerInfo,
) {
  const lastEdit = info.editingInfo?.dataLastEditDate ?? info.editingInfo?.lastEditDate;
  return {
    source: source.id,
    title: source.title,
    publisher: source.publisher,
    url: source.url,
    documentation: source.documentation,
    layerName: info.name ?? null,
    layerCopyrightText: info.copyrightText ?? null,
    layerLastEdited: lastEdit ? new Date(lastEdit).toISOString() : null,
    fields: info.fields?.map((f) => f.name) ?? [],
  };
}

let districtBbox: Bbox | undefined;

async function fetchDistrictBoundary(): Promise<string> {
  const source = SOURCES.cdeDistrictAreas;
  const info = await arcgisLayerInfo(source.url);
  const clauses = districtWhereClauses(info, 'district');
  if (clauses.length === 0) {
    throw new Error(
      `No usable identifier field. Layer fields: ${info.fields?.map((f) => f.name).join(', ')}`,
    );
  }
  let collection: FeatureCollection | undefined;
  let usedWhere = '';
  for (const where of clauses) {
    const candidate = await arcgisQuery(source.url, { where, geometryPrecision: '6' });
    if (candidate.features.length === 1) {
      collection = candidate;
      usedWhere = where;
      break;
    }
    console.log(`  · where "${where}" returned ${candidate.features.length} features`);
  }
  if (!collection) throw new Error('No where-clause returned exactly one district feature');

  const feature = collection.features[0]!;
  districtBbox = bboxOfGeometry(feature.geometry);
  const dir = path.join(PATHS.sources, 'cde');
  writeWithMeta(path.join(dir, 'district-area.geojson'), `${JSON.stringify(collection)}\n`, {
    ...layerMeta(source, info),
    vintage: source.vintage,
    where: usedWhere,
    bbox: districtBbox,
  });

  // Neighbouring districts give geographic context; failure here is not fatal.
  try {
    const [w, s, e, n] = districtBbox;
    const neighbours = await arcgisQuery(source.url, {
      where: '1=1',
      geometry: `${w},${s},${e},${n}`,
      geometryType: 'esriGeometryEnvelope',
      inSR: '4326',
      spatialRel: 'esriSpatialRelIntersects',
      geometryPrecision: '5',
    });
    writeWithMeta(
      path.join(dir, 'district-areas-neighbours.geojson'),
      `${JSON.stringify(neighbours)}\n`,
      {
        ...layerMeta(source, info),
        vintage: source.vintage,
        where: `intersects bbox ${districtBbox.join(',')}`,
        features: neighbours.features.length,
      },
    );
  } catch (error) {
    console.log(
      `  · neighbouring districts skipped: ${error instanceof Error ? error.message : error}`,
    );
  }
  return `boundary saved (${usedWhere}); bbox ${districtBbox.map((v) => v.toFixed(4)).join(', ')}`;
}

async function fetchSchoolSites(): Promise<string> {
  const source = SOURCES.cdeSchoolSites;
  const info = await arcgisLayerInfo(source.url);
  const clauses = districtWhereClauses(info, 'schools');
  if (clauses.length === 0) {
    throw new Error(
      `No usable identifier field. Layer fields: ${info.fields?.map((f) => f.name).join(', ')}`,
    );
  }
  for (const where of clauses) {
    const collection = await arcgisQuery(source.url, { where });
    if (collection.features.length > 0) {
      writeWithMeta(
        path.join(PATHS.sources, 'cde', 'school-sites.geojson'),
        `${JSON.stringify(collection)}\n`,
        {
          ...layerMeta(source, info),
          vintage: source.vintage,
          where,
          features: collection.features.length,
        },
      );
      return `${collection.features.length} school points (${where})`;
    }
    console.log(`  · where "${where}" returned 0 features`);
  }
  throw new Error('No where-clause returned any school points');
}

/* ------------------------------------------------------------------ */
/* 4 + 5. Basemap and terrain extracts (PMTiles)                       */
/* ------------------------------------------------------------------ */

function loadSavedDistrictBbox(): Bbox | undefined {
  const metaFile = path.join(PATHS.sources, 'cde', 'district-area.geojson.meta.json');
  if (!existsSync(metaFile)) return undefined;
  const bbox = JSON.parse(readFileSync(metaFile, 'utf-8')).bbox;
  return Array.isArray(bbox) && bbox.length === 4 ? (bbox as Bbox) : undefined;
}

function extractBbox(): { bbox: Bbox; basis: string } {
  const district = districtBbox ?? loadSavedDistrictBbox();
  if (!district)
    return {
      bbox: BASEMAP.fallbackBbox,
      basis: 'fallback rectangle (district boundary unavailable)',
    };
  const m = BASEMAP.bboxMarginDeg;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return {
    bbox: [
      round(district[0] - m),
      round(district[1] - m),
      round(district[2] + m),
      round(district[3] + m),
    ],
    basis: `district boundary bbox + ${m}° margin`,
  };
}

function requirePmtilesCli(): void {
  const probe = spawnSync('pmtiles', ['version'], { encoding: 'utf-8' });
  if (probe.error) {
    throw new Error(
      'The `pmtiles` CLI is not on PATH. Install it from https://github.com/protomaps/go-pmtiles/releases (see docs/data-sources/README.md).',
    );
  }
}

async function latestProtomapsBuild(): Promise<{ id: string; url: string }> {
  // Daily builds are published as <base>/YYYYMMDD.pmtiles and kept for about a week.
  for (let daysBack = 0; daysBack <= 9; daysBack += 1) {
    const day = new Date(now.getTime() - daysBack * 86_400_000);
    const id = day.toISOString().slice(0, 10).replaceAll('-', '');
    const url = `${SOURCES.protomaps.buildsBaseUrl}/${id}.pmtiles`;
    try {
      const head = await fetch(url, {
        method: 'HEAD',
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(30_000),
      });
      if (head.ok) return { id, url };
    } catch {
      // try the previous day
    }
  }
  throw new Error('No Protomaps daily build found in the last 10 days');
}

function pmtilesShow(file: string): Record<string, string> {
  const summary: Record<string, string> = {};
  let output: string;
  try {
    output = execFileSync('pmtiles', ['show', file], { encoding: 'utf-8' });
  } catch {
    return summary;
  }
  for (const line of output.split('\n')) {
    const match = line.match(/^([A-Za-z][\w :.-]*?):\s+(.*)$/) ?? line.match(/^([\w:.-]+)\s+(.+)$/);
    if (match?.[1] && match[2]) summary[match[1].trim()] = match[2].trim();
  }
  return summary;
}

async function fetchBasemap(): Promise<string> {
  requirePmtilesCli();
  const { bbox, basis } = extractBbox();
  const build = await latestProtomapsBuild();
  mkdirSync(path.dirname(BASEMAP.outFile), { recursive: true });
  const args = [
    'extract',
    build.url,
    BASEMAP.outFile,
    `--bbox=${bbox.join(',')}`,
    `--maxzoom=${BASEMAP.maxZoom}`,
  ];
  console.log(`  · pmtiles ${args.join(' ')}`);
  const run = spawnSync('pmtiles', args, { stdio: 'inherit', timeout: 25 * 60_000 });
  if (run.status !== 0) throw new Error(`pmtiles extract exited with status ${run.status}`);
  const bytes = statSync(BASEMAP.outFile).size;
  const source = SOURCES.protomaps;
  writeFileSync(
    `${BASEMAP.outFile}.meta.json`,
    `${JSON.stringify(
      {
        file: path.basename(BASEMAP.outFile),
        retrievedAt,
        bytes,
        sha256: sha256(readFileSync(BASEMAP.outFile)),
        source: source.id,
        title: source.title,
        publisher: source.publisher,
        url: build.url,
        buildId: build.id,
        documentation: source.documentation,
        attribution: source.attribution,
        license: source.license,
        bbox,
        bboxBasis: basis,
        maxZoom: BASEMAP.maxZoom,
        archive: pmtilesShow(BASEMAP.outFile),
      },
      null,
      2,
    )}\n`,
  );
  return `build ${build.id}, ${(bytes / 1_048_576).toFixed(1)} MB → ${rel(BASEMAP.outFile)} (${basis})`;
}

async function fetchTerrain(): Promise<string> {
  requirePmtilesCli();
  const { bbox, basis } = extractBbox();
  const source = SOURCES.mapterhorn;
  mkdirSync(path.dirname(BASEMAP.demFile), { recursive: true });
  const args = [
    'extract',
    source.url,
    BASEMAP.demFile,
    `--bbox=${bbox.join(',')}`,
    `--maxzoom=${BASEMAP.demMaxZoom}`,
  ];
  console.log(`  · pmtiles ${args.join(' ')}`);
  const run = spawnSync('pmtiles', args, { stdio: 'inherit', timeout: 15 * 60_000 });
  if (run.status !== 0) throw new Error(`pmtiles extract exited with status ${run.status}`);
  const bytes = statSync(BASEMAP.demFile).size;
  writeFileSync(
    `${BASEMAP.demFile}.meta.json`,
    `${JSON.stringify(
      {
        file: path.basename(BASEMAP.demFile),
        retrievedAt,
        bytes,
        sha256: sha256(readFileSync(BASEMAP.demFile)),
        source: source.id,
        title: source.title,
        publisher: source.publisher,
        url: source.url,
        documentation: source.documentation,
        bbox,
        bboxBasis: basis,
        maxZoom: BASEMAP.demMaxZoom,
        archive: pmtilesShow(BASEMAP.demFile),
        note: 'Optional layer. Review Mapterhorn source attribution before publishing terrain-derived output.',
      },
      null,
      2,
    )}\n`,
  );
  return `${(bytes / 1_048_576).toFixed(1)} MB → ${rel(BASEMAP.demFile)}`;
}

/* ------------------------------------------------------------------ */
/* 6. Geocode district facilities that are not in the CDE directory    */
/* ------------------------------------------------------------------ */

type FacilitySource = {
  facilities: {
    id: string;
    address: { street: string; city: string; state: string; postalCode: string };
  }[];
};
type GeocodeCache = Record<
  string,
  { query: string; retrievedAt: string; benchmark: string; matches: unknown[] }
>;

async function geocodeFacilities(): Promise<string> {
  const facilitiesFile = path.join(PATHS.sources, 'district', 'facilities.json');
  if (!existsSync(facilitiesFile))
    return 'no district/data/sources/district/facilities.json yet; nothing to geocode';
  const { facilities } = JSON.parse(readFileSync(facilitiesFile, 'utf-8')) as FacilitySource;
  const cacheFile = path.join(PATHS.sources, 'geocode', 'census-geocoder.json');
  const cache: GeocodeCache = existsSync(cacheFile)
    ? JSON.parse(readFileSync(cacheFile, 'utf-8'))
    : {};
  const benchmark = 'Public_AR_Current';
  let looked = 0;
  for (const facility of facilities) {
    const { street, city, state, postalCode } = facility.address;
    const query = `${street}, ${city}, ${state} ${postalCode}`;
    if (cache[query]?.matches?.length) continue;
    const params = new URLSearchParams({ address: query, benchmark, format: 'json' });
    const body = JSON.parse(
      (await download(`${SOURCES.censusGeocoder.url}?${params}`, 'application/json')).toString(
        'utf-8',
      ),
    );
    const matches = body?.result?.addressMatches;
    cache[query] = {
      query,
      retrievedAt,
      benchmark,
      matches: Array.isArray(matches) ? matches : [],
    };
    looked += 1;
  }
  writeWithMeta(cacheFile, `${JSON.stringify(cache, null, 2)}\n`, {
    source: SOURCES.censusGeocoder.id,
    title: SOURCES.censusGeocoder.title,
    publisher: SOURCES.censusGeocoder.publisher,
    url: SOURCES.censusGeocoder.url,
    documentation: SOURCES.censusGeocoder.documentation,
    note: 'Geocoded positions are street-range interpolations, not surveyed points. Sites that rely on them stay flagged for district review.',
  });
  return `${looked} new lookups, ${Object.keys(cache).length} addresses cached`;
}

/* ------------------------------------------------------------------ */

await runStep('pubschls', fetchPublicSchools);
await runStep('boundary', fetchDistrictBoundary);
await runStep('sites', fetchSchoolSites);
await runStep('geocode', geocodeFacilities);
await runStep('basemap', fetchBasemap);
await runStep('terrain', fetchTerrain);

mkdirSync(PATHS.sources, { recursive: true });
writeFileSync(
  path.join(PATHS.sources, '_fetch-log.json'),
  `${JSON.stringify({ ranAt: retrievedAt, node: process.version, results }, null, 2)}\n`,
);

const required = ['pubschls', 'boundary', 'basemap'];
const failedRequired = results.filter((r) => !r.ok && required.includes(r.step));
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} steps succeeded.`);
if (failedRequired.length > 0) {
  console.error(`Required steps failed: ${failedRequired.map((r) => r.step).join(', ')}`);
  process.exitCode = 1;
}
