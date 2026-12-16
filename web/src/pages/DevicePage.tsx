import { ArrowLeft } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router';
import type { StatusView } from '../../../src/shared.ts';
import { MappingEditor } from '../components/MappingEditor.tsx';
import { StatusBadge } from '../components/status.tsx';
import { Alert, Button, Card, Field, Input, LinkButton } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus } from '../lib/api.ts';
import { deviceTypeLabel } from '../lib/devices.ts';
import { errorText } from '../lib/format.ts';
import { addDevicePath } from './AddDevicePage.tsx';

export function DevicePage({ status }: { status: StatusView }) {
  const { t } = useI18n();
  const { id } = useParams();
  const navigate = useNavigate();
  const device = status.devices.find((d) => d.id === id);
  const [token, setToken] = useState('');
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  if (!device) return <Navigate to="/devices" replace />;

  const run = async (action: () => Promise<unknown>, ok?: string) => {
    setMessage(null);
    try {
      await action();
      await refreshStatus();
      if (ok) setMessage({ tone: 'ok', text: ok });
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e, t) });
    }
  };

  const replace = (event: FormEvent) => {
    event.preventDefault();
    void run(() => api.replaceToken(device.id, token.trim()), t('common.saved')).then(() => setToken(''));
  };

  const remove = () => {
    if (!window.confirm(t('devices.removeConfirm', { name: device.info.name }))) return;
    void run(() => api.removeDevice(device.id)).then(() => navigate('/devices'));
  };

  const sub = [deviceTypeLabel(device, t), device.info.siteName ? t('devices.site', { name: device.info.siteName }) : null, t('devices.token', { hint: device.tokenHint })]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <Link to="/devices" className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm no-underline">
        <ArrowLeft size={16} aria-hidden="true" />
        {t('nav.devices')}
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-2xl font-bold">{device.info.name}</h1>
          <p className="m-0 text-[15px] text-muted">{sub}</p>
        </div>
        <StatusBadge status={device.status} />
      </header>
      {device.mapping === null && (
        <Alert tone="info" className="flex flex-wrap items-center justify-between gap-3">
          <span>{t('add.notReporting')}</span>
          <LinkButton to={addDevicePath(device, status)} variant="dark">{t('add.setUp')}</LinkButton>
        </Alert>
      )}
      {!device.enabled && <Alert tone="info">{t('devices.paused')}</Alert>}
      {device.status === 'stopped' && <Alert tone="error">{t('wabenwattError.PLANT_TOKEN_INVALID')}</Alert>}

      <MappingEditor device={device} sources={status.sources} />

      <Card className="flex flex-col gap-4">
        <h2 className="m-0 text-base font-semibold">{t('devices.manage')}</h2>
        {message && <Alert tone={message.tone}>{message.text}</Alert>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void run(() => api.setDeviceEnabled(device.id, !device.enabled))}>
            {device.enabled ? t('devices.pause') : t('devices.resume')}
          </Button>
          <Button onClick={() => void run(() => api.refreshDevice(device.id), t('common.saved'))}>{t('devices.refresh')}</Button>
          <a href="https://wabenwatt.de/devices" target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center px-2 text-sm">
            {t('devices.openOnWabenwatt')}
          </a>
        </div>
        <form onSubmit={replace} className="flex flex-col gap-2">
          <Field id="new-token" label={t('devices.replaceToken')}>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input id="new-token" value={token} onChange={(e) => setToken(e.target.value)} placeholder={t('devices.tokenPlaceholder')} autoComplete="off" spellCheck={false} className="font-mono" />
              <Button type="submit" disabled={token.trim().length < 8} className="shrink-0">{t('common.save')}</Button>
            </div>
          </Field>
        </form>
        <Button variant="danger" onClick={remove} className="self-start">{t('devices.removeDevice')}</Button>
      </Card>
    </>
  );
}
