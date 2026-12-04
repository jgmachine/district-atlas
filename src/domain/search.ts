import { categoryLabel } from './categories';
import type { Program, Site } from './site';

const normalize = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\bjr\b\.?/g, 'junior')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

type Indexed = { site: Site; name: string; fields: string[] };

export type SiteSearch = (query: string) => Site[];

/**
 * Builds a search over sites and the programs located at them. Every word typed
 * must appear somewhere (name, program, address, category, CDS code); name matches
 * rank first, and matches at the start of a word beat matches in the middle.
 */
export function createSiteSearch(sites: Site[], programs: Program[]): SiteSearch {
  const byId = new Map(programs.map((program) => [program.id, program]));
  const index: Indexed[] = sites.map((site) => {
    const located = site.programIds
      .map((id) => byId.get(id))
      .filter((p): p is Program => p !== undefined);
    return {
      site,
      name: normalize(`${site.name} ${site.shortName}`),
      fields: [
        normalize(
          located.map((p) => `${p.name} ${p.shortName} ${p.directoryName ?? ''}`).join(' '),
        ),
        normalize(`${site.address.street} ${site.address.city} ${site.address.postalCode}`),
        normalize(categoryLabel(site.category)),
        located.map((p) => p.externalIds.cdsCode ?? '').join(' '),
      ],
    };
  });

  return (query) => {
    const tokens = normalize(query).split(' ').filter(Boolean);
    if (tokens.length === 0) return [];
    const scored: { site: Site; score: number }[] = [];
    for (const entry of index) {
      let score = 0;
      let matchedAll = true;
      for (const token of tokens) {
        const inName = entry.name.includes(token);
        const wordStart = new RegExp(`(^| )${token}`).test(entry.name);
        const elsewhere = entry.fields.some((field) => field.includes(token));
        if (!inName && !elsewhere) {
          matchedAll = false;
          break;
        }
        score += wordStart ? 6 : inName ? 3 : 1;
      }
      if (matchedAll) scored.push({ site: entry.site, score });
    }
    return scored
      .sort((a, b) => b.score - a.score || a.site.shortName.localeCompare(b.site.shortName))
      .map((s) => s.site);
  };
}
