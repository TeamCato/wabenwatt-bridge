import { useState } from 'react';
import type { LinkView, PairingView } from '../../../src/shared.ts';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus } from '../lib/api.ts';
import { errorText, formatAgo } from '../lib/format.ts';
import { PairingPanel } from './PairingPanel.tsx';
import { Alert, Button, Card } from './ui.tsx';

// Settings › wabenwatt (docs/70 on wabenwatt.de): state of the pairing,
// "sync now", and "unlink", which only forgets the key here.
export function LinkSettings({ link, pairing }: { link: LinkView | null; pairing: PairingView }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);

  const run = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
      await refreshStatus();
      setMessage({ tone: 'ok', text: done });
    } catch (e) {
      setMessage({ tone: 'error', text: errorText(e, t) });
    } finally {
      setBusy(false);
      setConfirmUnlink(false);
    }
  };

  return (
    <Card className="flex max-w-xl flex-col gap-4">
      <h2 className="m-0 text-base font-semibold">{t('link.title')}</h2>
      {link ? (
        <div className="flex flex-col gap-1 text-sm">
          <span>
            {t(link.persistent ? 'link.persistent' : 'link.oneTime', { site: link.siteName })}
          </span>
          {link.persistent && !link.revoked && (
            <span className="text-[13px] text-muted">
              {t(link.autoAdopt ? 'link.autoAdoptOn' : 'link.autoAdoptOff')} · {t('link.lastSync', { ago: formatAgo(link.lastSyncAt, t) })}
            </span>
          )}
          {link.revoked && <Alert tone="error">{t('link.revoked')}</Alert>}
        </div>
      ) : (
        <p className="m-0 text-sm text-muted">{t('link.none')}</p>
      )}
      {link?.persistent && !link.revoked && (
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void run(() => api.syncLink(), t('link.synced'))} disabled={busy}>
            {t('link.syncNow')}
          </Button>
        </div>
      )}
      <PairingPanel pairing={pairing} link={link} />
      {link && (
        <div className="flex flex-col gap-2 border-t border-line pt-4">
          <p className="m-0 text-[13px] text-muted">{t('link.unlinkText')}</p>
          {confirmUnlink ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="danger" onClick={() => void run(() => api.unlink(), t('link.unlinked'))} disabled={busy}>
                {t('link.unlinkConfirm')}
              </Button>
              <Button variant="ghost" onClick={() => setConfirmUnlink(false)}>
                {t('common.cancel')}
              </Button>
            </div>
          ) : (
            <div>
              <Button variant="danger" onClick={() => setConfirmUnlink(true)}>
                {t('link.unlink')}
              </Button>
            </div>
          )}
          <a href={link.manageUrl} target="_blank" rel="noreferrer" className="text-sm">
            {t('link.manage')}
          </a>
        </div>
      )}
      {message && <Alert tone={message.tone}>{message.text}</Alert>}
    </Card>
  );
}
