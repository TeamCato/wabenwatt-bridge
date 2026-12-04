import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import type { StatusView } from '../../../src/shared.ts';
import { Card, Checkbox, PageHeader } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api } from '../lib/api.ts';

const LEVEL_STYLE = { info: 'bg-gray-soft text-muted', warn: 'bg-honey-soft text-honey-text', error: 'bg-red-soft text-red-text' } as const;

export function LogPage({ status }: { status: StatusView }) {
  const { t, locale } = useI18n();
  const [onlyProblems, setOnlyProblems] = useState(false);
  const log = useQuery({ queryKey: ['log'], queryFn: api.log, refetchInterval: 5000 });
  const entries = (log.data ?? []).filter((e) => !onlyProblems || e.level !== 'info');
  const deviceName = (id?: string) => status.devices.find((d) => d.id === id)?.info.name;
  const sourceName = (id?: string) => status.sources.find((s) => s.id === id)?.name;

  return (
    <>
      <PageHeader
        title={t('log.title')}
        text={t('log.text')}
        actions={
          <a href="/api/diagnostics" download className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-line bg-card px-4 text-sm font-semibold text-ink no-underline hover:border-line-strong" title={t('log.diagnosticsHint')}>
            <Download size={16} aria-hidden="true" />
            {t('log.diagnostics')}
          </a>
        }
      />
      <p className="m-0 -mt-3 text-xs text-muted">{t('log.diagnosticsHint')}</p>
      <Checkbox id="only-problems" label={t('log.onlyProblems')} checked={onlyProblems} onChange={setOnlyProblems} />
      <Card className="p-0">
        {entries.length === 0 ? (
          <p className="m-0 px-5 py-4 text-sm text-muted">{t('log.empty')}</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-line p-0">
            {entries.map((e, i) => {
              const who = [deviceName(e.deviceId), sourceName(e.sourceId)].filter(Boolean).join(' · ');
              return (
                <li key={`${e.at}-${i}`} className="flex flex-col gap-1 px-5 py-3 text-sm sm:flex-row sm:items-start sm:gap-4">
                  <time dateTime={e.at} className="shrink-0 font-mono text-xs text-muted sm:w-36 sm:pt-0.5">
                    {new Date(e.at).toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB')}
                  </time>
                  <span className={`self-start rounded-md px-2 py-0.5 text-xs font-semibold ${LEVEL_STYLE[e.level]}`}>{e.level}</span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="font-medium">{e.event}{who && <span className="font-normal text-muted"> · {who}</span>}</span>
                    {e.details && <code className="break-all text-xs text-muted">{JSON.stringify(e.details)}</code>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
