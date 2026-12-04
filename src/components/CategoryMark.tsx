import { CATEGORY_DEFINITIONS, type SiteCategory } from '@/domain/categories';

/** The same marker the map draws for a category, for lists and legends. */
export function CategoryMark({
  category,
  size = 10,
  dimmed = false,
}: {
  category: SiteCategory;
  size?: number;
  dimmed?: boolean;
}) {
  const { shape, colorToken } = CATEGORY_DEFINITIONS[category];
  const color = `var(--da-cat-${colorToken})`;
  const common = { width: size, height: size, flex: 'none', opacity: dimmed ? 0.35 : 1 } as const;
  if (shape === 'square')
    return <span aria-hidden="true" style={{ ...common, background: color, borderRadius: 1.5 }} />;
  if (shape === 'ring')
    return (
      <span
        aria-hidden="true"
        style={{ ...common, border: `1.6px solid ${color}`, borderRadius: '50%' }}
      />
    );
  return <span aria-hidden="true" style={{ ...common, background: color, borderRadius: '50%' }} />;
}
