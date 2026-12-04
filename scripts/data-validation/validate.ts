/**
 * Data pipeline, step 3 of 3: VALIDATE.
 *
 * Re-reads the processed files exactly as the application will and fails loudly if
 * they break the canonical schema or basic geographic sanity. Run in CI and after
 * every data refresh. Passing this script means the files are well-formed; it does
 * not mean a person has confirmed them (see district/verification-report.md).
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { SitesDatasetSchema } from '../../src/domain/site';
import { bboxContains, expandBbox, type Bbox, type PolygonalGeometry } from '../../src/lib/geo';
import { PATHS } from '../data-import/config';

const problems: string[] = [];
const warnings: string[] = [];
const read = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf-8')) as T;

const sitesFile = path.join(PATHS.processed, 'sites.json');
const boundaryFile = path.join(PATHS.processed, 'district-boundary.geojson');
const manifestFile = path.join(PATHS.processed, 'manifest.json');
const registryFile = path.join(PATHS.registry, 'site-ids.json');

for (const file of [sitesFile, boundaryFile, manifestFile, registryFile]) {
  if (!existsSync(file)) problems.push(`Missing ${path.relative(process.cwd(), file)}`);
}
if (problems.length === 0) {
  const result = SitesDatasetSchema.safeParse(read(sitesFile));
  if (!result.success) {
    for (const issue of result.error.issues)
      problems.push(`sites.json ${issue.path.join('.')}: ${issue.message}`);
  } else {
    const dataset = result.data;
    const boundary = read<{ bbox?: Bbox; geometry: PolygonalGeometry }>(boundaryFile);
    if (!boundary.bbox || !['Polygon', 'MultiPolygon'].includes(boundary.geometry?.type)) {
      problems.push('district-boundary.geojson must be a polygon feature with a bbox');
    } else {
      // Charter schools may sit just outside the service area; allow a generous margin.
      const region = expandBbox(boundary.bbox, 0.5);
      for (const site of dataset.sites) {
        if (
          site.location &&
          !bboxContains(region, [site.location.longitude, site.location.latitude])
        ) {
          problems.push(`Site "${site.id}" has a coordinate far outside the district region`);
        }
        if (!site.location)
          warnings.push(`Site "${site.id}" has no coordinate and will not be drawn`);
        if (site.verification.status === 'source-verified' && !site.verification.lastVerified) {
          problems.push(`Site "${site.id}" is source-verified but has no verification date`);
        }
      }
      const manifest = read<{ basemap: { bbox: Bbox } | null }>(manifestFile);
      if (!manifest.basemap) warnings.push('No basemap extract recorded in the manifest');
      else {
        const [w, s, e, n] = manifest.basemap.bbox;
        const [bw, bs, be, bn] = boundary.bbox;
        if (bw < w || bs < s || be > e || bn > n)
          problems.push('The basemap extract does not cover the whole district boundary');
      }
    }
    const registry = read<{ sites: Record<string, string>; programs: Record<string, string> }>(
      registryFile,
    );
    const registeredSites = new Set(Object.values(registry.sites));
    const registeredPrograms = new Set(Object.values(registry.programs));
    for (const site of dataset.sites)
      if (!registeredSites.has(site.id))
        problems.push(`Site id "${site.id}" is missing from the id registry`);
    for (const program of dataset.programs)
      if (!registeredPrograms.has(program.id))
        problems.push(`Program id "${program.id}" is missing from the id registry`);
    if (dataset.sites.length === 0) problems.push('The dataset contains no sites');
    console.log(`Validated ${dataset.sites.length} sites and ${dataset.programs.length} programs.`);
  }
}

for (const warning of warnings) console.warn(`warning: ${warning}`);
if (problems.length > 0) {
  for (const problem of problems) console.error(`error: ${problem}`);
  process.exit(1);
}
console.log('Data validation passed.');
