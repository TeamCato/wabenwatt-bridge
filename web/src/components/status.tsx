import { AlertTriangle, CheckCircle2, CircleDashed, Clock, Loader2, OctagonX, PauseCircle, XCircle } from 'lucide-react';
import type { CheckResult, DeviceStatus } from '../../../src/shared.ts';
import { useI18n } from '../i18n/index.tsx';

// One look for each status everywhere (docs/68, "Zustände"): word + icon, never colour alone.
const STYLE: Record<DeviceStatus, { className: string; Icon: typeof CheckCircle2 }> = {
  reporting: { className: 'bg-green-soft text-green-text', Icon: CheckCircle2 },
  checking: { className: 'bg-blue-soft text-blue-text', Icon: Loader2 },
  warning: { className: 'bg-honey-soft text-honey-text', Icon: AlertTriangle },
  waiting: { className: 'bg-gray-soft text-muted', Icon: Clock },
  rejected: { className: 'bg-red-soft text-red-text', Icon: XCircle },
  stopped: { className: 'bg-red-soft text-red-text', Icon: OctagonX },
  unmapped: { className: 'bg-gray-soft text-muted', Icon: CircleDashed },
  paused: { className: 'bg-gray-soft text-muted', Icon: PauseCircle },
};

// `isNew`: brought in by a persistent pairing and not mapped yet (docs/70).
export function StatusBadge({ status, isNew = false }: { status: DeviceStatus; isNew?: boolean }) {
  const { t } = useI18n();
  const showNew = isNew && status === 'unmapped';
  const { className, Icon } = showNew ? { className: 'bg-blue-soft text-blue-text', Icon: CircleDashed } : STYLE[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${className}`}>
      <Icon size={14} aria-hidden="true" />
      {showNew ? t('status.isNew') : t(`status.${status}`)}
    </span>
  );
}

export function CheckList({ checks, onFix }: { checks: CheckResult[]; onFix?: (fix: NonNullable<CheckResult['fix']>) => void }) {
  const { t } = useI18n();
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0">
      {checks.map((c) => (
        <li key={c.id} className={c.state === 'warn' ? 'rounded-xl border border-honey-line bg-honey-soft p-3 text-sm' : 'flex items-start gap-2 text-sm'}>
          {c.state === 'warn' ? (
            <div className="flex flex-col gap-2">
              <span className="flex items-start gap-2 text-honey-text"><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><span className="text-ink">{t(c.messageKey, c.values)}</span></span>
              {c.fix && onFix && (
                <button type="button" onClick={() => onFix(c.fix!)} className="min-h-11 self-start rounded-xl bg-ink px-4 text-sm font-semibold text-paper">
                  {t('mapping.invert')}
                </button>
              )}
            </div>
          ) : (
            <>
              {c.state === 'ok' ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-green-text" aria-hidden="true" /> : <Loader2 size={16} className="mt-0.5 shrink-0 text-blue-text" aria-hidden="true" />}
              <span>{t(c.messageKey, c.values)}</span>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function Sparkline({ values, tone }: { values: number[]; tone: 'green' | 'honey' | 'gray' }) {
  if (values.length < 2) return <div className="h-10" aria-hidden="true" />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values.map((v, i) => `${(i / (values.length - 1)) * 300},${36 - ((v - min) / span) * 32}`).join(' ');
  const stroke = tone === 'green' ? '#82c67c' : tone === 'honey' ? '#de911d' : '#a39d91';
  return (
    <svg viewBox="0 0 300 40" className="h-10 w-full" preserveAspectRatio="none" aria-hidden="true">
      <polyline points={points} fill="none" stroke={stroke} strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
