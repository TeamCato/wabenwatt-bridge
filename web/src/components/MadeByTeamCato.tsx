import { useI18n } from '../i18n/index.tsx';

/**
 * "made by teamCato", the quiet family sign of every teamCato app (teamCato
 * brand/README.md): the wordmark tinted like secondary text, linked to
 * teamcato.de. The PNG is black on transparent and used as a mask, so it
 * takes the text colour, also in dark mode.
 */
export function MadeByTeamCato({ className = '' }: { className?: string }) {
  const { t } = useI18n();
  const mask = 'url(/brand/teamcato-wordmark.png) left bottom / contain no-repeat';
  return (
    <a
      href="https://teamcato.de"
      target="_blank"
      rel="noreferrer"
      className={`inline-flex items-end gap-1.5 text-xs text-muted no-underline opacity-80 transition-opacity hover:opacity-100 ${className}`}
    >
      <span>{t('nav.madeBy')}</span>
      <span role="img" aria-label="teamCato" className="inline-block h-[15px] w-[95px] bg-current" style={{ mask, WebkitMask: mask }} />
    </a>
  );
}
