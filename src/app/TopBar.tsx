import { Icon } from '@/components/Icon';
import { THEME_ORDER, THEMES } from '@/features/themes/themes';
import type { ThemeId } from '@/features/themes/types';
import { formatHash, type View } from '@/lib/router';
import { useAtlas } from './store';
import { district } from '@/integrations/district';

const NAV: { view: View; label: string; short: string }[] = [
  { view: 'explore', label: 'Explore', short: 'Explore' },
  { view: 'print', label: 'Print studio', short: 'Print' },
  { view: 'display', label: 'Display', short: 'Display' },
];

/** The mark: a map sheet with a creek line and one site. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="2.75"
        y="2.75"
        width="18.5"
        height="18.5"
        rx="2"
        stroke="var(--color-ink-muted)"
        strokeWidth="1.3"
      />
      <path
        d="M3 16.5c3.2-1.2 4.6-4.6 8-5.4s5.2-3.8 10-4.6"
        stroke="var(--color-accent)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="14.2" cy="15.3" r="2.1" fill="var(--color-ink)" />
    </svg>
  );
}

export function ThemePicker() {
  const themeId = useAtlas((s) => s.themeId);
  const setTheme = useAtlas((s) => s.setTheme);
  const current = THEMES[themeId];
  const nextId = THEME_ORDER[(THEME_ORDER.indexOf(themeId) + 1) % THEME_ORDER.length]!;
  return (
    <>
      {/* Phones: one button that steps through the themes, so the bar never overflows. */}
      <button
        type="button"
        aria-label={`Map theme: ${current.name}. Change to ${THEMES[nextId].name}`}
        title={`Theme: ${current.name}`}
        onClick={() => setTheme(nextId)}
        className="border-line text-ink-muted hover:text-ink flex h-8 items-center gap-1.5 rounded-xs border px-2 text-[12.5px] sm:hidden"
      >
        <span
          className="h-3 w-3 flex-none rounded-full border"
          style={{ background: current.map.land, borderColor: current.map.roadMajor }}
        />
        <span className="max-[380px]:hidden">{current.name}</span>
      </button>
      <ThemeRadios themeId={themeId} setTheme={setTheme} />
    </>
  );
}

function ThemeRadios({ themeId, setTheme }: { themeId: ThemeId; setTheme: (id: ThemeId) => void }) {
  return (
    <div
      role="radiogroup"
      aria-label="Map theme"
      className="border-line hidden items-center rounded-xs border p-0.5 sm:flex"
    >
      {THEME_ORDER.map((id) => {
        const theme = THEMES[id];
        const active = id === themeId;
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={active}
            title={`${theme.name}: ${theme.description}`}
            onClick={() => setTheme(id)}
            className={`flex h-7 items-center gap-1.5 rounded-[1px] px-1.5 text-[12.5px] transition-colors sm:px-2 ${active ? 'bg-raised text-ink' : 'text-ink-muted hover:text-ink'}`}
          >
            <span
              className="h-3 w-3 flex-none rounded-full border"
              style={{ background: theme.map.land, borderColor: theme.map.roadMajor }}
            />
            <span className="hidden lg:inline">{theme.name}</span>
          </button>
        );
      })}
    </div>
  );
}

export function TopBar({ view }: { view: View }) {
  const sidebarOpen = useAtlas((s) => s.sidebarOpen);
  const setSidebarOpen = useAtlas((s) => s.setSidebarOpen);
  return (
    <header className="bg-surface border-line relative z-30 flex h-12 flex-none items-center gap-3 border-b px-3">
      {view === 'explore' && (
        <button
          type="button"
          onClick={() => setSidebarOpen(!sidebarOpen)}
          aria-label={sidebarOpen ? 'Hide the site list' : 'Show the site list'}
          aria-expanded={sidebarOpen}
          className="text-ink-muted hover:text-ink -ml-1 grid h-9 w-9 place-items-center"
        >
          <Icon name="menu" />
        </button>
      )}
      <a
        href={formatHash('explore')}
        className="flex items-center gap-2.5"
        aria-label={`District Atlas, ${district.name}`}
      >
        <Mark />
        <span className="leading-none">
          <span className="font-cond hidden text-[17px] font-semibold tracking-[0.005em] whitespace-nowrap min-[420px]:block">
            District Atlas
          </span>
          <span className="text-ink-faint mt-0.5 hidden text-[11px] sm:block">{district.name}</span>
        </span>
      </a>
      <nav aria-label="Views" className="ml-2 flex h-full items-stretch sm:ml-5">
        {NAV.map((item) => {
          const active = item.view === view;
          return (
            <a
              key={item.view}
              href={formatHash(item.view)}
              aria-current={active ? 'page' : undefined}
              className={`font-cond relative flex items-center px-2.5 text-[14.5px] whitespace-nowrap transition-colors sm:px-3.5 ${active ? 'text-ink' : 'text-ink-muted hover:text-ink'}`}
            >
              <span className="sm:hidden">{item.short}</span>
              <span className="hidden sm:inline">{item.label}</span>
              {active && (
                <span className="bg-accent absolute inset-x-2.5 bottom-0 h-0.5 sm:inset-x-3.5" />
              )}
            </a>
          );
        })}
      </nav>
      <div className="ml-auto">
        <ThemePicker />
      </div>
    </header>
  );
}
