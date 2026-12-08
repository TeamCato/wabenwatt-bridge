import { Check, Copy } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useI18n } from '../i18n/index.tsx';
import { Alert, Button } from './ui.tsx';

const COMMAND = 'docker compose pull && docker compose up -d';

/**
 * How to update, shown when a newer release exists or wabenwatt.de refuses
 * this version. The bridge never updates itself: that would need the Docker
 * socket, which is root on the host (docs/68).
 */
export function UpdateHint({ tone, children }: { tone: 'info' | 'error'; children: ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(COMMAND);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard over plain http on some browsers: the command stays selectable.
    }
  };

  return (
    <Alert tone={tone} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span>{children}</span>
        <Button variant="outline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? t('update.hide') : t('update.how')}
        </Button>
      </div>
      {open && (
        <div className="flex flex-col gap-2">
          <span>{t('update.compose')}</span>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg bg-code px-3 py-2 font-mono text-xs text-ink select-all">{COMMAND}</code>
            <Button variant="outline" aria-label={t('update.copy')} onClick={() => void copy()}>
              {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
              {copied ? t('update.copied') : t('update.copy')}
            </Button>
          </div>
          <span>{t('update.nas')}</span>
          <span>{t('update.kept')}</span>
        </div>
      )}
    </Alert>
  );
}
