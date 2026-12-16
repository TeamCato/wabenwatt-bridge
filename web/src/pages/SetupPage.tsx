import type { ReactNode } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import type { StatusView } from '../../../src/shared.ts';
import { AddTokenForm } from '../components/AddTokenForm.tsx';
import { PairingPanel } from '../components/PairingPanel.tsx';
import { DeviceCard } from '../components/DeviceCard.tsx';
import { MadeByTeamCato } from '../components/MadeByTeamCato.tsx';
import { MappingEditor } from '../components/MappingEditor.tsx';
import { SETUP_STEPS, SetupProgress, type SetupStep } from '../components/SetupProgress.tsx';
import { SourcesPanel } from '../components/SourcesPanel.tsx';
import { CheckList } from '../components/status.tsx';
import { Button, Card, LinkButton, Logo } from '../components/ui.tsx';
import { useI18n } from '../i18n/index.tsx';
import { api, queryClient, refreshStatus } from '../lib/api.ts';
import { deviceTypeLabel } from '../lib/devices.ts';

function Frame({ index, title, text, children, footer }: { index: number; title: string; text: ReactNode; children: ReactNode; footer: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen justify-center bg-paper px-4 py-8 text-ink md:px-6">
      <main className="flex w-full max-w-4xl flex-col gap-6">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-2.5">
            <Logo />
            <span className="text-[15px] font-bold">{t('setup.title')}</span>
          </span>
          <LinkButton to="/" variant="ghost">{t('setup.later')}</LinkButton>
        </div>
        <SetupProgress current={index} />
        <header className="flex flex-col gap-1.5">
          <h1 className="m-0 text-2xl font-bold">{title}</h1>
          <p className="m-0 max-w-2xl text-[15px] text-muted">{text}</p>
        </header>
        {children}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">{footer}</footer>
        <div className="mt-auto flex justify-center pt-6">
          <MadeByTeamCato />
        </div>
      </main>
    </div>
  );
}

export function SetupPage({ status }: { status: StatusView }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { step } = useParams();
  const index = SETUP_STEPS.indexOf(step as SetupStep);
  if (index < 1) return <Navigate to="/setup/devices" replace />;

  const go = (to: SetupStep) => navigate(`/setup/${to}`);
  const prev = SETUP_STEPS[index - 1]!;
  const back = index > 1 ? <Button variant="ghost" onClick={() => go(prev)}>{t('common.back')}</Button> : <span />;
  const nextButton = (to: SetupStep, enabled: boolean, label: string, hint: string) => (
    <div className="flex flex-wrap items-center gap-3">
      {!enabled && <span className="text-sm text-muted">{hint}</span>}
      {!enabled && <Button variant="ghost" onClick={() => go(to)}>{t('setup.skip')}</Button>}
      <Button variant="dark" disabled={!enabled} onClick={() => go(to)}>{label}</Button>
    </div>
  );

  const devices = status.devices;
  const needs = [...new Set(devices.map((d) => d.info.deviceType))]
    .filter((type) => type !== 'site')
    .map((type) => t(`setup.needsList.${type}`));

  if (step === 'devices') {
    return (
      <Frame index={index} title={t('setup.devicesTitle')} text={t('setup.devicesText')} footer={<>{back}{nextButton('sources', devices.length > 0, t('setup.nextSources'), t('setup.needDevice'))}</>}>
        {devices.map((d) => (
          <Card key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-4">
            <span className="flex flex-col">
              <strong>{d.info.name}</strong>
              <span className="text-[13px] text-muted">{[deviceTypeLabel(d, t), d.info.siteName].filter(Boolean).join(' · ')}</span>
            </span>
            <span className="font-mono text-xs text-muted">{t('devices.token', { hint: d.tokenHint })}</span>
          </Card>
        ))}
        <Card className="flex flex-col gap-3">
          <h2 className="m-0 text-base font-semibold">{t('pairing.title')}</h2>
          <PairingPanel pairing={status.pairing} link={status.link} />
        </Card>
        <Card className="flex flex-col gap-3">
          <p className="m-0 text-[13px] text-muted">{t('pairing.orToken')}</p>
          <AddTokenForm />
          <a href="https://wabenwatt.de/devices" target="_blank" rel="noreferrer" className="text-sm">{t('setup.noDeviceYet')}</a>
        </Card>
      </Frame>
    );
  }

  if (step === 'sources') {
    const delivering = status.sources.some((s) => s.channels.some((c) => c.value !== null));
    return (
      <Frame
        index={index}
        title={t('setup.sourcesTitle')}
        text={<>{t('setup.sourcesText')} {needs.length > 0 && t('setup.needs', { list: needs.join(', ') })}</>}
        footer={<>{back}{nextButton('mapping', delivering, t('setup.nextMapping'), t('setup.needSource'))}</>}
      >
        <SourcesPanel sources={status.sources} newPath={(d) => `/sources/new/${d}?back=/setup/sources`} foldFinds={false} />
        {status.sources.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {status.sources.map((s) => (
              <span key={s.id} className="rounded-full border border-line bg-card px-3 py-1.5 text-sm">
                {s.name} · {t('sources.channels', { n: s.channels.length })}
              </span>
            ))}
          </div>
        )}
      </Frame>
    );
  }

  if (step === 'mapping') {
    const mapped = devices.filter((d) => d.mapping !== null).length;
    return (
      <Frame index={index} title={t('setup.mappingTitle')} text={t('setup.mappingText')} footer={<>{back}{nextButton('test', mapped > 0, t('setup.nextTest'), t('setup.needMapping'))}</>}>
        {devices.map((d) => (
          <section key={d.id} className="flex flex-col gap-3">
            <h2 className="m-0 text-lg font-semibold">
              {d.info.name} <span className="text-sm font-normal text-muted">· {deviceTypeLabel(d, t)}</span>
            </h2>
            <MappingEditor device={d} sources={status.sources} compact />
          </section>
        ))}
      </Frame>
    );
  }

  const finish = async () => {
    await api.settings({ setupCompleted: true });
    await Promise.all([refreshStatus(), queryClient.invalidateQueries({ queryKey: ['meta'] })]);
    navigate('/');
  };

  return (
    <Frame index={index} title={t('setup.testTitle')} text={t('setup.testText')} footer={<>{back}<Button variant="primary" onClick={() => void finish()}>{t('setup.finish')}</Button></>}>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {devices.map((d) => (
          <div key={d.id} className="flex flex-col gap-3">
            <DeviceCard device={d} sources={status.sources} />
            {d.checks.length > 0 && <CheckList checks={d.checks} />}
          </div>
        ))}
      </div>
    </Frame>
  );
}
