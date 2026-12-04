/**
 * The district a copy of District Atlas is set up for. Everything that names or locates
 * the district comes from `district/district.json` in the district pack; the platform's
 * own code names no district. See docs/packs/README.md.
 */
import { z } from 'zod';

export const DistrictSchema = z.object({
  /** Full name, as on a letterhead: "Example Unified School District". */
  name: z.string().min(1),
  /** Everyday name: "Example Unified". */
  shortName: z.string().min(1),
  /** Initials used in file names: "EUSD". */
  abbreviation: z.string().regex(/^[A-Za-z0-9]{1,12}$/),
  /** The town or area that holds most sites, for labels such as "Exampleville area". */
  areaName: z.string().min(1),
  state: z.literal('CA'),
  county: z.string().min(1),
  /** California county-district code: 2-digit county + 5-digit district. */
  cdCode: z.string().regex(/^\d{7}$/),
  website: z.object({
    /** The district's own domain; school sites are expected under it. */
    domain: z.string().regex(/^[a-z0-9.-]+\.[a-z]{2,}$/),
    home: z.string().url(),
  }),
  /** Who to name in the user agent of the data pipeline's requests. */
  contact: z.string().min(1),
  poster: z.object({
    titleLines: z.array(z.string()).min(1).max(2),
    subtitle: z.string(),
  }),
  /** Site the tour starts from and distances are measured from by default. */
  homeSiteId: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  /** Basemap coverage to fall back on if the boundary download fails: west, south, east, north. */
  basemapFallbackBbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
  /**
   * Hosts, besides the district's domain, that logo images may be fetched from (the
   * website platform's file store). A leading dot allows any subdomain.
   */
  logoImageHosts: z.array(z.string()).default([]),
});

export type District = z.infer<typeof DistrictSchema>;
