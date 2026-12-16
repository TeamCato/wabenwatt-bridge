import { useEffect, useState } from 'react';
import type { LinkView, PairingView } from '../../../src/shared.ts';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus } from '../lib/api.ts';
import { errorText } from '../lib/format.ts';
import { Alert, Button } from './ui.tsx';

// "Mit wabenwatt koppeln" (docs/70 on wabenwatt.de): start a pairing, show the
// code and the link to wabenwatt.de/bridge, and the result once confirmed. The
// state itself lives on the server and comes with /api/status.
export function PairingPanel({ pairing, link }: { pairing: PairingView; link: LinkView | null }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refreshStatus();
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  const start = () => run(() => api.startPairing());
  const cancel = () => run(() => api.cancelPairing());

  if (pairing.phase === 'waiting') {
    return (
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm">{t('pairing.waitingText')}</p>
        <div className="flex flex-wrap items-center gap-4">
          <span className="rounded-xl border border-line bg-gray-soft px-4 py-2 font-mono text-2xl font-bold tracking-[0.2em]">
            {pairing.userCode}
          </span>
          <a href={pairing.verifyUrlComplete} target="_blank" rel="noreferrer" className="text-sm">
            {t('pairing.open', { url: pairing.verifyUrl.replace(/^https?:\/\//, '') })}
          </a>
        </div>
        <p className="m-0 text-[13px] text-muted">
          <Remaining expiresAt={pairing.expiresAt} />
        </p>
        <div>
          <Button variant="ghost" onClick={() => void cancel()} disabled={busy}>
            {t('common.cancel')}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {pairing.phase === 'done' && (
        <Alert tone="ok">
          {t(pairing.persistent ? 'pairing.donePersistent' : 'pairing.done', { count: pairing.count, site: pairing.siteName })}
        </Alert>
      )}
      {pairing.phase === 'ended' && (
        <Alert tone="error">
          {pairing.reason === 'failed' && pairing.code
            ? errorText({ code: pairing.code }, t)
            : t(`pairing.ended.${pairing.reason}`)}
        </Alert>
      )}
      {pairing.phase !== 'done' && (
        <p className="m-0 text-sm">{link && !link.revoked ? t('pairing.againText') : t('pairing.text')}</p>
      )}
      <div>
        <Button variant="primary" onClick={() => void start()} disabled={busy || pairing.phase === 'starting'}>
          {pairing.phase === 'starting' ? t('pairing.starting') : link && !link.revoked ? t('pairing.again') : t('pairing.start')}
        </Button>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
    </div>
  );
}

function Remaining({ expiresAt }: { expiresAt: number }) {
  const { t } = useI18n();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.max(0, Math.round((expiresAt - now) / 1000));
  const text = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return <>{t('pairing.remaining', { time: text })}</>;
}
