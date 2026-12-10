import { useState, type FormEvent } from 'react';
import { REPORT_INTERVAL, type Locale, type StatusView } from '../../../src/shared.ts';
import { LinkSettings } from '../components/LinkSettings.tsx';
import { Alert, Button, Card, Checkbox, Field, Input, PageHeader, Select } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, queryClient, refreshStatus } from '../lib/api.ts';
import { errorText } from '../lib/format.ts';

export function SettingsPage({ status }: { status: StatusView }) {
  const { t } = useI18n();
  const [interval, setIntervalValue] = useState(String(status.reportIntervalSeconds));
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [pwMessage, setPwMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const save = async (input: Parameters<typeof api.settings>[0]) => {
    setMessage(null);
    try {
      await api.settings(input);
      await Promise.all([refreshStatus(), queryClient.invalidateQueries({ queryKey: ['meta'] })]);
      setMessage({ tone: 'ok', text: t('common.saved') });
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e, t) });
    }
  };

  const seconds = Number(interval);
  const intervalValid = Number.isInteger(seconds) && seconds >= REPORT_INTERVAL.min && seconds <= REPORT_INTERVAL.max;

  const changePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPwMessage(null);
    if (next.length < 8) return setPwMessage({ tone: 'error', text: t('setup.passwordShort') });
    try {
      await api.changePassword(current, next);
      setCurrent('');
      setNext('');
      setPwMessage({ tone: 'ok', text: t('settings.changed') });
    } catch (e) {
      setPwMessage({ tone: 'error', text: errorText(e, t) });
    }
  };

  return (
    <>
      <PageHeader title={t('settings.title')} text={t('settings.version', { version: status.version })} />
      <Card className="flex max-w-xl flex-col gap-4">
        <Field id="language" label={t('settings.language')}>
          <Select id="language" value={status.language} onChange={(e) => void save({ language: e.target.value as Locale })}>
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </Select>
        </Field>
        <Field id="interval" label={t('settings.interval')} hint={t('settings.intervalHint', { n: intervalValid ? seconds : REPORT_INTERVAL.default, min: REPORT_INTERVAL.min, max: REPORT_INTERVAL.max })}>
          <div className="flex gap-2">
            <Input id="interval" type="number" min={REPORT_INTERVAL.min} max={REPORT_INTERVAL.max} step={1} value={interval} onChange={(e) => setIntervalValue(e.target.value)} />
            <Button disabled={!intervalValid || seconds === status.reportIntervalSeconds} onClick={() => void save({ reportIntervalSeconds: seconds })} className="shrink-0">
              {t('common.save')}
            </Button>
          </div>
        </Field>
        <Checkbox id="update-check" label={t('settings.updateCheck')} checked={status.updateCheck} onChange={(v) => void save({ updateCheck: v })} />
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
      </Card>

      <LinkSettings link={status.link} pairing={status.pairing} />

      <Card className="flex max-w-xl flex-col gap-4">
        <h2 className="m-0 text-base font-semibold">{t('settings.password')}</h2>
        <form onSubmit={changePassword} className="flex flex-col gap-4">
          <Field id="pw-current" label={t('settings.current')}>
            <Input id="pw-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field id="pw-next" label={t('settings.newPassword')} hint={t('setup.passwordShort')}>
            <Input id="pw-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          {pwMessage && <Alert tone={pwMessage.tone}>{pwMessage.text}</Alert>}
          <Button type="submit" disabled={current === '' || next === ''} className="self-end">{t('common.save')}</Button>
        </form>
      </Card>
    </>
  );
}
