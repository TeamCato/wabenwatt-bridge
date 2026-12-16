import { useI18n } from '../i18n/index.tsx';

export const SETUP_STEPS = ['password', 'devices', 'sources', 'mapping', 'test'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

// The step bar of an assistant: first run and "add a device" share it.
export function StepProgress({ labels, current }: { labels: string[]; current: number }) {
  const { t } = useI18n();
  return (
    <ol aria-label={t('setup.progress')} className="m-0 grid list-none gap-2 p-0" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
      {labels.map((label, i) => (
        <li key={label} className="flex flex-col gap-1.5" aria-current={i === current ? 'step' : undefined}>
          <span className={`h-1.5 rounded-full ${i < current ? 'bg-green' : i === current ? 'bg-ink' : 'bg-line'}`} />
          <span className={`text-[13px] ${i === current ? 'font-semibold text-ink' : 'text-muted'}`}>
            <span className="hidden sm:inline">{i + 1} · {label}</span>
            <span className="sm:hidden">{i + 1}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

export function SetupProgress({ current }: { current: number }) {
  const { t } = useI18n();
  return <StepProgress labels={SETUP_STEPS.map((step) => t(`setup.steps.${step}`))} current={current} />;
}
