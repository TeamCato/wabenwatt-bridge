import { useQuery } from '@tanstack/react-query';
import { Minus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ChannelRole, DeviceView, SourceView } from '../../../src/shared.ts';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus } from '../lib/api.ts';
import { reportErrorText } from '../lib/devices.ts';
import { errorText, formatWatts } from '../lib/format.ts';
import { channelId, draftFrom, invertMapping, mappingFrom, POWER_ROLES, type Draft, type ReportingType } from '../lib/mapping.ts';
import { CheckList } from './status.tsx';
import { Alert, Button, Card, Checkbox, Select } from './ui.tsx';

const POWER_UNITS = ['W', 'kW'];
const SOC_UNITS = ['%'];

function ChannelSelect({ id, label, value, onChange, sources, units, roles, emptyLabel }: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  sources: SourceView[];
  units: string[];
  roles: ChannelRole[];
  emptyLabel: string;
}) {
  const { t, l, locale } = useI18n();
  const groups = sources
    .map((s) => ({
      source: s,
      channels: s.channels
        .filter((c) => units.includes(c.unit))
        .sort((a, b) => Number(roles.includes(b.hint?.role as ChannelRole)) - Number(roles.includes(a.hint?.role as ChannelRole))),
    }))
    .filter((g) => g.channels.length > 0);
  const known = groups.some((g) => g.channels.some((c) => channelId(c) === value));
  const show = (v: number | null, unit: string) => (v === null ? '–' : unit === '%' ? `${Math.round(v)} %` : formatWatts(v, locale));
  return (
    <Select id={id} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{emptyLabel}</option>
      {value && !known && <option value={value}>{t('mapping.missing')}</option>}
      {groups.map(({ source, channels }) => (
        <optgroup key={source.id} label={source.name}>
          {channels.map((c) => (
            <option key={c.key} value={channelId(c)}>
              {l(c.label)} — {show(c.value, c.unit)}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}

function RecentAnswers({ device }: { device: DeviceView }) {
  const { t } = useI18n();
  if (device.recent.length === 0) return <span className="text-[13px] text-muted">{t('mapping.noAnswers')}</span>;
  return (
    <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {device.recent.slice(0, 10).map((r) => (
        <li
          key={r.at}
          title={r.kind === 'ok' ? new Date(r.at).toLocaleTimeString() : reportErrorText(r, t)}
          className={`rounded-md px-2 py-0.5 font-mono text-xs ${r.kind === 'ok' ? 'bg-green-soft text-green-text' : 'bg-red-soft text-red-text'}`}
        >
          {r.status ?? 'ERR'}
        </li>
      ))}
    </ul>
  );
}

/**
 * The three sections of docs/68 "Gerät": what Wabenwatt needs, what would be
 * sent (live preview), and the checks. `compact` drops the checks for the
 * setup wizard.
 */
export function MappingEditor({ device, sources, compact = false }: { device: DeviceView; sources: SourceView[]; compact?: boolean }) {
  const { t, locale } = useI18n();
  const type = device.info.deviceType as ReportingType;
  const saved = JSON.stringify(device.mapping);
  const [baseline, setBaseline] = useState(saved);
  const [draft, setDraft] = useState<Draft>(() => draftFrom(type, device.mapping));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (saved === baseline) return;
    setBaseline(saved);
    setDraft(draftFrom(type, device.mapping));
  }, [saved, baseline, type, device.mapping]);

  // No mapping yet: start from the server's suggestion.
  useEffect(() => {
    if (device.mapping !== null) return;
    let cancelled = false;
    void api.suggest(device.id).then((r) => {
      if (!cancelled && r.mapping) setDraft(draftFrom(type, r.mapping));
    });
    return () => {
      cancelled = true;
    };
  }, [device.id, device.mapping, type]);

  const mapping = mappingFrom(type, draft);
  const mappingJson = JSON.stringify(mapping);
  const dirty = mappingJson !== saved;
  const preview = useQuery({
    queryKey: ['preview', device.id, mappingJson],
    queryFn: () => api.preview(device.id, mapping!),
    enabled: mapping !== null,
    refetchInterval: 5000,
  });

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.setMapping(device.id, mapping);
      await refreshStatus();
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };

  const fix = async () => {
    if (!device.mapping) return;
    setError(null);
    try {
      await api.setMapping(device.id, invertMapping(device.mapping));
      await refreshStatus();
    } catch (e) {
      setError(errorText(e, t));
    }
  };

  const setId = (index: number, value: string) => setDraft((d) => ({ ...d, ids: d.ids.map((id, i) => (i === index ? value : id)) }));
  const roles = POWER_ROLES[type];
  const hasChannels = sources.some((s) => s.channels.length > 0);
  const splitLabels = type === 'battery' ? [t('mapping.charge'), t('mapping.discharge')] : [t('mapping.import'), t('mapping.export')];

  const needs = (
    <Card className="flex min-w-0 flex-1 basis-80 flex-col gap-4">
      <h2 className="m-0 text-base font-semibold">{t('mapping.needs')}</h2>
      {!hasChannels && <Alert tone="info">{t('mapping.noChannels')}</Alert>}
      <div className="flex flex-col gap-2">
        <span className="text-sm font-semibold">
          {t(`mapping.power.${type}`)} <span className="font-normal text-muted">{t('mapping.required')}</span>
        </span>
        {draft.mode === 'split'
          ? draft.ids.map((id, i) => (
              <div key={i} className="flex flex-col gap-1">
                <span className="text-[13px] text-muted">{splitLabels[i]}</span>
                <ChannelSelect id={`${device.id}-p${i}`} label={splitLabels[i]!} value={id} onChange={(v) => setId(i, v)} sources={sources} units={POWER_UNITS} roles={roles} emptyLabel={t('mapping.choose')} />
              </div>
            ))
          : draft.ids.map((id, i) => (
              <div key={i} className="flex items-center gap-2">
                <ChannelSelect id={`${device.id}-p${i}`} label={t(`mapping.power.${type}`)} value={id} onChange={(v) => setId(i, v)} sources={sources} units={POWER_UNITS} roles={roles} emptyLabel={t('mapping.choose')} />
                {draft.ids.length > 1 && (
                  <Button variant="ghost" aria-label={t('mapping.removeChannel')} onClick={() => setDraft((d) => ({ ...d, ids: d.ids.filter((_, j) => j !== i) }))}>
                    <Minus size={16} aria-hidden="true" />
                  </Button>
                )}
              </div>
            ))}
        {draft.mode !== 'split' && (
          <Checkbox id={`${device.id}-invert`} label={t('mapping.invert')} checked={draft.invert} onChange={(v) => setDraft((d) => ({ ...d, invert: v }))} />
        )}
        <span className="text-[13px] text-muted">{t(`mapping.expect.${type}`)}</span>
        {type === 'plant' && device.info.hasBattery && <span className="text-[13px] text-muted">{t('mapping.pluginHint')}</span>}
        <div className="flex flex-wrap gap-2">
          {draft.mode === 'sum' && (
            <Button variant="outline" className="border-dashed" onClick={() => setDraft((d) => ({ ...d, ids: [...d.ids, ''] }))}>
              {t('mapping.addChannel')}
            </Button>
          )}
          {type !== 'plant' && (
            <Button
              variant="outline"
              className="border-dashed"
              onClick={() =>
                setDraft((d) => (d.mode === 'split' ? { ...d, mode: 'single', ids: [d.ids[1] || d.ids[0] || ''] } : { ...d, mode: 'split', ids: ['', d.ids[0] ?? ''], invert: false }))
              }
            >
              {draft.mode === 'split' ? t('mapping.single') : t(`mapping.split.${type}`)}
            </Button>
          )}
        </div>
      </div>
      {type === 'battery' && (
        <div className="flex flex-col gap-2">
          <span className="text-sm font-semibold">
            {t('mapping.soc')} <span className="font-normal text-muted">{t('mapping.optional')}</span>
          </span>
          <ChannelSelect id={`${device.id}-soc`} label={t('mapping.soc')} value={draft.soc} onChange={(v) => setDraft((d) => ({ ...d, soc: v }))} sources={sources} units={SOC_UNITS} roles={['soc']} emptyLabel={t('mapping.noSoc')} />
        </div>
      )}
    </Card>
  );

  const data = preview.data;
  const sends = (
    <Card className="flex min-w-0 flex-1 basis-72 flex-col gap-3.5">
      <h2 className="m-0 text-base font-semibold">{t('mapping.sends')}</h2>
      {mapping === null ? (
        <span className="text-sm text-muted">{t('mapping.noReport')}</span>
      ) : data?.kind === 'skip' ? (
        <Alert tone="warn">{t(`mapping.skip.${data.reason}`)}</Alert>
      ) : data?.kind === 'ok' ? (
        <>
          <p className="m-0 text-3xl font-bold">
            {formatWatts(data.power, locale, type !== 'plant')}{' '}
            <span className="text-[15px] font-medium text-muted">{[sendWord(type, data.power, t), data.soc === null ? '' : `${Math.round(data.soc)} %`].filter(Boolean).join(' · ')}</span>
          </p>
          <pre className="m-0 whitespace-pre-wrap break-all rounded-xl bg-code px-3.5 py-3 text-[13px]">{JSON.stringify(data.body)}</pre>
        </>
      ) : (
        <span className="text-sm text-muted">{t('common.loading')}</span>
      )}
      {!dirty && device.nextReportInMs !== null && (
        <span className="text-[13px] text-muted">POST reports.wabenwatt.de/v1 · {t('mapping.nextReport', { s: Math.ceil(device.nextReportInMs / 1000) })}</span>
      )}
      {device.lastReport && device.lastReport.kind !== 'ok' && <Alert tone="error">{reportErrorText(device.lastReport, t)}</Alert>}
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold">{t('mapping.recent')}</span>
        <RecentAnswers device={device} />
      </div>
    </Card>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start gap-4">
        {needs}
        {sends}
        {!compact && (
          <Card className="flex min-w-0 flex-1 basis-72 flex-col gap-3">
            <h2 className="m-0 text-base font-semibold">{t('mapping.checks')}</h2>
            <CheckList checks={device.checks} onFix={() => void fix()} />
          </Card>
        )}
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {dirty && (
        <div className="flex flex-wrap items-center justify-end gap-2.5">
          <span className="mr-auto text-sm text-honey-text">{t('mapping.unsaved')}</span>
          <Button onClick={() => setDraft(draftFrom(type, device.mapping))}>{t('common.discard')}</Button>
          <Button variant="primary" disabled={busy || mapping === null} onClick={() => void save()}>
            {t('common.save')}
          </Button>
        </div>
      )}
    </div>
  );
}

function sendWord(type: ReportingType, power: number, t: (k: string) => string): string {
  if (type === 'plant' || Math.abs(power) < 1) return '';
  if (type === 'battery') return power > 0 ? t('mapping.discharging') : t('mapping.charging');
  return power > 0 ? t('mapping.importing') : t('mapping.exporting');
}
