import { AlertTriangle, CheckCircle2, PauseCircle, Plus } from 'lucide-react';
import { Link } from 'react-router';
import type { StatusView } from '../../../src/shared.ts';
import { DeviceCard } from '../components/DeviceCard.tsx';
import { UpdateHint } from '../components/UpdateHint.tsx';
import { SourceHealthIcon, sourceHealth } from '../components/SourcesPanel.tsx';
import { Alert, Button, LinkButton, PageHeader } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus } from '../lib/api.ts';
import { needsAttention } from '../lib/devices.ts';
import { formatAgo } from '../lib/format.ts';

export function GlobalBanners({ status }: { status: StatusView }) {
  const { t } = useI18n();
  return (
    <>
      {status.clientUnsupported && (
        <UpdateHint tone="error">
          {t('overview.clientUnsupported')}{' '}
          <button type="button" className="cursor-pointer underline" onClick={() => void api.retryClient().then(refreshStatus)}>{t('overview.retry')}</button>
        </UpdateHint>
      )}
      {status.update && !status.clientUnsupported && (
        <UpdateHint tone="info">
          {t('overview.update', { version: status.update.latest, current: status.version })}{' '}
          <a href={status.update.url} target="_blank" rel="noreferrer">{t('overview.updateLink')}</a>
        </UpdateHint>
      )}
    </>
  );
}

export function OverviewPage({ status }: { status: StatusView }) {
  const { t } = useI18n();
  const devices = status.devices;
  const attention = devices.filter(needsAttention);
  const okCount = devices.filter((d) => d.status === 'reporting' || d.status === 'checking').length;
  const pausedCount = devices.filter((d) => d.status === 'paused').length;
  const activeCount = devices.length - pausedCount;
  const allPaused = activeCount === 0;
  const summary = allPaused
    ? t('overview.allPaused')
    : [
        attention.length ? t('overview.needsYou', { ok: okCount, n: activeCount, bad: attention.length }) : t('overview.allGood', { n: activeCount }),
        pausedCount > 0 && t('overview.somePaused', { n: pausedCount }),
      ]
        .filter(Boolean)
        .join(' · ');
  const last = devices.reduce<number | null>((acc, d) => (d.lastReport?.kind === 'ok' && (acc === null || d.lastReport.at > acc) ? d.lastReport.at : acc), null);
  const siteName = devices.find((d) => d.info.siteName)?.info.siteName;
  const first = attention[0];

  return (
    <>
      <PageHeader
        title={t('overview.title')}
        text={siteName ? t('overview.site', { name: siteName }) : t('app.tagline')}
        actions={
          devices.length > 0 && (
            <LinkButton to="/add">
              <Plus size={16} aria-hidden="true" />
              {t('devices.add')}
            </LinkButton>
          )
        }
      />
      <GlobalBanners status={status} />
      {!status.setupCompleted && (
        <Alert tone="info" className="flex flex-wrap items-center justify-between gap-3">
          <span>{t('setup.resumeText')}</span>
          <LinkButton to="/setup/devices" variant="dark">{t('setup.resume')}</LinkButton>
        </Alert>
      )}

      {devices.length > 0 && (
        <section
          aria-label={t('overview.statusLabel')}
          className={`flex flex-wrap items-center gap-4 rounded-2xl border px-5 py-4 ${attention.length ? 'border-honey-line bg-honey-soft' : allPaused ? 'border-line bg-gray-soft' : 'border-line bg-green-soft'}`}
        >
          {attention.length ? <AlertTriangle className="text-honey-text" aria-hidden="true" /> : allPaused ? <PauseCircle className="text-muted" aria-hidden="true" /> : <CheckCircle2 className="text-green-text" aria-hidden="true" />}
          <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
            <strong className="text-base">{summary}</strong>
            <span className="text-sm text-muted">
              {last === null ? t('overview.noReportYet', { interval: status.reportIntervalSeconds }) : t('overview.lastReport', { ago: formatAgo(last, t), interval: status.reportIntervalSeconds })}
            </span>
          </div>
          {first && <LinkButton to={`/devices/${first.id}`} variant="dark">{t('overview.check', { name: first.info.name })}</LinkButton>}
        </section>
      )}

      {devices.length === 0 ? (
        <Alert tone="info" className="flex flex-wrap items-center justify-between gap-3">
          <span>{t('overview.nothing')}</span>
          <LinkButton to="/add" variant="primary">{t('devices.add')}</LinkButton>
        </Alert>
      ) : (
        <section aria-label={t('nav.devices')} className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {devices.map((d) => (
            <DeviceCard key={d.id} device={d} sources={status.sources} />
          ))}
        </section>
      )}

      <section aria-labelledby="src-h" className="flex flex-col gap-2.5">
        <h2 id="src-h" className="m-0 text-base font-semibold">{t('overview.sources')}</h2>
        <div className="flex flex-wrap gap-2">
          {status.sources.map((s) => (
            <Link key={s.id} to={`/sources/${s.id}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-sm text-ink no-underline hover:border-line-strong">
              <SourceHealthIcon source={s} />
              {s.name} · {sourceHealth(s) === 'paused' ? t('common.disabled') : formatAgo(s.lastSuccessAt, t)}
            </Link>
          ))}
          <Link to="/sources" className="inline-flex min-h-11 items-center gap-1 rounded-full border border-dashed border-line-strong px-3.5 text-sm no-underline">
            {t('overview.addSource')}
          </Link>
        </div>
      </section>

      <p className="m-0 text-[13px] text-muted">
        <a href="https://wabenwatt.de/app" target="_blank" rel="noreferrer">{t('overview.history')}</a>
      </p>
    </>
  );
}
