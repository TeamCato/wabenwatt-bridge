import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, PauseCircle, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import type { CandidateView, SourceView } from '../../../src/shared.ts';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus, useDrivers } from '../lib/api.ts';
import { errorText, formatAgo } from '../lib/format.ts';
import { Alert, Button } from './ui.tsx';

export function sourceHealth(source: SourceView, now = Date.now()): 'ok' | 'error' | 'stale' | 'paused' {
  if (!source.enabled) return 'paused';
  if (source.lastError && (source.lastSuccessAt === null || source.lastError.at > source.lastSuccessAt)) return 'error';
  if (source.lastSuccessAt === null || now - source.lastSuccessAt > source.staleAfterMs) return 'stale';
  return 'ok';
}

export function SourceHealthIcon({ source }: { source: SourceView }) {
  const health = sourceHealth(source);
  if (health === 'ok') return <CheckCircle2 size={14} className="shrink-0 text-green-text" aria-hidden="true" />;
  if (health === 'paused') return <PauseCircle size={14} className="shrink-0 text-muted" aria-hidden="true" />;
  return <AlertTriangle size={14} className="shrink-0 text-honey-text" aria-hidden="true" />;
}

function Candidate({ candidate, onAdded }: { candidate: CandidateView; onAdded: () => void }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ kind: 'idle' | 'busy' } | { kind: 'added'; n: number } | { kind: 'error'; text: string }>({ kind: 'idle' });
  const add = async () => {
    setState({ kind: 'busy' });
    try {
      const test = await api.testSource(candidate.driver, candidate.config);
      if (!test.ok) return setState({ kind: 'error', text: t('sources.testFailed', { message: test.message }) });
      await api.addSource(candidate.driver, candidate.name, candidate.config);
      onAdded();
      await refreshStatus();
      setState({ kind: 'added', n: test.channels.length });
    } catch (e) {
      setState({ kind: 'error', text: errorText(e, t) });
    }
  };
  const added = candidate.added || state.kind === 'added';
  return (
    <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-card px-4 py-3.5">
      <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
        <strong className="text-[15px]">{candidate.name}</strong>
        <span className="text-[13px] text-muted">{candidate.address}</span>
        {state.kind === 'error' && <span className="text-[13px] text-red-text">{state.text}</span>}
      </div>
      {added ? (
        <span className="inline-flex items-center gap-1.5 rounded-xl bg-green-soft px-3.5 py-2.5 text-sm font-semibold text-green-text">
          <CheckCircle2 size={16} aria-hidden="true" />
          {t('sources.added')}
          {state.kind === 'added' && ` · ${t('sources.channels', { n: state.n })}`}
        </span>
      ) : (
        <Button variant="primary" disabled={state.kind === 'busy'} onClick={() => void add()}>
          {state.kind === 'busy' ? t('sources.testing') : t('common.add')}
        </Button>
      )}
    </div>
  );
}

export const ADD_SOURCE_ID = 'add-source';

const PREVIEW = 4;

/**
 * Discovery, the user's sources and the manual driver list (docs/68 "Quellen").
 * The user's own sources come first. Finds already added are left out, and
 * once a source exists the rest stays folded behind one line: a home network
 * can hold dozens of Shellys, and they should not push the sources down.
 */
