/**
 * Optional school and site logos.
 *
 * The logos belong to the district and its schools. The files in the district pack's public/site-logos/ were
 * read from each school's own public website (see the README in that folder), and
 * manifest.json there lists the ones that have been reviewed. The app shows each listed
 * logo on the site's profile, in the Display Mode tour and on the map. A site that is not
 * listed simply has no logo.
 *
 * The manifest is read at run time, so logos can be added to a deployed copy without a
 * rebuild. It is treated as untrusted input: only plain file names in that folder are
 * accepted, never paths or links to other hosts.
 */
import { useEffect, useState } from 'react';
import { z } from 'zod';
import { getSite } from '@/integrations/publicData';

const LOGO_FOLDER = `${import.meta.env.BASE_URL}site-logos/`;

const IMAGE_FILE = /^[a-z0-9][a-z0-9._-]*\.(svg|png|webp|jpg|jpeg)$/;

export const LogoManifestSchema = z.object({
  logos: z.record(
    z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    z.object({
      /** The logo as the school publishes it, usually an emblem with the name beside it. */
      file: z.string().regex(IMAGE_FILE),
      /** A square cut of just the emblem, for map badges and small tiles. */
      emblem: z.string().regex(IMAGE_FILE).optional(),
      /** The page the logo was read from. */
      source: z.string().optional(),
      /** Who provided the file and when, for the record. */
      suppliedBy: z.string().optional(),
    }),
  ),
});

/** Addresses of a site's logo: as published, and the square emblem (the same file when there is no cut). */
export type SiteLogo = { full: string; emblem: string };
/** Site id → logo, for the sites the manifest lists and the dataset knows. */
export type SiteLogos = ReadonlyMap<string, SiteLogo>;

const NONE: SiteLogos = new Map();
let pending: Promise<SiteLogos> | undefined;

export function parseLogoManifest(input: unknown, knownSite: (id: string) => boolean): SiteLogos {
  const parsed = LogoManifestSchema.safeParse(input);
  if (!parsed.success) return NONE;
  return new Map(
    Object.entries(parsed.data.logos)
      .filter(([siteId]) => knownSite(siteId))
      .map(([siteId, entry]) => [
        siteId,
        {
          full: `${LOGO_FOLDER}${entry.file}`,
          emblem: `${LOGO_FOLDER}${entry.emblem ?? entry.file}`,
        },
      ]),
  );
}

export function loadSiteLogos(): Promise<SiteLogos> {
  pending ??= fetch(`${LOGO_FOLDER}manifest.json`)
    .then((response) => (response.ok ? response.json() : null))
    .then((json: unknown) => parseLogoManifest(json, (id) => getSite(id) !== undefined))
    // Logos are decoration: a missing or broken manifest must never stop the map.
    .catch(() => NONE);
  return pending;
}

export function useSiteLogos(): SiteLogos {
  const [logos, setLogos] = useState<SiteLogos>(NONE);
  useEffect(() => {
    let cancelled = false;
    void loadSiteLogos().then((loaded) => !cancelled && setLogos(loaded));
    return () => {
      cancelled = true;
    };
  }, []);
  return logos;
}
