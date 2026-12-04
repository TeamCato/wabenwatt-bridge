import type { Translate } from '../i18n/index.tsx';

export function formatWatts(value: number | null, locale: string, signed = false): string {
  if (value === null) return '–';
  const n = Math.round(value);
  const text = Math.abs(n).toLocaleString(locale === 'de' ? 'de-DE' : 'en-GB');
  const sign = n < 0 ? '−' : signed && n > 0 ? '+' : '';
  return `${sign}${text} W`;
}

export function formatAgo(at: number | null, t: Translate, now = Date.now()): string {
  if (at === null) return t('common.never');
  const s = Math.max(0, Math.round((now - at) / 1000));
  const time = s < 90 ? t('common.seconds', { n: s }) : s < 5400 ? t('common.minutes', { n: Math.round(s / 60) }) : t('common.hours', { n: Math.round(s / 3600) });
  return t('common.ago', { time });
}

export function errorText(error: unknown, t: Translate): string {
  const code = (error as { code?: string } | null)?.code;
  if (code) {
    const text = t(`errors.${code}`);
    if (text !== `errors.${code}`) return text;
  }
  return t('errors.unknown', { message: error instanceof Error ? error.message : String(error) });
}
