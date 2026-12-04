import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import type { StatusView } from '../../../src/shared.ts';
import { SourceForm } from '../components/SourceForm.tsx';
import { SourceHealthIcon, SourcesPanel, sourceHealth } from '../components/SourcesPanel.tsx';
import { Alert, Button, Card, PageHeader } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus, useDrivers } from '../lib/api.ts';
import { errorText, formatAgo, formatWatts } from '../lib/format.ts';

function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link to={to} className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm no-underline">
      <ArrowLeft size={16} aria-hidden="true" />
      {label}
    </Link>
  );
}

export function SourcesPage({ status }: { status: StatusView }) {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('sources.title')} text={t('sources.text')} />
      <SourcesPanel sources={status.sources} newPath={(d) => `/sources/new/${d}`} />
    </>
  );
}

// Reached from the sources page or the setup wizard (?back=/setup/sources).
export function NewSourcePage() {
  const { t, l } = useI18n();
  const { driver: driverId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const drivers = useDrivers();
  const back = params.get('back')?.startsWith('/') ? params.get('back')! : '/sources';
  const driver = drivers.data?.find((d) => d.id === driverId);
  if (drivers.data && !driver) return <Navigate to={back} replace />;
  if (!driver) return null;
  return (
    <>
      <BackLink to={back} label={t('common.back')} />
      <PageHeader title={t('sources.newTitle', { driver: l(driver.label) })} text={l(driver.how)} />
      <SourceForm
        driver={driver}
        onSave={async (name, config) => {
          const { id } = await api.addSource(driver.id, name, config);
          await refreshStatus();
          navigate(back === '/sources' ? `/sources/${id}` : back);
        }}
      />
    </>
  );
}

export function SourcePage({ status }: { status: StatusView }) {
  const { t, l, locale } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const drivers = useDrivers();
  const [editing, setEditing] = useState(false);
  const [raw, setRaw] = useState<unknown>(undefined);
  const [error, setError] = useState<string | null>(null);
  const source = status.sources.find((s) => s.id === id);
  if (!source) return <Navigate to="/sources" replace />;
  const driver = drivers.data?.find((d) => d.id === source.driver);

  const run = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      await refreshStatus();
    } catch (e) {
      setError(errorText(e, t));
    }
  };

  const remove = () => {
    if (!window.confirm(t('sources.removeConfirm', { name: source.name }))) return;
    void run(() => api.removeSource(source.id)).then(() => navigate('/sources'));
  };

  const toggleRaw = async () => {
    if (raw !== undefined) return setRaw(undefined);
    const result = await api.sourceRaw(source.id);
    setRaw(result.raw ?? null);
  };

  const health = sourceHealth(source);

  return (
    <>
      <BackLink to="/sources" label={t('nav.sources')} />
      <PageHeader
        title={source.name}
        text={`${driver ? l(driver.label) : source.driver} · ${source.address}`}
        actions={
          <>
            <Button onClick={() => setEditing((v) => !v)}>{editing ? t('common.cancel') : t('common.edit')}</Button>
            <Button onClick={() => void run(() => api.updateSource(source.id, { enabled: !source.enabled }))}>
              {source.enabled ? t('sources.pause') : t('sources.resume')}
            </Button>
            <Button variant="danger" onClick={remove}>{t('common.remove')}</Button>
          </>
        }
      />
      {error && <Alert tone="error">{error}</Alert>}
      <p className="m-0 flex items-center gap-2 text-sm">
        <SourceHealthIcon source={source} />
        {health === 'paused'
          ? t('common.disabled')
          : health === 'error'
            ? t('sources.failing', { message: source.lastError!.message })
            : t('sources.lastValue', { ago: formatAgo(source.lastSuccessAt, t) })}
      </p>

      {editing && driver ? (
        <>
          <h2 className="m-0 text-base font-semibold">{t('sources.editTitle')}</h2>
          <SourceForm
            driver={driver}
            initial={{ name: source.name, config: source.config }}
            onSave={async (name, config) => {
              await api.updateSource(source.id, { name, config });
              await refreshStatus();
              setEditing(false);
            }}
          />
        </>
      ) : (
        <Card className="flex flex-col gap-1 p-0">
          <div className="hidden grid-cols-[2fr_1fr_1fr_1.5fr] gap-3 border-b border-line px-5 py-3 text-xs font-semibold text-muted md:grid">
            <span>{t('sources.channel')}</span>
            <span>{t('sources.value')}</span>
            <span>{t('sources.role')}</span>
            <span>{t('sources.usedBy')}</span>
          </div>
          {source.channels.length === 0 && <p className="m-0 px-5 py-4 text-sm text-muted">{t('common.loading')}</p>}
          <ul className="m-0 list-none divide-y divide-line p-0">
            {source.channels.map((c) => (
              <li key={c.key} className={`grid grid-cols-2 gap-x-3 gap-y-1 px-5 py-3 text-sm md:grid-cols-[2fr_1fr_1fr_1.5fr] ${c.hint ? '' : 'text-muted'}`}>
                <span className="col-span-2 flex flex-col md:col-span-1">
                  <span className="font-medium">{l(c.label)}</span>
                  <span className="font-mono text-xs text-muted">{c.key}</span>
                </span>
                <span className="font-semibold">{c.value === null ? '–' : c.unit === 'W' ? formatWatts(c.value, locale) : `${c.value} ${c.unit}`}</span>
                <span>{c.hint ? t(`sources.roles.${c.hint.role}`) : t('sources.notReportable')}</span>
                <span className="col-span-2 md:col-span-1">{c.usedBy.join(', ') || '–'}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="flex flex-col gap-2">
        <Button variant="ghost" className="self-start" onClick={() => void toggleRaw()}>
          {raw === undefined ? t('sources.raw') : t('sources.hideRaw')}
        </Button>
        {raw !== undefined && <pre className="m-0 max-h-96 overflow-auto rounded-xl bg-code p-3 text-xs">{JSON.stringify(raw, null, 2)}</pre>}
      </div>
    </>
  );
}
