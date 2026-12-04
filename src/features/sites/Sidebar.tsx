import { useMemo, useState } from 'react';
import { useAtlas } from '@/app/store';
import { CategoryMark } from '@/components/CategoryMark';
import { Icon } from '@/components/Icon';
import { CATEGORY_DEFINITIONS, type SiteCategory } from '@/domain/categories';
import { createSiteSearch } from '@/domain/search';
import type { Site } from '@/domain/site';
import { LAYERS } from '@/features/layers/registry';
import { programs, sites, sitesByCategory } from '@/integrations/publicData';

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={onChange}
      className={`relative h-4 w-7 flex-none rounded-full border transition-colors ${checked ? 'border-accent bg-accent/25' : 'border-line-strong bg-transparent'}`}
    >
      <span
        className={`absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full transition-all ${checked ? 'bg-accent left-[13px]' : 'bg-ink-faint left-[2px]'}`}
      />
    </button>
  );
}

function SiteRow({
  site,
  selected,
  onSelect,
  showCategory = false,
}: {
  site: Site;
  selected: boolean;
  onSelect: (id: string) => void;
  showCategory?: boolean;
}) {
  const needsReview =
    site.verification.status === 'needs-review' || site.verification.status === 'unverified';
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(site.id)}
        aria-current={selected ? 'true' : undefined}
        className={`group flex w-full items-center gap-2.5 border-l-2 py-1.5 pr-3 pl-[26px] text-left text-[13px] transition-colors ${
          selected
            ? 'border-accent bg-raised text-ink'
            : 'text-ink-muted hover:bg-raised/60 hover:text-ink border-transparent'
        }`}
      >
        {showCategory && <CategoryMark category={site.category} size={8} />}
        <span className="min-w-0 flex-1">
          <span className="block truncate">{showCategory ? site.name : site.shortName}</span>
          {showCategory && (
            <span className="text-ink-faint block truncate text-[11px]">{site.address.street}</span>
          )}
        </span>
        {needsReview && (
          <span
            className="bg-warn h-1.5 w-1.5 flex-none rounded-full"
            title="Needs district review"
            aria-label="Needs district review"
          />
        )}
      </button>
    </li>
  );
}

function CategoryGroup({
  category,
  members,
  selectedId,
  onSelect,
}: {
  category: SiteCategory;
  members: Site[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const visible = useAtlas((s) => s.categories[category]);
  const toggle = useAtlas((s) => s.toggleCategory);
  const [open, setOpen] = useState(true);
  const definition = CATEGORY_DEFINITIONS[category];
  return (
    <section>
      <div className="flex items-center gap-2 py-1.5 pr-3 pl-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="hover:text-ink flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <Icon
            name="chevron"
            size={12}
            className={`text-ink-faint flex-none transition-transform ${open ? 'rotate-90' : ''}`}
          />
          <CategoryMark category={category} dimmed={!visible} />
          <span
            className={`font-cond truncate text-[13.5px] font-medium ${visible ? 'text-ink' : 'text-ink-faint'}`}
          >
            {definition.label}
          </span>
          <span className="figures text-ink-faint text-[11px]">{members.length}</span>
        </button>
        <Switch
          checked={visible}
          onChange={() => toggle(category)}
          label={`${visible ? 'Hide' : 'Show'} ${definition.label.toLowerCase()} on the map`}
        />
      </div>
      {open && definition.description && (
        <p className="text-ink-faint pr-3 pb-1 pl-[28px] text-[11px] leading-snug">
          {definition.description}
        </p>
      )}
      {open && (
        <ul className={visible ? '' : 'opacity-55'}>
          {members.map((site) => (
            <SiteRow
              key={site.id}
              site={site}
              selected={site.id === selectedId}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

export function Sidebar({
  selectedId,
  onSelect,
  onAbout,
}: {
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAbout: () => void;
}) {
  const query = useAtlas((s) => s.query);
  const setQuery = useAtlas((s) => s.setQuery);
  const layers = useAtlas((s) => s.layers);
  const toggleLayer = useAtlas((s) => s.toggleLayer);
  const search = useMemo(() => createSiteSearch(sites, programs), []);
  const groups = useMemo(() => sitesByCategory(), []);
  const results = query.trim() ? search(query) : null;

  return (
    <div className="flex h-full flex-col">
      <div className="border-line border-b p-3">
        <label className="border-line-strong focus-within:border-accent flex items-center gap-2 rounded-xs border px-2.5 py-1.5">
          <Icon name="search" className="text-ink-faint flex-none" />
          <span className="sr-only">Find a school or facility</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Find a school or facility"
            autoComplete="off"
            spellCheck={false}
            className="placeholder:text-ink-faint w-full bg-transparent text-[13px] outline-none [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setQuery('')}
              className="text-ink-faint hover:text-ink"
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </label>
      </div>

      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto pb-4">
        {results ? (
          <div className="pt-2">
            <p className="text-ink-faint px-3 pb-1 text-[11px]" role="status">
              {results.length === 0
                ? `No site matches “${query.trim()}”. Try a school name, street or CDS code.`
                : `${results.length} ${results.length === 1 ? 'match' : 'matches'}`}
            </p>
            <ul>
              {results.map((site) => (
                <SiteRow
                  key={site.id}
                  site={site}
                  selected={site.id === selectedId}
                  onSelect={onSelect}
                  showCategory
                />
              ))}
            </ul>
          </div>
        ) : (
          <>
            <h2 className="font-cond text-ink-muted px-3 pt-3 pb-1 text-[12.5px]">Sites</h2>
            {groups.map((group) => (
              <CategoryGroup
                key={group.category}
                category={group.category}
                members={group.sites}
                selectedId={selectedId}
                onSelect={onSelect}
              />
            ))}
            <h2 className="font-cond text-ink-muted border-line mt-3 border-t px-3 pt-3 pb-1 text-[12.5px]">
              Map layers
            </h2>
            <ul>
              {LAYERS.map((layer) => (
                <li key={layer.id} className="flex items-center gap-2 py-1.5 pr-3 pl-3">
                  <span className="min-w-0 flex-1">
                    <span
                      className={`block text-[13px] ${layers[layer.id] ? 'text-ink' : 'text-ink-faint'}`}
                    >
                      {layer.name}
                    </span>
                  </span>
                  <Switch
                    checked={layers[layer.id]}
                    onChange={() => toggleLayer(layer.id)}
                    label={`${layers[layer.id] ? 'Hide' : 'Show'} ${layer.name.toLowerCase()}: ${layer.description}`}
                  />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div className="border-line text-ink-faint border-t px-3 py-2 text-[11px]">
        <button
          type="button"
          onClick={onAbout}
          className="hover:text-ink inline-flex items-center gap-1.5"
        >
          <Icon name="info" size={12} />
          About the data
        </button>
      </div>
    </div>
  );
}
