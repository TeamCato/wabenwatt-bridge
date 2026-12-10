import type { StatusView } from '../../../src/shared.ts';
import { AddTokenForm } from '../components/AddTokenForm.tsx';
import { PairingPanel } from '../components/PairingPanel.tsx';
import { DeviceCard } from '../components/DeviceCard.tsx';
import { Card, PageHeader } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';

export function DevicesPage({ status }: { status: StatusView }) {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t('devices.title')} text={t('devices.text')} />
      {status.devices.length === 0 ? (
        <p className="m-0 text-sm text-muted">{t('devices.empty')}</p>
      ) : (
        <section className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {status.devices.map((d) => (
            <DeviceCard key={d.id} device={d} sources={status.sources} />
          ))}
        </section>
      )}
      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-base font-semibold">{t('devices.add')}</h2>
        <PairingPanel pairing={status.pairing} link={status.link} />
        <p className="m-0 border-t border-line pt-3 text-[13px] text-muted">{t('pairing.orToken')}</p>
        <AddTokenForm />
        <a href="https://wabenwatt.de/devices" target="_blank" rel="noreferrer" className="text-sm">{t('setup.noDeviceYet')}</a>
      </Card>
    </>
  );
}