function Discovery({ folded }: { folded: boolean }) {
  const { t } = useI18n();
  const discovery = useQuery({ queryKey: ['discover'], queryFn: api.discover, staleTime: 60_000 });
  const [open, setOpen] = useState(!folded);
  const [all, setAll] = useState(false);
  // Keep a candidate visible for its "added" badge until the next search.
  const [addedHere] = useState(() => new Set<string>());
  const keyOf = (c: CandidateView) => `${c.driver}:${c.address}`;
  const fresh = (discovery.data ?? []).filter((c) => !c.added || addedHere.has(keyOf(c)));
  const shown = all ? fresh : fresh.slice(0, PREVIEW);

  const searchButton = discovery.isFetching ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-soft px-2.5 py-1 text-[13px] text-blue-text">
      <Search size={14} aria-hidden="true" />
      {t('sources.searching')}
    </span>
  ) : (
    <Button variant="ghost" onClick={() => void discovery.refetch()}>
      {t('sources.searchAgain')}
    </Button>
  );

  if (!open) {
    return (
      <section aria-label={t('sources.found')} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-2.5">
        <span className="inline-flex items-center gap-2 text-sm text-muted">
          <Search size={16} aria-hidden="true" />
          {discovery.isFetching ? t('sources.searching') : fresh.length > 0 ? t('sources.foundFolded', { n: fresh.length }) : t('sources.foundNone')}
        </span>
        {fresh.length > 0 ? (
          <Button variant="ghost" onClick={() => setOpen(true)}>
            {t('sources.foundShow')}
            <ChevronDown size={16} aria-hidden="true" />
          </Button>
        ) : (
          !discovery.isFetching && searchButton
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="found-h" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="found-h" className="m-0 text-base font-semibold">{t('sources.found')}</h2>
        <span className="flex items-center gap-1">
          {searchButton}
          {folded && (
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t('sources.foundHide')}
              <ChevronUp size={16} aria-hidden="true" />
            </Button>
          )}
        </span>
      </div>
      {shown.map((c) => (
        <Candidate key={keyOf(c)} candidate={c} onAdded={() => addedHere.add(keyOf(c))} />
      ))}
      {fresh.length > shown.length && (
        <Button variant="ghost" className="self-start" onClick={() => setAll(true)}>
          {t('sources.foundAll', { n: fresh.length })}
        </Button>
      )}
      {!discovery.isFetching && fresh.length === 0 && <Alert tone="info">{t('sources.nothingFound')}</Alert>}
    </section>
  );
}

// foldFinds: false in the setup wizard, where finding sources is the point of the step.
export function SourcesPanel({ sources, newPath, showExisting = true, foldFinds = true }: { sources: SourceView[]; newPath: (driver: string) => string; showExisting?: boolean; foldFinds?: boolean }) {
  const { t, l } = useI18n();
  const drivers = useDrivers();

  return (
    <div className="flex flex-col gap-7">
      {showExisting && sources.length > 0 && (
        <section aria-labelledby="existing-h" className="flex flex-col gap-2.5">
          <h2 id="existing-h" className="m-0 text-base font-semibold">{t('sources.existing')}</h2>
          {sources.map((s) => (
            <Link key={s.id} to={`/sources/${s.id}`} className="flex items-center gap-3 rounded-2xl border border-line bg-card px-4 py-3.5 text-ink no-underline hover:border-line-strong">
              <SourceHealthIcon source={s} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="font-semibold">{s.name}</span>
                <span className="truncate text-[13px] text-muted">
                  {s.address} · {t('sources.channels', { n: s.channels.length })} ·{' '}
                  {!s.enabled ? t('common.disabled') : sourceHealth(s) === 'error' ? t('sources.failing', { message: s.lastError!.message }) : t('sources.lastValue', { ago: formatAgo(s.lastSuccessAt, t) })}
                </span>
              </div>
              <ChevronRight size={18} className="text-muted" aria-hidden="true" />
            </Link>
          ))}
        </section>
      )}

      {/* Target of "Quelle hinzufügen" on the sources page. */}
      <div id={ADD_SOURCE_ID} className="flex scroll-mt-6 flex-col gap-7">
      <Discovery folded={foldFinds && sources.length > 0} />

      <section aria-labelledby="manual-h" className="flex flex-col gap-2.5">
        <h2 id="manual-h" className="m-0 text-base font-semibold">{t('sources.manual')}</h2>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {(drivers.data ?? []).map((d) => (
            <Link key={d.id} to={newPath(d.id)} className="flex min-h-16 flex-col gap-0.5 rounded-xl border border-line bg-card px-3.5 py-3 text-ink no-underline hover:border-line-strong">
              <span className="text-sm font-semibold">{l(d.label)}</span>
              <span className="text-xs text-muted">{l(d.how)}</span>
            </Link>
          ))}
        </div>
      </section>
      </div>
    </div>
  );
}
