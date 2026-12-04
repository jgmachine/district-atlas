/**
 * Pure helpers that turn raw CDE directory rows into the canonical model.
 * No file or network access here, so everything is unit-testable.
 */
import type { SiteCategory } from '../../../src/domain/categories';

export type CdeRow = Record<string, string>;

const NO_DATA = new Set(['', 'no data', 'n/a']);

/** CDE writes "No Data" where a value is absent. */
export function value(row: CdeRow, column: string): string | undefined {
  const raw = (row[column] ?? '').trim();
  return NO_DATA.has(raw.toLowerCase()) ? undefined : raw;
}

export function parseTsv(text: string): CdeRow[] {
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const header = lines[0];
  if (!header) return [];
  const unquote = (cell: string) => cell.replace(/^"(.*)"$/, '$1').trim();
  const columns = header.split('\t').map(unquote);
  return lines.slice(1).map((line) => {
    const cells = line.split('\t').map(unquote);
    return Object.fromEntries(columns.map((column, index) => [column, cells[index] ?? '']));
  });
}

export function slugify(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * "Lincoln (Abraham L.) Junior High" → "Abraham L. Lincoln Junior High";
 * "Valley View High (Continuation)" → "Valley View High".
 */
export function cleanCdeName(name: string): string {
  const personal = name.match(/^(\S+) \(([^)]+\.)\) (.+)$/);
  if (personal) return `${personal[2]} ${personal[1]} ${personal[3]}`;
  return name
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

const NAME_NOISE = new Set([
  'school',
  'elementary',
  'the',
  'for',
  'of',
  'and',
  'avenue',
  'early',
  'learning',
  'center',
]);

/**
 * Order-free key used to match a CDE school name with the district's own name for it.
 * Level words are kept so "Lincoln High" and "Lincoln Junior High" stay distinct.
 */
export function nameKey(name: string): string {
  return name
    .replace(/\([^)]*\)/g, ' ')
    .toLowerCase()
    .replace(/\bjr\b\.?/g, 'junior')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 0 && !NAME_NOISE.has(token))
    .sort()
    .join(' ');
}

/** Short label for map markers: "Maple Elementary School" → "Maple". */
export function shortNameFor(name: string): string {
  const short = name
    .replace(/\s+Elementary( School)?$/i, '')
    .replace(/\s+School$/i, '')
    .replace(/\s+Junior High$/i, ' Jr. High')
    .trim();
  return short.length > 0 ? short : name;
}

const STREET_ABBREVIATIONS: Record<string, string> = {
  avenue: 'ave',
  street: 'st',
  road: 'rd',
  drive: 'dr',
  court: 'ct',
  way: 'way',
  boulevard: 'blvd',
  lane: 'ln',
  north: 'n',
  south: 's',
  east: 'e',
  west: 'w',
  first: '1st',
  second: '2nd',
  third: '3rd',
  fourth: '4th',
  fifth: '5th',
  sixth: '6th',
  seventh: '7th',
  eighth: '8th',
  ninth: '9th',
  tenth: '10th',
  eleventh: '11th',
  twelfth: '12th',
};

/** Normalised street + city, used to recognise programs that share one campus. */
export function addressKey(street: string, city: string): string {
  const withoutUnit = street.replace(/,?\s*(suite|ste\.?|unit|room|rm\.?|#)\s*[\w-]+.*$/i, '');
  const tokens = withoutUnit
    .toLowerCase()
    .replace(/[.,]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 0 && token !== 'the')
    .map((token) => STREET_ABBREVIATIONS[token] ?? token);
  return `${tokens.join('-')}|${slugify(city)}`;
}

const ALTERNATIVE_OPTIONS = new Set(['CON', 'COMMDAY', 'OPP', 'COMM', 'JUV', 'HOMHOS']);

/**
 * Category from CDE fields. The instructional level decides for ordinary schools;
 * the education option decides for alternative programmes. Two elementary schools
 * are coded "Alternative School of Choice" by CDE yet serve K-5 neighbourhoods, so
 * the level wins unless the school spans elementary through high.
 */
export function categoryFor(row: CdeRow): SiteCategory {
  if (value(row, 'Charter') === 'Y') return 'charter';
  const option = value(row, 'EdOpsCode');
  const level = value(row, 'EILCode');
  if (option && ALTERNATIVE_OPTIONS.has(option)) return 'alternative';
  if (option === 'SPEC' || option === 'SPECON' || option === 'SPEDATP') return 'special-services';
  switch (level) {
    case 'ELEM':
      return 'elementary';
    case 'INTMIDJR':
      return 'junior-high';
    case 'HS':
      return 'high';
    case 'PS':
      return 'early-childhood';
    case 'ELEMHIGH':
      return 'alternative';
    default:
      return 'other-district';
  }
}

/** Adds a scheme when CDE lists a bare host; returns undefined for unusable values. */
export function normalizeUrl(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  try {
    const url = new URL(candidate);
    return url.hostname.includes('.') ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** "5308913000" or "(530) 891-3000" → "(530) 891-3000". Anything else is returned trimmed. */
export function formatPhone(raw: string | undefined, extension?: string): string | undefined {
  if (!raw) return undefined;
  const digits = raw.replace(/\D/g, '');
  const base =
    digits.length === 10
      ? `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`
      : raw.trim();
  return extension ? `${base} ext. ${extension}` : base;
}

/** MM/DD/YYYY → YYYY-MM-DD. */
export function isoFromUsDate(raw: string | undefined): string | undefined {
  const match = raw?.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return match
    ? `${match[3]}-${match[1]!.padStart(2, '0')}-${match[2]!.padStart(2, '0')}`
    : undefined;
}
