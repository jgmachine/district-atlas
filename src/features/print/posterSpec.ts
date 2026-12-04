import { CATEGORY_DEFINITIONS, SITE_CATEGORIES, type SiteCategory } from '@/domain/categories';
import type { ThemeId } from '@/features/themes/types';
import { district } from '@/integrations/district';

export type PosterSizePreset = { id: string; label: string; shortIn: number; longIn: number };

export const POSTER_SIZES: PosterSizePreset[] = [
  { id: '11x17', label: '11 × 17 in', shortIn: 11, longIn: 17 },
  { id: '18x24', label: '18 × 24 in', shortIn: 18, longIn: 24 },
  { id: '24x36', label: '24 × 36 in', shortIn: 24, longIn: 36 },
  { id: '36x48', label: '36 × 48 in', shortIn: 36, longIn: 48 },
];

export type PosterExtent = 'sites' | 'district';

export type PosterSpec = {
  shortIn: number;
  longIn: number;
  orientation: 'portrait' | 'landscape';
  themeId: ThemeId;
  /** `sites`: the area that holds the district-run sites. `district`: the whole service area. */
  extent: PosterExtent;
  /** Extra room around the chosen extent, as a fraction of its size. */
  framing: number;
  titleLines: [string, string];
  subtitle: string;
  categories: Record<SiteCategory, boolean>;
  show: {
    buildings: boolean;
    streetNames: boolean;
    siteIndex: boolean;
    inset: boolean;
    cityLimits: boolean;
  };
  markerScale: number;
  labelScale: number;
};

export const POINTS_PER_INCH = 72;

export function defaultPosterSpec(themeId: ThemeId = 'midnight'): PosterSpec {
  return {
    shortIn: 36,
    longIn: 48,
    orientation: 'portrait',
    themeId,
    extent: 'sites',
    framing: 0.16,
    titleLines: [
      district.poster.titleLines[0] ?? district.name,
      district.poster.titleLines[1] ?? '',
    ],
    subtitle: district.poster.subtitle,
    categories: Object.fromEntries(
      SITE_CATEGORIES.map((id) => [id, CATEGORY_DEFINITIONS[id].defaultVisible]),
    ) as Record<SiteCategory, boolean>,
    show: { buildings: true, streetNames: true, siteIndex: true, inset: true, cityLimits: false },
    markerScale: 1,
    labelScale: 1,
  };
}

export function pageSize(spec: PosterSpec): {
  widthPt: number;
  heightPt: number;
  widthIn: number;
  heightIn: number;
} {
  const widthIn = spec.orientation === 'portrait' ? spec.shortIn : spec.longIn;
  const heightIn = spec.orientation === 'portrait' ? spec.longIn : spec.shortIn;
  return {
    widthIn,
    heightIn,
    widthPt: widthIn * POINTS_PER_INCH,
    heightPt: heightIn * POINTS_PER_INCH,
  };
}

export function posterFileName(spec: PosterSpec, extension: string): string {
  const { widthIn, heightIn } = pageSize(spec);
  return `District Atlas - ${district.abbreviation} ${spec.extent === 'sites' ? `${district.areaName} area` : 'district'} - ${widthIn}x${heightIn} in - ${spec.themeId}.${extension}`;
}
