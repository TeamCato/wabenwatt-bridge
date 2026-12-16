import type { StatusView } from '../../../src/shared.ts';
import { Plus } from 'lucide-react';
import { Link } from 'react-router';
import { pendingDevices } from '../../../src/mapping/assistant.ts';
import { DeviceCard } from '../components/DeviceCard.tsx';
import { Alert, LinkButton, PageHeader } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { addDevicePath } from './AddDevicePage.tsx';

export function DevicesPage({ status }: { status: StatusView }) {
  const { t } = useI18n();
  const pending = pendingDevices(status.devices);
  return (
    <>
      <PageHeader
        title={t('devices.title')}
        text={t('devices.text')}
        actions={
          <LinkButton to="/add" variant="primary">
            <Plus size={16} aria-hidden="true" />
            {t('devices.add')}
          </LinkButton>
        }
      />
      {pending.length > 0 && (
        <Alert tone="info" className="flex flex-wrap items-center justify-between gap-3">
          <span>{t('add.pendingHint', { names: pending.map((d) => d.info.name).join(', ') })}</span>
          <LinkButton to={pending.length === 1 ? addDevicePath(pending[0]!, status) : '/add'} variant="dark">{t('add.setUp')}</LinkButton>
        </Alert>
      )}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {status.devices.map((d) => (
          <DeviceCard key={d.id} device={d} sources={status.sources} />
        ))}
        <Link
          to="/add"
          className="flex min-h-32 flex-col items-center justify-center gap-1.5 rounded-2xl border border-dashed border-line-strong p-5 text-center text-ink no-underline hover:bg-gray-soft"
        >
          <span className="inline-flex items-center gap-1.5 text-base font-semibold">
            <Plus size={18} aria-hidden="true" />
            {t('devices.add')}
          </span>
          <span className="text-[13px] text-muted">{t('add.tileText')}</span>
        </Link>
      </section>
    </>
  );
}
