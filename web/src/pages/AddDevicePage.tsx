import { CheckCircle2 } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import type { ChannelView, DeviceView, StatusView } from '../../../src/shared.ts';
import { ADD_STEPS, hasPowerValue, pendingDevices, resumeStep, sourceFits, type AddStep } from '../../../src/mapping/assistant.ts';
import { AddTokenForm } from '../components/AddTokenForm.tsx';
import { DeviceCard } from '../components/DeviceCard.tsx';
import { MappingEditor } from '../components/MappingEditor.tsx';
import { PairingPanel } from '../components/PairingPanel.tsx';
import { SourceHealthIcon, SourcesPanel } from '../components/SourcesPanel.tsx';
import { CheckList, StatusBadge } from '../components/status.tsx';
import { Alert, Button, Card, LinkButton } from '../components/ui.tsx';
import { WizardFrame } from '../components/WizardFrame.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, refreshStatus } from '../lib/api.ts';
import { deviceTypeLabel } from '../lib/devices.ts';
import { errorText, formatWatts } from '../lib/format.ts';

const WABENWATT_DEVICES = 'https://wabenwatt.de/devices';

/** Where the assistant continues for a device that reports nothing yet. */
export function addDevicePath(device: DeviceView, status: StatusView): string {
  return `/add/${device.id}/${resumeStep(device, status.sources)}`;
}

function Frame({ step, title, text, children, footer }: { step: AddStep; title: string; text: ReactNode; children: ReactNode; footer: ReactNode }) {
  const { t } = useI18n();
  return (
    <WizardFrame
      heading={t('add.title')}
      exit={{ to: '/devices', label: t('setup.later') }}
      steps={ADD_STEPS.map((s) => t(`add.steps.${s}`))}
      current={ADD_STEPS.indexOf(step)}
      title={title}
      text={text}
      footer={footer}
    >
      {children}
    </WizardFrame>
  );
}

