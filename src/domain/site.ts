/**
 * Canonical site model.
 *
 * Two concepts are kept apart on purpose:
 *   - a Site is a physical place with a stable identifier and one coordinate;
 *   - a Program is a school, programme or department that operates at a site.
 * Several programs can share one site (a shared campus). Future integrations
 * (inventory, ticketing, network, facilities) should join on `Site.id`.
 *
 * Everything in this file describes PUBLIC information (risk level 1 in
 * docs/security/data-classification.md). Internal or sensitive fields do not belong
 * in this schema or in any file served to the browser.
 */
import { z } from 'zod';
import { SITE_CATEGORIES } from './categories';

export const SCHEMA_VERSION = 1;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'expected an ISO date');
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a lowercase slug');

export const SiteCategorySchema = z.enum(SITE_CATEGORIES);

/** Where a fact came from. `record` is the key inside that source (for example a CDS code). */
export const DataSourceRefSchema = z.object({
  source: z.string(),
  record: z.string().optional(),
  retrieved: isoDate,
  url: z.string().url().optional(),
});

export const VERIFICATION_STATUSES = [
  /** Confirmed by district staff through an override entry. */
  'district-confirmed',
  /** Present in the authoritative source and every automated check passed. */
  'source-verified',
  /** Present in a source, but at least one check failed or is ambiguous. */
  'needs-review',
  /** No authoritative source confirms the location. */
  'unverified',
] as const;

export const VerificationSchema = z.object({
  status: z.enum(VERIFICATION_STATUSES),
  /** Human-readable results of the checks that were run, including failures. */
  notes: z.array(z.string()),
  lastVerified: isoDate.nullable(),
});

export const LocationSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  /** Which source supplied the coordinate. */
  source: z.enum(['cde-directory', 'cde-gis', 'census-geocoder', 'district-override']),
  /** `site` = a point for the campus itself; `street` = interpolated along the street. */
  precision: z.enum(['site', 'street']),
});

export const AddressSchema = z.object({
  street: z.string(),
  city: z.string(),
  state: z.string().length(2),
  postalCode: z.string().regex(/^\d{5}(-\d{4})?$/),
});

export const ProgramSchema = z.object({
  id: slug,
  siteId: slug,
  name: z.string().min(1),
  shortName: z.string().min(1),
  kind: z.enum(['school', 'program', 'department']),
  category: SiteCategorySchema,
  operator: z.enum(['district', 'charter']),
  status: z.enum(['active', 'pending']),
  grades: z.string().optional(),
  educationOption: z.string().optional(),
  /** Name exactly as the CDE directory lists it, when that differs from the display name. */
  directoryName: z.string().optional(),
  /** Census Day enrollment published by CDE. */
  enrollment: z
    .object({ count: z.number().int().nonnegative(), schoolYear: z.string() })
    .optional(),
  website: z.string().url().optional(),
  publicPhone: z.string().optional(),
  externalIds: z.object({
    cdsCode: z
      .string()
      .regex(/^\d{14}$/)
      .optional(),
    ncesId: z.string().optional(),
  }),
  dataSources: z.array(DataSourceRefSchema).min(1),
  notes: z.array(z.string()).optional(),
});

export const SiteSchema = z.object({
  id: slug,
  name: z.string().min(1),
  shortName: z.string().min(1),
  /** Category of the site's primary program; drives the marker. */
  category: SiteCategorySchema,
  operator: z.enum(['district', 'charter']),
  address: AddressSchema,
  /** Null when no source provides a usable coordinate; such sites are listed but not mapped. */
  location: LocationSchema.nullable(),
  website: z.string().url().optional(),
  publicPhone: z.string().optional(),
  programIds: z.array(slug).min(1),
  dataSources: z.array(DataSourceRefSchema).min(1),
  verification: VerificationSchema,
});

export const SitesDatasetSchema = z
  .object({
    schemaVersion: z.literal(SCHEMA_VERSION),
    generatedAt: z.string(),
    district: z.object({ name: z.string(), cdsCode: z.string() }),
    /** Short description of each upstream snapshot the dataset was built from. */
    sources: z.array(
      z.object({
        id: z.string(),
        title: z.string(),
        publisher: z.string(),
        retrieved: isoDate,
        url: z.string().optional(),
      }),
    ),
    sites: z.array(SiteSchema),
    programs: z.array(ProgramSchema),
  })
  .superRefine((dataset, ctx) => {
    const siteIds = new Set<string>();
    for (const site of dataset.sites) {
      if (siteIds.has(site.id))
        ctx.addIssue({ code: 'custom', message: `Duplicate site id "${site.id}"` });
      siteIds.add(site.id);
    }
    const programIds = new Set<string>();
    for (const program of dataset.programs) {
      if (programIds.has(program.id))
        ctx.addIssue({ code: 'custom', message: `Duplicate program id "${program.id}"` });
      programIds.add(program.id);
      if (!siteIds.has(program.siteId)) {
        ctx.addIssue({
          code: 'custom',
          message: `Program "${program.id}" references unknown site "${program.siteId}"`,
        });
      }
    }
    for (const site of dataset.sites) {
      for (const programId of site.programIds) {
        if (!programIds.has(programId)) {
          ctx.addIssue({
            code: 'custom',
            message: `Site "${site.id}" references unknown program "${programId}"`,
          });
        }
      }
    }
  });

export type SiteCategoryId = z.infer<typeof SiteCategorySchema>;
export type DataSourceRef = z.infer<typeof DataSourceRefSchema>;
export type Verification = z.infer<typeof VerificationSchema>;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];
export type SiteLocation = z.infer<typeof LocationSchema>;
export type Address = z.infer<typeof AddressSchema>;
export type Program = z.infer<typeof ProgramSchema>;
export type Site = z.infer<typeof SiteSchema>;
export type SitesDataset = z.infer<typeof SitesDatasetSchema>;

/** A site that can be drawn on a map. */
export type MappedSite = Site & { location: SiteLocation };

export function isMapped(site: Site): site is MappedSite {
  return site.location !== null;
}

export function formatAddress(address: Address): string {
  return `${address.street}, ${address.city}, ${address.state} ${address.postalCode}`;
}
