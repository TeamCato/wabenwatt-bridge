import { Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { normalizePath, suggestChannel, type PathPart } from '../../../src/drivers/json-pick.ts';
import type { ChannelRole, DriverView, FieldSpec, TestChannel } from '../../../src/shared.ts';
import { useI18n } from '../i18n/index.tsx';
import { api } from '../lib/api.ts';
import { errorText, formatWatts } from '../lib/format.ts';
import { JsonPicker, pickId, type PickMode } from './JsonPicker.tsx';
import { Alert, Button, Card, Checkbox, Field, Input, Select } from './ui.tsx';

interface ChannelRow {
  key: string;
  label: string;
  unit: 'W' | 'kW' | '%';
  role: ChannelRole | '';
  path: string;
  topic: string;
}

const ROLES: ChannelRole[] = ['pv', 'ac_output', 'battery_power', 'soc', 'grid_power'];
const isChannelField = (f: FieldSpec) => f.type === 'channels-http' || f.type === 'channels-mqtt';

function rowsFrom(value: unknown): ChannelRow[] {
  if (!Array.isArray(value)) return [];
  return value.map((c: Record<string, unknown>) => ({
    key: String(c.key ?? ''),
    label: String(c.label ?? ''),
    unit: (c.unit as ChannelRow['unit']) ?? 'W',
    role: (c.role as ChannelRole | undefined) ?? '',
    path: String(c.path ?? ''),
    topic: String(c.topic ?? ''),
  }));
}

function rowsTo(rows: ChannelRow[], mqtt: boolean): Record<string, unknown>[] {
  return rows.map((r) => ({
    key: r.key.trim(),
    label: r.label.trim() || r.key.trim(),
    unit: r.unit,
    ...(r.role ? { role: r.role } : {}),
    ...(r.path.trim() ? { path: r.path.trim() } : {}),
    ...(mqtt ? { topic: r.topic.trim() } : {}),
  }));
}

const rowId = (r: ChannelRow, mode: PickMode) => (mode === 'mqtt' ? `${r.topic.trim()}\u0000${normalizePath(r.path)}` : normalizePath(r.path));
const isBlank = (r: ChannelRow, mode: PickMode) => r.path.trim() === '' && (mode === 'http' || r.topic.trim() === '');

/**
 * A click on a value in the raw JSON: a second click on a value already in use
 * removes its row; otherwise it fills the first blank row or adds one.
 */
export function applyPick(rows: ChannelRow[], parts: PathPart[], mode: PickMode): ChannelRow[] {
  const id = pickId(parts, mode);
  if (rows.some((r) => rowId(r, mode) === id)) return rows.filter((r) => rowId(r, mode) !== id);
  const c = suggestChannel(parts, mode, rows.filter((r) => !isBlank(r, mode)).map((r) => r.key));
  const row: ChannelRow = { key: c.key, label: c.label, unit: c.unit, role: c.role ?? '', path: c.path, topic: c.topic ?? '' };
  const blank = rows.findIndex((r) => isBlank(r, mode));
  return blank === -1 ? [...rows, row] : rows.map((r, i) => (i === blank ? row : r));
}

function ChannelEditor({ rows, onChange, mqtt }: { rows: ChannelRow[]; onChange: (rows: ChannelRow[]) => void; mqtt: boolean }) {
  const { t } = useI18n();
  const set = (i: number, patch: Partial<ChannelRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-1 gap-2 rounded-xl border border-line p-3 sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1.5fr_auto_auto_auto]">
          <Input aria-label={t('sources.channelEditor.key')} placeholder={t('sources.channelEditor.key')} value={r.key} onChange={(e) => set(i, { key: e.target.value })} />
          <Input aria-label={t('sources.channelEditor.label')} placeholder={t('sources.channelEditor.label')} value={r.label} onChange={(e) => set(i, { label: e.target.value })} />
          {mqtt ? (
            <div className="flex flex-col gap-2">
              <Input aria-label={t('sources.channelEditor.topic')} placeholder={t('sources.channelEditor.topic')} value={r.topic} onChange={(e) => set(i, { topic: e.target.value })} />
              <Input aria-label={t('sources.channelEditor.path')} placeholder={`${t('sources.channelEditor.path')} (${t('mapping.optional')})`} value={r.path} onChange={(e) => set(i, { path: e.target.value })} />
            </div>
          ) : (
            <Input aria-label={t('sources.channelEditor.path')} placeholder="$.data.power" value={r.path} onChange={(e) => set(i, { path: e.target.value })} className="font-mono" />
          )}
          <Select aria-label={t('sources.channelEditor.unit')} value={r.unit} onChange={(e) => set(i, { unit: e.target.value as ChannelRow['unit'] })}>
            <option value="W">W</option>
            <option value="kW">kW</option>
            <option value="%">%</option>
          </Select>
          <Select aria-label={t('sources.channelEditor.role')} value={r.role} onChange={(e) => set(i, { role: e.target.value as ChannelRole | '' })}>
            <option value="">{t('sources.channelEditor.none')}</option>
            {ROLES.map((role) => (
              <option key={role} value={role}>{t(`sources.roles.${role}`)}</option>
            ))}
          </Select>
          <Button variant="ghost" aria-label={t('mapping.removeChannel')} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            <Trash2 size={16} aria-hidden="true" />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        className="self-start border-dashed"
        onClick={() => onChange([...rows, { key: `value${rows.length + 1}`, label: '', unit: 'W', role: '', path: '', topic: '' }])}
      >
        <Plus size={16} aria-hidden="true" />
        {t('sources.channelEditor.add')}
      </Button>
    </div>
  );
}

