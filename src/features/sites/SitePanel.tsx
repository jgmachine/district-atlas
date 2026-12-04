import { useState, type ReactNode } from 'react';
import { CategoryMark } from '@/components/CategoryMark';
import { Icon } from '@/components/Icon';
import { CATEGORY_DEFINITIONS } from '@/domain/categories';
import {
  formatAddress,
  isMapped,
  type Program,
  type Site,
  type VerificationStatus,
} from '@/domain/site';
import { mapController } from '@/features/map/mapController';
import { useAtlas } from '@/app/store';
import { programsAt, resolveBaseSite } from '@/integrations/publicData';
import { formatLatLng, formatMiles, haversineMeters } from '@/lib/geo';
import { useSiteLogos } from './logos';

const STATUS: Record<VerificationStatus, { label: string; tone: string; summary: string }> = {
  'district-confirmed': {
    label: 'District confirmed',
    tone: 'text-accent',
    summary: 'Confirmed by district staff.',
  },
  'source-verified': {
    label: 'Source verified',
    tone: 'text-accent',
    summary: 'Matches the state directory and passed every automated check.',
  },
  'needs-review': {
    label: 'Needs review',
    tone: 'text-warn',
    summary: 'Sourced, but something should be checked by district staff.',
  },
  unverified: { label: 'Unverified', tone: 'text-warn', summary: 'No confirmed location.' },
};

const COORDINATE_SOURCE: Record<string, string> = {
  'cde-directory': 'CDE public schools directory',
  'cde-gis': 'CDE GIS school layer',
  'census-geocoder': 'U.S. Census geocoder (street-level estimate)',
  'district-override': 'District override',
};

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-1 text-[13px]">
      <dt className="text-ink-faint w-24 flex-none">{label}</dt>
      <dd className="min-w-0 flex-1 break-words">{children}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-line border-t px-4 py-3">
      <h3 className="font-cond text-ink-muted mb-1 text-[12.5px]">{title}</h3>
      {children}
    </section>
  );
}

const hostOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

const formatCds = (code: string) => `${code.slice(0, 2)} ${code.slice(2, 7)} ${code.slice(7)}`;

function ProgramLine({ program }: { program: Program }) {
  const facts = [
    program.educationOption,
    program.grades ? `Grades ${program.grades}` : null,
    program.enrollment ? `${program.enrollment.count.toLocaleString('en-US')} students` : null,
  ].filter(Boolean);
  return (
    <li className="py-1.5">
      <p className="text-[13px]">
        {program.website ? (
          <a
            href={program.website}
            target="_blank"
            rel="noreferrer"
            className="hover:text-accent underline decoration-dotted underline-offset-2"
          >
            {program.name}
          </a>
        ) : (
          program.name
        )}
      </p>
      {facts.length > 0 && <p className="text-ink-faint text-[12px]">{facts.join(', ')}</p>}
      {program.notes?.map((note) => (
        <p
          key={note}
          className={`mt-0.5 text-[12px] ${note.startsWith('Review:') ? 'text-warn' : 'text-ink-muted'}`}
        >
          {note.replace(/^Review:\s*/, 'To confirm: ')}
        </p>
      ))}
    </li>
  );
}

