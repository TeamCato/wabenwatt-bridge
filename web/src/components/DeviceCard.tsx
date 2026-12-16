import { Link } from 'react-router';
import type { DeviceView, SourceView } from '../../../src/shared.ts';
import { useI18n } from '../i18n/index.tsx';
import { deviceSource, deviceTypeLabel, deviceValue } from '../lib/devices.ts';
import { Sparkline, StatusBadge } from './status.tsx';

const SPARK_TONE = { reporting: 'green', checking: 'green', warning: 'honey' } as const;

export function DeviceCard({ device, sources }: { device: DeviceView; sources: SourceView[] }) {
  const { t, l, locale } = useI18n();
  const { value, extra } = deviceValue(device, t, locale);
  const tone = SPARK_TONE[device.status as keyof typeof SPARK_TONE] ?? 'gray';
  return (
    <Link
      to={`/devices/${device.id}`}
      className="flex flex-col gap-3 rounded-2xl border border-line bg-card p-4 text-ink no-underline transition hover:border-line-strong md:p-5"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-base font-semibold">{device.info.name}</span>
          <span className="text-[13px] text-muted">{deviceTypeLabel(device, t)}</span>
        </div>
        <StatusBadge status={device.status} isNew={device.isNew} />
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-bold tracking-tight">{value}</span>
        <span className="text-sm text-muted">{extra}</span>
      </div>
      {device.info.deviceType === 'battery' && device.soc !== null && (
        <div className="h-1.5 overflow-hidden rounded-full bg-gray-soft" aria-hidden="true">
          <div className="h-full rounded-full bg-green" style={{ width: `${Math.max(0, Math.min(100, device.soc))}%` }} />
        </div>
      )}
      <Sparkline values={device.sparkline} tone={tone} />
      <span className="text-[13px] text-muted">{deviceSource(device, sources, t, l)}</span>
    </Link>
  );
}