export function TestResult({ channels }: { channels: TestChannel[] }) {
  const { t, l, locale } = useI18n();
  return (
    <ul className="m-0 flex list-none flex-col divide-y divide-line p-0">
      {channels.map((c) => (
        <li key={c.key} className="flex flex-wrap items-baseline justify-between gap-2 py-2 text-sm">
          <span className="flex flex-col">
            <span className="font-medium">{l(c.label)}</span>
            <span className="font-mono text-xs text-muted">{c.key}</span>
          </span>
          <span className="flex items-baseline gap-3">
            {c.hint && <span className="text-xs text-muted">{t(`sources.roles.${c.hint.role}`)}</span>}
            <span className="font-semibold">{c.value === null ? '–' : c.unit === 'W' ? formatWatts(c.value, locale) : `${c.value} ${c.unit}`}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * Fields of one driver, a test call and save. A new source must pass one
 * test before it can be saved (docs/68); an edit may keep masked secrets,
 * which a test cannot use, so it saves without.
 */
export function SourceForm({ driver, initial, initialRaw, initialPick, onSave }: {
  driver: DriverView;
  initial?: { name: string; config: Record<string, unknown> };
  // The source's last raw value, so an edit can pick paths before a new test.
  initialRaw?: unknown;
  initialPick?: PathPart[];
  onSave: (name: string, config: Record<string, unknown>) => Promise<void>;
}) {
  const { t, l } = useI18n();
  const [name, setName] = useState(initial?.name ?? l(driver.label));
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      driver.fields.filter((f) => !isChannelField(f)).map((f) => [f.name, String(initial?.config[f.name] ?? f.default ?? '')]),
    ),
  );
  const channelField = driver.fields.find(isChannelField);
  const pickMode: PickMode = channelField?.type === 'channels-mqtt' ? 'mqtt' : 'http';
  const [rows, setRows] = useState<ChannelRow[]>(() => {
    if (!channelField) return [];
    const start = initial ? rowsFrom(initial.config[channelField.name]) : [{ key: 'power', label: '', unit: 'W' as const, role: '' as const, path: '', topic: '' }];
    return initialPick ? applyPick(start, initialPick, pickMode) : start;
  });
  const [ack, setAck] = useState(Boolean(initial) || driver.notice === null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<{ forConfig: string; ok: true; channels: TestChannel[]; raw: unknown } | { ok: false; message: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const config: Record<string, unknown> = {};
  for (const f of driver.fields) {
    if (isChannelField(f)) config[f.name] = rowsTo(rows, f.type === 'channels-mqtt');
    else {
      const v = values[f.name]?.trim() ?? '';
      if (v !== '') config[f.name] = f.type === 'number' ? Number(v) : v;
    }
  }
  const configJson = JSON.stringify(config);
  const tested = test?.ok === true && test.forConfig === configJson;
  const raw = test?.ok ? test.raw : initialRaw;
  const used = new Set(rows.filter((r) => !isBlank(r, pickMode)).map((r) => rowId(r, pickMode)));
  const canSave = ack && name.trim() !== '' && (Boolean(initial) || tested);

  const runTest = async () => {
    setTesting(true);
    setError(null);
    try {
      const result = await api.testSource(driver.id, config);
      setTest(result.ok ? { ...result, forConfig: configJson } : result);
    } catch (e) {
      setTest({ ok: false, message: errorText(e, t) });
    } finally {
      setTesting(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await onSave(name.trim(), config);
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        {driver.notice && <Alert tone="warn">{l(driver.notice)}</Alert>}
        <Field id="source-name" label={t('sources.name')}>
          <Input id="source-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        {driver.fields.map((f) =>
          isChannelField(f) ? (
            <div key={f.name} className="flex flex-col gap-1.5">
              <span className="text-sm font-semibold">{l(f.label)}</span>
              {f.help && <span className="text-xs text-muted">{l(f.help)}</span>}
              <ChannelEditor rows={rows} onChange={setRows} mqtt={f.type === 'channels-mqtt'} />
              {raw !== undefined && raw !== null && (
                <div className="mt-2 flex flex-col gap-1.5">
                  <span className="text-sm font-semibold">{t('sources.pickTitle')}</span>
                  <span className="text-xs text-muted">{t('sources.pickHint')}</span>
                  <JsonPicker value={raw} mode={pickMode} used={used} onPick={(parts) => setRows((r) => applyPick(r, parts, pickMode))} />
                </div>
              )}
            </div>
          ) : (
            <Field key={f.name} id={`f-${f.name}`} label={l(f.label)} hint={f.help ? l(f.help) : undefined}>
              <Input
                id={`f-${f.name}`}
                type={f.type === 'password' ? 'password' : f.type === 'number' ? 'number' : 'text'}
                inputMode={f.type === 'url' ? 'url' : undefined}
                value={values[f.name] ?? ''}
                placeholder={f.placeholder}
                required={f.required}
                autoComplete={f.type === 'password' ? 'new-password' : 'off'}
                onChange={(e) => setValues((v) => ({ ...v, [f.name]: e.target.value }))}
              />
            </Field>
          ),
        )}
        {driver.notice && !initial && <Checkbox id="notice-ack" label={t('sources.noticeAck')} checked={ack} onChange={setAck} />}
      </Card>

      {test && (
        <Card className="flex flex-col gap-3">
          {test.ok ? (
            <>
              <Alert tone="ok">{t('sources.testOk', { n: test.channels.length })}</Alert>
              <TestResult channels={test.channels} />
              {!channelField && (
                <details className="text-sm">
                  <summary className="min-h-11 cursor-pointer content-center">{t('sources.raw')}</summary>
                  <pre className="m-0 max-h-80 overflow-auto rounded-xl bg-code p-3 text-xs">{JSON.stringify(test.raw, null, 2)}</pre>
                </details>
              )}
            </>
          ) : (
            <Alert tone="error">{t('sources.testFailed', { message: test.message === 'invalid_config' ? t('errors.invalid_config') : test.message })}</Alert>
          )}
        </Card>
      )}
      {error && <Alert tone="error">{error}</Alert>}

      <div className="flex flex-wrap items-center justify-end gap-2.5">
        {!initial && !tested && <span className="mr-auto text-sm text-muted">{t('sources.testFirst')}</span>}
        <Button onClick={() => void runTest()} disabled={testing}>
          {testing ? t('sources.testing') : t('common.test')}
        </Button>
        <Button type="submit" variant="primary" disabled={!canSave || saving}>
          {t('common.save')}
        </Button>
      </div>
    </form>
  );
}