/** Each section is its own small component so later modules (technology, operations) can add theirs. */
export function SitePanel({ site, onClose }: { site: Site; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const located = programsAt(site);
  const primary = located[0];
  const definition = CATEGORY_DEFINITIONS[site.category];
  const status = STATUS[site.verification.status];
  const cdsCodes = located
    .map((program) => program.externalIds.cdsCode)
    .filter((code): code is string => Boolean(code));
  const coordinate = site.location
    ? formatLatLng(site.location.latitude, site.location.longitude, 5)
    : null;
  const logo = useSiteLogos().get(site.id)?.emblem;
  const rangeView = useAtlas((s) => s.rangeView);
  const base = resolveBaseSite(useAtlas((s) => s.baseSiteId));
  const fromBase =
    rangeView && base && isMapped(site) && site.id !== base.id
      ? `${formatMiles(
          haversineMeters(
            [base.location.longitude, base.location.latitude],
            [site.location.longitude, site.location.latitude],
          ),
        )} from ${base.shortName} in a straight line`
      : null;

  const copyCoordinate = async () => {
    if (!site.location) return;
    try {
      await navigator.clipboard.writeText(
        `${site.location.latitude.toFixed(6)}, ${site.location.longitude.toFixed(6)}`,
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };

  return (
    <article className="flex max-h-full flex-col" aria-label={`${site.name} profile`}>
      <header className="px-4 pt-3.5 pb-3">
        <div className="flex items-start gap-2">
          <p className="text-ink-muted flex flex-1 items-center gap-2 text-[12.5px]">
            <CategoryMark category={site.category} />
            {definition.singular}
            {site.operator === 'charter' && (
              <span className="text-ink-faint">· not district-operated</span>
            )}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close site profile"
            className="text-ink-faint hover:text-ink -mt-1 -mr-1.5 grid h-8 w-8 place-items-center"
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="mt-1 flex items-center gap-3">
          {logo && (
            <img
              src={logo}
              alt=""
              className="h-11 w-11 flex-none rounded-sm bg-white object-contain p-1"
            />
          )}
          <h2 className="font-cond text-[22px] leading-tight font-medium tracking-[-0.005em]">
            {site.name}
          </h2>
        </div>
        <p className="text-ink-muted mt-1 text-[13px]">{formatAddress(site.address)}</p>
        {fromBase && <p className="text-accent mt-1 text-[13px]">{fromBase}</p>}
        {isMapped(site) && (
          <button
            type="button"
            onClick={() => mapController.focusSite(site)}
            className="border-line-strong hover:border-accent hover:text-accent mt-3 inline-flex items-center gap-1.5 rounded-xs border px-2.5 py-1 text-[12.5px]"
          >
            <Icon name="sites" size={13} />
            Zoom to site
          </button>
        )}
      </header>

      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <Section title="Contact">
          <dl>
            {site.publicPhone && (
              <Row label="Phone">
                <a
                  href={`tel:${site.publicPhone.replace(/[^\d+]/g, '')}`}
                  className="hover:text-accent"
                >
                  {site.publicPhone}
                </a>
              </Row>
            )}
            {site.website && (
              <Row label="Website">
                <a
                  href={site.website}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-accent inline-flex items-center gap-1 underline decoration-dotted underline-offset-2"
                >
                  {hostOf(site.website)}
                  <Icon name="external" size={11} />
                </a>
              </Row>
            )}
            {primary?.grades && located.length === 1 && <Row label="Grades">{primary.grades}</Row>}
            {primary?.enrollment && located.length === 1 && (
              <Row label="Enrollment">
                {primary.enrollment.count.toLocaleString('en-US')}{' '}
                <span className="text-ink-faint">
                  ({primary.enrollment.schoolYear}, CDE Census Day)
                </span>
              </Row>
            )}
          </dl>
        </Section>

        {(located.length > 1 || primary?.notes?.length) && (
          <Section title={located.length > 1 ? `At this site (${located.length})` : 'About'}>
            <ul className="divide-line divide-y">
              {located.map((program) => (
                <ProgramLine key={program.id} program={program} />
              ))}
            </ul>
          </Section>
        )}

        <Section title="Location and identifiers">
          <dl>
            {coordinate && site.location && (
              <Row label="Coordinate">
                <span className="figures text-[12.5px]">{coordinate}</span>
                <button
                  type="button"
                  onClick={copyCoordinate}
                  className="text-ink-faint hover:text-ink ml-2 inline-flex items-center gap-1 align-middle text-[11.5px]"
                  aria-live="polite"
                >
                  <Icon name="copy" size={11} />
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <span className="text-ink-faint block text-[12px]">
                  {COORDINATE_SOURCE[site.location.source]}
                </span>
              </Row>
            )}
            {!site.location && (
              <Row label="Coordinate">
                Not available. This site is listed but not drawn on the map.
              </Row>
            )}
            {cdsCodes.length > 0 && (
              <Row label={cdsCodes.length > 1 ? 'CDS codes' : 'CDS code'}>
                {cdsCodes.map((code) => (
                  <span key={code} className="figures block text-[12.5px]">
                    {formatCds(code)}
                  </span>
                ))}
              </Row>
            )}
            <Row label="Site ID">
              <span className="figures text-[12.5px]">{site.id}</span>
            </Row>
          </dl>
        </Section>

        <Section title="Verification">
          <p className={`text-[13px] font-medium ${status.tone}`}>
            {status.label}
            {site.verification.lastVerified && (
              <span className="text-ink-faint font-normal">
                {' '}
                · checked {site.verification.lastVerified}
              </span>
            )}
          </p>
          <p className="text-ink-muted mt-0.5 text-[12.5px]">{status.summary}</p>
          <ul className="mt-2 space-y-1">
            {site.verification.notes.map((note) => {
              const review = note.startsWith('Review:');
              return (
                <li
                  key={note}
                  className={`flex gap-2 text-[12px] leading-snug ${review ? 'text-warn' : 'text-ink-muted'}`}
                >
                  <span aria-hidden="true" className="flex-none">
                    {review ? '!' : '✓'}
                  </span>
                  <span>{note.replace(/^Review:\s*/, '')}</span>
                </li>
              );
            })}
          </ul>
        </Section>
      </div>
    </article>
  );
}
