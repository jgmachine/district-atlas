import { useEffect, useRef } from 'react';
import { Icon } from '@/components/Icon';
import { dataSources, manifest } from '@/integrations/publicData';

/** What the map is built from, how current it is, and what "verified" means. */
export function AboutDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  const counts = manifest.counts;
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(event) => event.target === ref.current && onClose()}
      className="bg-surface text-ink border-line-strong m-auto w-[min(92vw,620px)] rounded-sm border p-0 backdrop:bg-black/55"
      aria-labelledby="about-title"
    >
      <div className="flex items-start justify-between px-5 pt-4">
        <h2 id="about-title" className="font-cond text-xl font-medium">
          About the data
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-ink-faint hover:text-ink -mr-2 grid h-8 w-8 place-items-center"
        >
          <Icon name="close" />
        </button>
      </div>
      <div className="scroll-quiet max-h-[70vh] overflow-y-auto px-5 pb-5 text-[13px] leading-relaxed">
        <p className="text-ink-muted mt-1">
          District Atlas uses public information only. Nothing here comes from internal district
          systems.
        </p>

        <dl className="border-line mt-4 grid grid-cols-2 gap-x-6 gap-y-2 border-y py-3 sm:grid-cols-4">
          {[
            ['District-run sites', counts.districtOperatedSites],
            ['Charter sites', counts.charterSites],
            ['Schools and programs', counts.programs],
            ['Need review', counts.byStatus['needs-review'] + counts.byStatus.unverified],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-ink-faint text-[11.5px]">{label}</dt>
              <dd className="font-cond text-2xl font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <h3 className="font-cond mt-4 text-[15px] font-medium">Sources</h3>
        <ul className="mt-1 space-y-1.5">
          {dataSources.map((source) => (
            <li key={source.id}>
              {source.url ? (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-accent underline decoration-dotted underline-offset-2"
                >
                  {source.title}
                </a>
              ) : (
                source.title
              )}
              <span className="text-ink-muted">
                , {source.publisher}. Retrieved{' '}
                <span className="figures text-[12px]">{source.retrieved}</span>.
              </span>
            </li>
          ))}
          {manifest.basemap && (
            <li>
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
                className="hover:text-accent underline decoration-dotted underline-offset-2"
              >
                OpenStreetMap
              </a>
              <span className="text-ink-muted">
                {' '}
                basemap via Protomaps build{' '}
                <span className="figures text-[12px]">{manifest.basemap.buildId}</span>; map data as
                of{' '}
                <span className="figures text-[12px]">
                  {manifest.basemap.osmDataTime?.slice(0, 10)}
                </span>
                . © OpenStreetMap contributors, available under the Open Database License.
              </span>
            </li>
          )}
        </ul>

        <h3 className="font-cond mt-4 text-[15px] font-medium">What “verified” means</h3>
        <p className="text-ink-muted mt-1">
          A site is marked <em>source verified</em> when it is an active record in the California
          Department of Education directory, its coordinate falls inside the CDE district boundary,
          two CDE datasets agree on its position, and the district lists it on its own website.
          These are automated checks against authoritative sources. Nobody has visited the sites,
          and district staff have not yet confirmed them.
        </p>
        <p className="text-ink-muted mt-2">
          Charter schools authorized by the district appear in a separate, hidden-by-default group
          because the district does not operate them. Departments without a published street address
          are not on the map.
        </p>
        <p className="text-ink-faint mt-3 text-[12px]">
          Positions are suitable for orientation and planning, not for surveying or emergency
          response. This is an early build and is not approved for production use.
        </p>
      </div>
    </dialog>
  );
}
