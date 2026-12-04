import { useState, type FormEvent } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus } from '../lib/api.ts';
import { errorText } from '../lib/format.ts';
import { Alert, Button, Field, Input } from './ui.tsx';

// Paste a device token; the server checks it with whoami before storing it.
export function AddTokenForm({ onAdded }: { onAdded?: (id: string) => void }) {
  const { t } = useI18n();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.addDevice(token.trim());
      setToken('');
      setMessage({ tone: 'ok', text: t('devices.added', { name: result.info.name, type: t(`deviceType.${result.info.deviceType}`) }) });
      await refreshStatus();
      onAdded?.(result.id);
    } catch (error) {
      setMessage({ tone: 'error', text: errorText(error, t) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <Field id="token" label={t('devices.tokenLabel')}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id="token"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={t('devices.tokenPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            className="font-mono"
          />
          <Button type="submit" variant="primary" disabled={busy || token.trim().length < 8} className="shrink-0">
            {busy ? t('devices.checking') : t('devices.addToken')}
          </Button>
        </div>
      </Field>
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </form>
  );
}
