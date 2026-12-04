import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAtlas } from '@/app/store';
import { Icon } from '@/components/Icon';
import { CATEGORY_DEFINITIONS, type SiteCategory } from '@/domain/categories';
import { THEME_ORDER, THEMES } from '@/features/themes/themes';
import { sites } from '@/integrations/publicData';
import { exportPdf, exportPng, exportSvg, MAX_PNG_PIXELS, pngDimensions } from './exporters';
import { defaultPosterSpec, pageSize, POSTER_SIZES, type PosterSpec } from './posterSpec';
import { renderPoster, type PosterResult } from './renderPoster';
import { loadPosterFonts, loadPosterTiles, posterData } from './resources';
import { district } from '@/integrations/district';

const CSS_PX_PER_INCH = 96;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-line border-t px-4 py-3">
      <legend className="font-cond text-ink-muted float-left mb-2 w-full text-[12.5px]">
        {title}
      </legend>
      <div className="clear-both space-y-2.5">{children}</div>
    </fieldset>
  );
}

function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="border-line-strong flex rounded-xs border p-0.5"
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => onChange(option.value)}
          className={`h-7 min-w-0 flex-1 truncate rounded-[1px] px-1.5 text-[12.5px] transition-colors ${option.value === value ? 'bg-accent text-on-accent font-medium' : 'text-ink-muted hover:text-ink'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Check({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  hint?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 text-[13px]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="accent-accent mt-[3px] h-3.5 w-3.5 flex-none"
      />
      <span>
        {label}
        {hint && <span className="text-ink-faint block text-[11.5px] leading-snug">{hint}</span>}
      </span>
    </label>
  );
}

function TextField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="block text-[12px]">
      <span className="text-ink-faint">{label}</span>
      <input
        type="text"
        value={value}
        maxLength={48}
        onChange={(event) => onChange(event.target.value)}
        className="border-line-strong focus:border-accent mt-0.5 block w-full rounded-xs border bg-transparent px-2 py-1 text-[13px] outline-none"
      />
    </label>
  );
}

type Busy = { label: string; fraction: number };

export default function PrintStudio() {
  const uiTheme = useAtlas((s) => s.themeId);
  const [spec, setSpec] = useState<PosterSpec>(() => defaultPosterSpec(uiTheme));
  const [result, setResult] = useState<PosterResult | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [renderedFor, setRenderedFor] = useState<PosterSpec | null>(null);
  const rendering = renderedFor !== spec;
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [busy, setBusy] = useState<Busy | null>(null);
  const [dpi, setDpi] = useState(150);
  const [stage, setStage] = useState({ width: 800, height: 600 });
  const stageRef = useRef<HTMLDivElement>(null);

  const update = (patch: Partial<PosterSpec>) => setSpec((current) => ({ ...current, ...patch }));
  const updateShow = (patch: Partial<PosterSpec['show']>) =>
    setSpec((current) => ({ ...current, show: { ...current.show, ...patch } }));
  const page = pageSize(spec);
  const presetId =
    POSTER_SIZES.find((size) => size.shortIn === spec.shortIn && size.longIn === spec.longIn)?.id ??
    'custom';

  // Re-render shortly after the last change; drop results that arrive out of order.
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const [tiles, fonts] = await Promise.all([loadPosterTiles(), loadPosterFonts()]);
        const next = await renderPoster(spec, posterData, { tiles, fonts });
        if (cancelled) return;
        setResult(next);
        setError(null);
        setPreviewUrl((previous) => {
          if (previous) URL.revokeObjectURL(previous);
          return URL.createObjectURL(new Blob([next.svg], { type: 'image/svg+xml' }));
        });
      } catch (cause) {
        if (!cancelled)
          setError(cause instanceof Error ? cause.message : 'The poster could not be drawn.');
      } finally {
        if (!cancelled) setRenderedFor(spec);
      }
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [spec]);

  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const observer = new ResizeObserver(() =>
      setStage({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const fitScale = Math.min(
    (stage.width - 40) / (page.widthIn * CSS_PX_PER_INCH),
    (stage.height - 40) / (page.heightIn * CSS_PX_PER_INCH),
  );
  const scale = zoom === 'fit' ? Math.max(0.02, fitScale) : zoom;
  const step = (direction: 1 | -1) =>
    setZoom(Math.min(2, Math.max(0.05, scale * (direction > 0 ? 1.4 : 1 / 1.4))));

  const run = async (
    label: string,
    task: (progress: (fraction: number, stage: string) => void) => Promise<void> | void,
  ) => {
    setBusy({ label, fraction: 0 });
    setError(null);
    try {
      await task((fraction, stageLabel) => setBusy({ label: stageLabel, fraction }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The export failed.');
    } finally {
      setBusy(null);
    }
  };

  const png = result ? pngDimensions(result, dpi) : null;
  const pngTooLarge = png !== null && png.width * png.height > MAX_PNG_PIXELS;
  const categoriesPresent = useMemo(() => [...new Set(sites.map((site) => site.category))], []);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto min-[900px]:flex-row min-[900px]:overflow-hidden">
      <aside
        aria-label="Poster settings"
        className="bg-surface border-line scroll-quiet order-2 flex-none border-t min-[900px]:order-1 min-[900px]:w-[308px] min-[900px]:overflow-y-auto min-[900px]:border-t-0 min-[900px]:border-r"
      >
        <div className="px-4 pt-3.5 pb-3">
          <h1 className="font-cond text-[19px] font-medium">Print studio</h1>
          <p className="text-ink-muted mt-0.5 text-[12.5px] leading-snug">
            A wall map composed for paper: vector linework, a title block, and labels placed so no
            site is dropped.
          </p>
        </div>

        <Group title="Sheet">
          <Choice
            label="Sheet size"
            value={presetId}
            options={[
              ...POSTER_SIZES.map((size) => ({ value: size.id, label: size.id.replace('x', '×') })),
              { value: 'custom', label: 'Other' },
            ]}
            onChange={(id) => {
              const preset = POSTER_SIZES.find((size) => size.id === id);
              if (preset) update({ shortIn: preset.shortIn, longIn: preset.longIn });
              else update({ shortIn: 30, longIn: 40 });
            }}
          />
          {presetId === 'custom' && (
            <div className="flex items-center gap-2 text-[12.5px]">
              {(['shortIn', 'longIn'] as const).map((key) => (
                <label key={key} className="flex items-center gap-1.5">
                  <span className="text-ink-faint">
                    {key === 'shortIn' ? 'Short side' : 'Long side'}
                  </span>
                  <input
                    type="number"
                    min={8}
                    max={60}
                    step={0.5}
                    value={spec[key]}
                    onChange={(event) => {
                      const value = Math.min(60, Math.max(8, Number(event.target.value) || 8));
                      update(
                        key === 'shortIn'
                          ? { shortIn: Math.min(value, spec.longIn) }
                          : { longIn: Math.max(value, spec.shortIn) },
                      );
                    }}
                    className="border-line-strong figures w-16 rounded-xs border bg-transparent px-1.5 py-1 text-[12.5px]"
                  />
                  <span className="text-ink-faint">in</span>
                </label>
              ))}
            </div>
          )}
          <Choice
            label="Orientation"
            value={spec.orientation}
            options={[
              { value: 'portrait', label: 'Portrait' },
              { value: 'landscape', label: 'Landscape' },
            ]}
            onChange={(orientation) => update({ orientation })}
          />
          <Choice
            label="Poster theme"
            value={spec.themeId}
            options={THEME_ORDER.map((id) => ({ value: id, label: THEMES[id].name }))}
            onChange={(themeId) => update({ themeId })}
          />
        </Group>

        <Group title="Map area">
          <Choice
            label="Map area"
            value={spec.extent}
            options={[
              { value: 'sites', label: `${district.areaName} area` },
              { value: 'district', label: 'Whole district' },
            ]}
            onChange={(extent) => update({ extent })}
          />
          <label className="block text-[12px]">
            <span className="text-ink-faint flex justify-between">
              <span>Room around the area</span>
              <span className="figures">{Math.round(spec.framing * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.02}
              max={0.6}
              step={0.02}
              value={spec.framing}
              onChange={(event) => update({ framing: Number(event.target.value) })}
              className="accent-accent mt-1 w-full"
            />
          </label>
        </Group>

        <Group title="Sites">
          {categoriesPresent.map((category: SiteCategory) => (
            <Check
              key={category}
              label={CATEGORY_DEFINITIONS[category].label}
              hint={
                CATEGORY_DEFINITIONS[category].districtOperated
                  ? undefined
                  : 'Not district-operated'
              }
              checked={spec.categories[category]}
              onChange={(checked) =>
                update({ categories: { ...spec.categories, [category]: checked } })
              }
            />
          ))}
        </Group>

        <Group title="Content">
          <Check
            label="Street, creek and park names"
            checked={spec.show.streetNames}
            onChange={(streetNames) => updateShow({ streetNames })}
          />
          <Check
            label="Building footprints"
            hint="Drawn at detailed scales only"
            checked={spec.show.buildings}
            onChange={(buildings) => updateShow({ buildings })}
          />
          <Check
            label="Site index with grid references"
            checked={spec.show.siteIndex}
            onChange={(siteIndex) => updateShow({ siteIndex })}
          />
          <Check
            label="Inset map"
            hint={`The whole district beside a ${district.areaName} map, or ${district.areaName} beside a district map`}
            checked={spec.show.inset}
            onChange={(inset) => updateShow({ inset })}
          />
          <Check
            label="City and county lines"
            checked={spec.show.cityLimits}
            onChange={(cityLimits) => updateShow({ cityLimits })}
          />
          <label className="block text-[12px]">
            <span className="text-ink-faint flex justify-between">
              <span>Site name size</span>
              <span className="figures">{Math.round(spec.labelScale * 100)}%</span>
            </span>
            <input
              type="range"
              min={0.7}
              max={1.6}
              step={0.05}
              value={spec.labelScale}
              onChange={(event) =>
                update({
                  labelScale: Number(event.target.value),
                  markerScale: 0.5 + Number(event.target.value) / 2,
                })
              }
              className="accent-accent mt-1 w-full"
            />
          </label>
        </Group>

        <Group title="Title block">
          <TextField
            label="Title, first line"
            value={spec.titleLines[0]}
            onChange={(value) => update({ titleLines: [value, spec.titleLines[1]] })}
          />
          <TextField
            label="Title, second line"
            value={spec.titleLines[1]}
            onChange={(value) => update({ titleLines: [spec.titleLines[0], value] })}
          />
          <TextField
            label="Subtitle"
            value={spec.subtitle}
            onChange={(value) => update({ subtitle: value })}
          />
        </Group>

        <Group title="Download">
          <button
            type="button"
            disabled={!result || busy !== null}
            onClick={() =>
              result && run('Building the PDF', (progress) => exportPdf(result, spec, progress))
            }
            className="bg-accent text-on-accent flex h-9 w-full items-center justify-center gap-2 rounded-xs text-[13.5px] font-medium disabled:opacity-50"
          >
            <Icon name="download" />
            Download PDF
          </button>
          <p className="text-ink-faint text-[11.5px] leading-snug">
            Vector, at the exact sheet size. This is the file to send to a print shop.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!result || busy !== null}
              onClick={() => result && run('Saving the SVG', () => exportSvg(result, spec))}
              className="border-line-strong hover:border-accent h-8 flex-1 rounded-xs border text-[12.5px] disabled:opacity-50"
            >
              SVG
            </button>
            <button
              type="button"
              disabled={!result || busy !== null || pngTooLarge}
              onClick={() =>
                result &&
                run('Rendering the PNG', (progress) => exportPng(result, spec, dpi, progress))
              }
              className="border-line-strong hover:border-accent h-8 flex-1 rounded-xs border text-[12.5px] disabled:opacity-50"
            >
              PNG
            </button>
            <select
              aria-label="PNG resolution"
              value={dpi}
              onChange={(event) => setDpi(Number(event.target.value))}
              className="border-line-strong bg-surface h-8 rounded-xs border px-1 text-[12.5px]"
            >
              {[100, 150, 200, 300].map((value) => (
                <option key={value} value={value}>
                  {value} dpi
                </option>
              ))}
            </select>
          </div>
          {png && (
            <p className={`figures text-[11px] ${pngTooLarge ? 'text-warn' : 'text-ink-faint'}`}>
              PNG: {png.width.toLocaleString('en-US')} × {png.height.toLocaleString('en-US')} px
              {pngTooLarge
                ? '. Too large to build in a browser; choose a lower resolution or use the PDF.'
                : ''}
            </p>
          )}
        </Group>
      </aside>

      <section
        aria-label="Poster preview"
        className="order-1 flex min-h-[62vh] min-w-0 flex-1 flex-col min-[900px]:order-2 min-[900px]:min-h-0"
      >
        <div className="border-line bg-surface flex h-10 flex-none items-center gap-3 border-b px-3 text-[12px]">
          <div className="border-line flex items-center rounded-xs border">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Zoom out"
              className="text-ink-muted hover:text-ink grid h-7 w-7 place-items-center"
            >
              <Icon name="minus" size={13} />
            </button>
            <span
              className="figures text-ink-muted w-11 text-center"
              title="Preview size relative to the printed sheet"
            >
              {Math.round(scale * 100)}%
            </span>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Zoom in"
              className="text-ink-muted hover:text-ink grid h-7 w-7 place-items-center"
            >
              <Icon name="plus" size={13} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => setZoom('fit')}
            className={`h-7 rounded-xs px-2 ${zoom === 'fit' ? 'bg-raised text-ink' : 'text-ink-muted hover:text-ink'}`}
          >
            Fit
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            className={`h-7 rounded-xs px-2 ${zoom === 1 ? 'bg-raised text-ink' : 'text-ink-muted hover:text-ink'}`}
            title="One inch on paper is one inch on a typical screen"
          >
            Print size
          </button>
          {result && (
            <p
              className="figures text-ink-muted ml-auto hidden truncate sm:block"
              data-testid="poster-info"
            >
              {result.info.widthIn} × {result.info.heightIn} in · 1:
              {result.info.scaleDenominator.toLocaleString('en-US')} · {result.info.sitesDrawn}{' '}
              sites
            </p>
          )}
        </div>

        <div
          ref={stageRef}
          className="scroll-quiet relative min-h-0 flex-1 overflow-auto bg-[color-mix(in_srgb,var(--color-bg)_70%,black)]"
          data-poster-state={rendering ? 'rendering' : error ? 'error' : 'ready'}
        >
          <div
            className="grid min-h-full min-w-full place-items-center p-5"
            style={{ width: 'max-content', height: 'max-content' }}
          >
            {previewUrl && (
              <img
                src={previewUrl}
                alt={`Poster preview: ${spec.titleLines.join(' ')}, ${page.widthIn} by ${page.heightIn} inches`}
                width={Math.round(page.widthIn * CSS_PX_PER_INCH * scale)}
                height={Math.round(page.heightIn * CSS_PX_PER_INCH * scale)}
                className={`block max-w-none shadow-[0_10px_40px_rgba(0,0,0,0.45)] transition-opacity ${rendering ? 'opacity-60' : ''}`}
                draggable={false}
              />
            )}
            {!previewUrl && !error && (
              <p className="text-ink-muted text-sm" role="status">
                Drawing the poster
              </p>
            )}
          </div>
          {(busy || error || (result && result.info.warnings.length > 0)) && (
            <div
              className="bg-surface border-line-strong sticky bottom-3 left-3 z-10 ml-3 inline-block max-w-md rounded-sm border px-3 py-2 text-[12.5px]"
              role={error ? 'alert' : 'status'}
              aria-live="polite"
            >
              {busy && (
                <>
                  <p>{busy.label}</p>
                  <div className="bg-line mt-1.5 h-px w-56">
                    <div
                      className="bg-accent h-px"
                      style={{ width: `${Math.round(busy.fraction * 100)}%` }}
                    />
                  </div>
                </>
              )}
              {error && <p className="text-warn">{error}</p>}
              {!busy &&
                !error &&
                result?.info.warnings.map((warning) => (
                  <p key={warning} className="text-ink-muted">
                    {warning}
                  </p>
                ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