// Step 1 with a persistent pairing: the bridge fetches what was created on wabenwatt.de.
function FetchFromWabenwatt({ status, foundNothing, onSynced }: { status: StatusView; foundNothing: boolean; onSynced: () => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { link } = status;
  // Whether new devices are adopted is only known after the first sync, two
  // seconds after pairing; until then offer the sync, not a second pairing.
  const chosenOnly = link !== null && !link.autoAdopt && link.lastSyncAt !== null;
  if (!link?.persistent || link.revoked || chosenOnly) {
    return (
      <>
        {link?.persistent && !link.revoked && <p className="m-0 text-sm">{t('add.linkedChosen', { site: link.siteName })}</p>}
        <PairingPanel pairing={status.pairing} link={link} />
      </>
    );
  }
  const sync = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.syncLink();
      await refreshStatus();
      onSynced();
    } catch (e) {
      setError(errorText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <p className="m-0 text-sm">{t('add.linkedAuto', { site: link.siteName })}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="primary" onClick={() => void sync()} disabled={busy}>{t('link.syncNow')}</Button>
        <a href={WABENWATT_DEVICES} target="_blank" rel="noreferrer" className="text-sm">{t('add.createOnWabenwatt')}</a>
      </div>
      {foundNothing && !busy && !error && <Alert tone="info">{t('add.syncNothing')}</Alert>}
      {error && <Alert tone="error">{error}</Alert>}
    </>
  );
}

function DeviceStep({ status }: { status: StatusView }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [synced, setSynced] = useState(false);
  const pending = pendingDevices(status.devices);
  const only = pending.length === 1 ? pending[0]! : null;
  return (
    <Frame
      step="device"
      title={t('add.deviceTitle')}
      text={t('add.deviceText')}
      footer={
        <>
          <span />
          {only ? (
            <LinkButton to={addDevicePath(only, status)} variant="dark">{t('add.continueWith', { name: only.info.name })}</LinkButton>
          ) : (
            <span className="text-sm text-muted">{t('add.chooseDevice')}</span>
          )}
        </>
      }
    >
      {pending.length > 0 && (
        <section aria-labelledby="pending-h" className="flex flex-col gap-2.5">
          <h2 id="pending-h" className="m-0 text-base font-semibold">{t('add.pending')}</h2>
          {pending.map((d) => (
            <Card key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
              <span className="flex min-w-0 flex-col">
                <strong>{d.info.name}</strong>
                <span className="text-[13px] text-muted">{[deviceTypeLabel(d, t), d.info.siteName].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="flex flex-wrap items-center gap-3">
                <StatusBadge status={d.status} isNew={d.isNew} />
                <LinkButton to={addDevicePath(d, status)} variant="primary">{t('add.setUp')}</LinkButton>
              </span>
            </Card>
          ))}
        </section>
      )}
      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-base font-semibold">{t('add.fetchTitle')}</h2>
        <FetchFromWabenwatt status={status} foundNothing={synced && pending.length === 0} onSynced={() => setSynced(true)} />
      </Card>
      <Card className="flex flex-col gap-3">
        <p className="m-0 text-[13px] text-muted">{t('pairing.orToken')}</p>
        <AddTokenForm onAdded={(id) => navigate(`/add/${id}/source`)} />
        <a href={WABENWATT_DEVICES} target="_blank" rel="noreferrer" className="text-sm">{t('setup.noDeviceYet')}</a>
      </Card>
    </Frame>
  );
}

function FitLine({ channel }: { channel: ChannelView }) {
  const { t, l, locale } = useI18n();
  const value = channel.value === null ? '–' : channel.unit === 'W' ? formatWatts(channel.value, locale) : `${channel.value} ${channel.unit}`;
  return (
    <span className="flex items-start gap-1.5 text-[13px] text-green-text">
      <CheckCircle2 size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span>
        {t('add.fits', { label: l(channel.label), value })}
        {channel.usedBy.length > 0 && <span className="text-muted"> · {t('add.usedBy', { devices: channel.usedBy.join(', ') })}</span>}
      </span>
    </span>
  );
}

function SourceStep({ device, status }: { device: DeviceView; status: StatusView }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const fits = sourceFits(device, status.sources);
  const ready = hasPowerValue(status.sources);
  const here = `/add/${device.id}/source`;
  const need = device.info.deviceType === 'site' ? '' : t(`setup.needsList.${device.info.deviceType}`);
  return (
    <Frame
      step="source"
      title={t('add.sourceTitle', { name: device.info.name })}
      text={t('add.sourceText', { list: need })}
      footer={
        <>
          <Button variant="ghost" onClick={() => navigate('/add')}>{t('common.back')}</Button>
          <div className="flex flex-wrap items-center gap-3">
            {!ready && <span className="text-sm text-muted">{t('setup.needSource')}</span>}
            <Button variant="dark" disabled={!ready} onClick={() => navigate(`/add/${device.id}/mapping`)}>{t('setup.nextMapping')}</Button>
          </div>
        </>
      }
    >
      {fits.length > 0 && (
        <section aria-labelledby="have-h" className="flex flex-col gap-2.5">
          <h2 id="have-h" className="m-0 text-base font-semibold">{t('sources.existing')}</h2>
          {fits.map(({ source, matching }) => (
            <Card key={source.id} className="flex items-start gap-3 py-4">
              <span className="mt-1"><SourceHealthIcon source={source} /></span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-semibold">{source.name}</span>
                <span className="truncate text-[13px] text-muted">{source.address}</span>
                {matching.length > 0
                  ? matching.slice(0, 3).map((c) => <FitLine key={c.key} channel={c} />)
                  : <span className="text-[13px] text-muted">{t('add.noFit')}</span>}
              </div>
            </Card>
          ))}
          {fits.some((f) => f.matching.length > 0) && <Alert tone="ok">{t('add.fitFound')}</Alert>}
        </section>
      )}
      <section aria-labelledby="new-h" className="flex flex-col gap-4">
        <h2 id="new-h" className="m-0 text-base font-semibold">{t('add.newSource')}</h2>
        <SourcesPanel sources={status.sources} showExisting={false} newPath={(d) => `/sources/new/${d}?back=${encodeURIComponent(here)}`} />
      </section>
    </Frame>
  );
}

function MappingStep({ device, status }: { device: DeviceView; status: StatusView }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const saved = device.mapping !== null;
  return (
    <Frame
      step="mapping"
      title={t('add.mappingTitle', { name: device.info.name })}
      text={t('add.mappingText')}
      footer={
        <>
          <Button variant="ghost" onClick={() => navigate(`/add/${device.id}/source`)}>{t('common.back')}</Button>
          <div className="flex flex-wrap items-center gap-3">
            {!saved && <span className="text-sm text-muted">{t('add.needSaved')}</span>}
            <Button variant="dark" disabled={!saved} onClick={() => navigate(`/add/${device.id}/test`)}>{t('setup.nextTest')}</Button>
          </div>
        </>
      }
    >
      <MappingEditor device={device} sources={status.sources} compact />
    </Frame>
  );
}

function TestStep({ device, status }: { device: DeviceView; status: StatusView }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  return (
    <Frame
      step="test"
      title={t('add.testTitle', { name: device.info.name })}
      text={t('setup.testText')}
      footer={
        <>
          <Button variant="ghost" onClick={() => navigate(`/add/${device.id}/mapping`)}>{t('common.back')}</Button>
          <div className="flex flex-wrap items-center gap-3">
            <LinkButton to="/add" variant="ghost">{t('add.another')}</LinkButton>
            <LinkButton to="/" variant="primary">{t('setup.finish')}</LinkButton>
          </div>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <DeviceCard device={device} sources={status.sources} />
        {device.checks.length > 0 && <CheckList checks={device.checks} />}
      </div>
    </Frame>
  );
}

const DEVICE_STEPS = { source: SourceStep, mapping: MappingStep, test: TestStep } as const;

/**
 * "Gerät hinzufügen" from A to Z, like the first-run assistant but for one
 * device: get it from wabenwatt.de, find its source, map the value, watch the
 * first report. Every step saves on its own, so leaving loses nothing.
 */
export function AddDevicePage({ status }: { status: StatusView }) {
  const { id, step } = useParams();
  if (!id) return <DeviceStep status={status} />;
  const device = status.devices.find((d) => d.id === id);
  const Step = DEVICE_STEPS[step as keyof typeof DEVICE_STEPS];
  if (!device || !Step) return <Navigate to="/add" replace />;
  return <Step device={device} status={status} />;
}
