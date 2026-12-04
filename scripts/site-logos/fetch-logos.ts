/**
 * Fetches each district-run site's logo from that site's own public website
 * (needs open internet, so it runs in the pack's "Atlas data" workflow).
 *
 * For every district-operated site with a home page on the district's domain, the script reads the
 * page, picks the header logo (see lib/find-logo.ts), downloads it and saves it as
 * district/public/site-logos/<site-id>.<ext>. It writes what it found, and what it could not find,
 * to district/data/sources/district/site-logos.fetch-report.json.
 *
 * It does not edit district/public/site-logos/manifest.json. A person (or an agent that has looked
 * at every image) lists the good ones there; until then the app ignores the files.
 *
 * Everything fetched is untrusted: pages are read as text only, images must come from the
 * district's own hosts, must be real PNG, JPEG, WebP or SVG files, and must be small.
 *
 * Usage: npm run logos:fetch
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO_ROOT, SETTINGS, USER_AGENT } from '../data-import/config';
import { findLogoCandidates, sniffImage, type LogoCandidate } from './lib/find-logo';

const DOMAIN = SETTINGS.website.domain;
const DISTRICT_HOME = SETTINGS.website.home;
const DISTRICT_NAME = SETTINGS.name;
/** Pages may only be read from the district's domain. */
const isDistrictHost = (host: string) => host === DOMAIN || host.endsWith(`.${DOMAIN}`);
/** Images may only come from the district's domain or its website platform's file store. */
const isImageHost = (host: string) =>
  isDistrictHost(host) ||
  SETTINGS.logoImageHosts.some((allowed) =>
    allowed.startsWith('.') ? host.endsWith(allowed) : host === allowed,
  );
const MAX_PAGE_BYTES = 3 * 1024 * 1024;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const LOGO_DIR = path.join(REPO_ROOT, 'district/public/site-logos');
const REPORT = path.join(REPO_ROOT, 'district/data/sources/district/site-logos.fetch-report.json');

type SiteRecord = {
  id: string;
  name: string;
  shortName: string;
  operator: string;
  programIds: string[];
};
type ProgramRecord = { id: string; name: string; shortName: string; website?: string | null };
type Entry = {
  siteId: string;
  siteName: string;
  page?: string;
  finalPage?: string;
  ok: boolean;
  note: string;
  file?: string;
  source?: string;
  alt?: string;
  bytes?: number;
  sha256?: string;
  width?: number;
  height?: number;
  candidates?: LogoCandidate[];
  imagesOnPage?: number;
};

async function get(
  url: string,
  maxBytes: number,
): Promise<{ bytes: Uint8Array; finalUrl: string }> {
  const response = await fetch(url, {
    headers: { 'user-agent': USER_AGENT, accept: '*/*' },
    redirect: 'follow',
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.byteLength > maxBytes) throw new Error(`too large (${bytes.byteLength} bytes)`);
  return { bytes, finalUrl: response.url || url };
}

/** The site's home page: the primary school's own subdomain, or the district site for the office. */
function homePage(site: SiteRecord, programs: ProgramRecord[]): string | null {
  if (site.id === 'district-office') return DISTRICT_HOME;
  const website = programs.find((program) => program.id === site.programIds[0])?.website;
  if (!website) return null;
  try {
    const url = new URL(website);
    if (!isDistrictHost(url.hostname) || url.hostname === new URL(DISTRICT_HOME).hostname)
      return null;
    return `https://${url.hostname}/`;
  } catch {
    return null;
  }
}

async function fetchLogo(site: SiteRecord, programs: ProgramRecord[]): Promise<Entry> {
  const entry: Entry = { siteId: site.id, siteName: site.name, ok: false, note: '' };
  const page = homePage(site, programs);
  if (!page) return { ...entry, note: `No website of its own on ${DOMAIN}; skipped.` };
  entry.page = page;
  try {
    const { bytes: pageBytes, finalUrl } = await get(page, MAX_PAGE_BYTES);
    entry.finalPage = finalUrl;
    if (!isDistrictHost(new URL(finalUrl).hostname))
      return { ...entry, note: `The page redirected off the district's domain; skipped.` };
    const html = new TextDecoder().decode(pageBytes);
    entry.imagesOnPage = (html.match(/<img\b/gi) ?? []).length;
    const own = programs.filter((program) => site.programIds.includes(program.id));
    const names =
      site.id === 'district-office'
        ? [DISTRICT_NAME, SETTINGS.shortName, SETTINGS.abbreviation]
        : [
            site.name,
            site.shortName,
            ...own.flatMap((program) => [program.name, program.shortName]),
          ];
    const candidates = findLogoCandidates(html, finalUrl, names);
    entry.candidates = candidates.slice(0, 6);
    const pick = candidates.find((candidate) => isImageHost(new URL(candidate.src).hostname));
    if (!pick)
      return {
        ...entry,
        note:
          candidates.length > 0
            ? 'Logo candidates were found, but none on an allowed host.'
            : 'No image on the page looked like a logo.',
      };
    const { bytes } = await get(pick.src, MAX_IMAGE_BYTES);
    const kind = sniffImage(bytes);
    if (!kind)
      return { ...entry, source: pick.src, note: 'The file is not a PNG, JPEG, WebP or SVG.' };
    const file = `${site.id}.${kind.extension}`;
    writeFileSync(path.join(LOGO_DIR, file), bytes);
    return {
      ...entry,
      ok: true,
      note: pick.reasons.join('; '),
      file,
      source: pick.src,
      alt: pick.alt,
      bytes: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      width: kind.width,
      height: kind.height,
    };
  } catch (error) {
    return { ...entry, note: `Failed: ${error instanceof Error ? error.message : String(error)}` };
  }
}

async function main(): Promise<void> {
  const dataset = JSON.parse(
    readFileSync(path.join(REPO_ROOT, 'district/data/processed/sites.json'), 'utf8'),
  ) as { sites: SiteRecord[]; programs: ProgramRecord[] };
  mkdirSync(LOGO_DIR, { recursive: true });
  const entries: Entry[] = [];
  // One site at a time: these are small school web servers, not an API.
  for (const site of dataset.sites.filter((candidate) => candidate.operator === 'district')) {
    const entry = await fetchLogo(site, dataset.programs);
    entries.push(entry);
    console.log(`${entry.ok ? 'ok  ' : 'skip'} ${site.id}: ${entry.file ?? entry.note}`);
  }
  mkdirSync(path.dirname(REPORT), { recursive: true });
  writeFileSync(
    REPORT,
    `${JSON.stringify(
      {
        fetchedAt: new Date().toISOString(),
        note: "Logos read from the header of each site's own public website. Review every image before listing it in district/public/site-logos/manifest.json.",
        fetched: entries.filter((entry) => entry.ok).length,
        entries,
      },
      null,
      2,
    )}\n`,
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
