/**
 * Site categories. The order here is the order used in the directory, legends and
 * the printed site index, so keep it meaningful (instructional sites first).
 */
export const SITE_CATEGORIES = [
  'elementary',
  'junior-high',
  'high',
  'alternative',
  'early-childhood',
  'special-services',
  'administrative',
  'technology',
  'maintenance-operations',
  'transportation',
  'other-district',
  'charter',
] as const;

export type SiteCategory = (typeof SITE_CATEGORIES)[number];

/** How a category is drawn. Shape carries meaning too, so colour is never the only cue. */
export type MarkerShape = 'circle' | 'square' | 'ring';

export type CategoryDefinition = {
  id: SiteCategory;
  /** Plural label for lists and legends. */
  label: string;
  /** Singular label for a site profile. */
  singular: string;
  shape: MarkerShape;
  /** Key into the active theme's category colours. */
  colorToken: 'cyan' | 'violet' | 'amber' | 'green' | 'rose' | 'neutral' | 'muted';
  /** Hidden until the user turns it on. */
  defaultVisible: boolean;
  /** True when the district itself operates sites in this category. */
  districtOperated: boolean;
  description?: string;
};

export const CATEGORY_DEFINITIONS: Record<SiteCategory, CategoryDefinition> = {
  elementary: {
    id: 'elementary',
    label: 'Elementary schools',
    singular: 'Elementary school',
    shape: 'circle',
    colorToken: 'cyan',
    defaultVisible: true,
    districtOperated: true,
  },
  'junior-high': {
    id: 'junior-high',
    label: 'Junior high schools',
    singular: 'Junior high school',
    shape: 'circle',
    colorToken: 'violet',
    defaultVisible: true,
    districtOperated: true,
  },
  high: {
    id: 'high',
    label: 'High schools',
    singular: 'High school',
    shape: 'circle',
    colorToken: 'amber',
    defaultVisible: true,
    districtOperated: true,
  },
  alternative: {
    id: 'alternative',
    label: 'Alternative education',
    singular: 'Alternative education',
    shape: 'circle',
    colorToken: 'green',
    defaultVisible: true,
    districtOperated: true,
  },
  'early-childhood': {
    id: 'early-childhood',
    label: 'Early childhood',
    singular: 'Early childhood',
    shape: 'circle',
    colorToken: 'rose',
    defaultVisible: true,
    districtOperated: true,
  },
  'special-services': {
    id: 'special-services',
    label: 'Special services',
    singular: 'Special services',
    shape: 'circle',
    colorToken: 'rose',
    defaultVisible: true,
    districtOperated: true,
  },
  administrative: {
    id: 'administrative',
    label: 'Administration',
    singular: 'Administrative facility',
    shape: 'square',
    colorToken: 'neutral',
    defaultVisible: true,
    districtOperated: true,
  },
  technology: {
    id: 'technology',
    label: 'Technology Services',
    singular: 'Technology Services',
    shape: 'square',
    colorToken: 'cyan',
    defaultVisible: true,
    districtOperated: true,
  },
  'maintenance-operations': {
    id: 'maintenance-operations',
    label: 'Maintenance and operations',
    singular: 'Maintenance and operations',
    shape: 'square',
    colorToken: 'neutral',
    defaultVisible: true,
    districtOperated: true,
  },
  transportation: {
    id: 'transportation',
    label: 'Transportation',
    singular: 'Transportation facility',
    shape: 'square',
    colorToken: 'neutral',
    defaultVisible: true,
    districtOperated: true,
  },
  'other-district': {
    id: 'other-district',
    label: 'Other district sites',
    singular: 'District site',
    shape: 'square',
    colorToken: 'neutral',
    defaultVisible: true,
    districtOperated: true,
  },
  charter: {
    id: 'charter',
    label: 'Charter schools',
    singular: 'Charter school',
    shape: 'ring',
    colorToken: 'muted',
    defaultVisible: false,
    districtOperated: false,
    description: 'Authorized by the district but independently operated. Not district-run sites.',
  },
};

export function categoryLabel(category: SiteCategory): string {
  return CATEGORY_DEFINITIONS[category].label;
}

export function categoryRank(category: SiteCategory): number {
  return SITE_CATEGORIES.indexOf(category);
}
