import { useI18n } from '../i18n/index.tsx';

export const SETUP_STEPS = ['password', 'devices', 'sources', 'mapping', 'test'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export function SetupProgress({ current }: { current: number }) {
  const { t } = useI18n();
  return (
    <ol aria-label={t('setup.progress')} className="m-0 grid list-none grid-cols-5 gap-2 p-0">
      {SETUP_STEPS.map((step, i) => (
        <li key={step} className="flex flex-col gap-1.5" aria-current={i === current ? 'step' : undefined}>
          <span className={`h-1.5 rounded-full ${i < current ? 'bg-green' : i === current ? 'bg-ink' : 'bg-line'}`} />
          <span className={`text-[13px] ${i === current ? 'font-semibold text-ink' : 'text-muted'}`}>
            <span className="hidden sm:inline">{i + 1} · {t(`setup.steps.${step}`)}</span>
            <span className="sm:hidden">{i + 1}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}
