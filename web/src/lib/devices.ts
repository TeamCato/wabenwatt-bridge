import type { DeviceView, LocalizedText, SourceView } from '../../../src/shared.ts';
import type { Translate } from '../i18n/index.tsx';
import { formatWatts } from './format.ts';
import { findChannel } from './mapping.ts';

export function deviceTypeLabel(device: DeviceView, t: Translate): string {
  const type = t(`deviceType.${device.info.deviceType}`);
  return device.info.deviceType === 'plant' && device.info.systemClass ? `${type} · ${t(`plantKind.${device.info.systemClass}`)}` : type;
}

// The big number on a device card plus the short word next to it.
export function deviceValue(device: DeviceView, t: Translate, locale: string): { value: string; extra: string } {
  const { power, soc } = device;
  switch (device.info.deviceType) {
    case 'battery': {
      const word = power === null || Math.abs(power) < 1 ? '' : power > 0 ? t('mapping.discharging') : t('mapping.charging');
      return { value: formatWatts(power, locale, true), extra: [soc === null ? '' : `${Math.round(soc)} %`, word].filter(Boolean).join(' · ') };
    }
    case 'meter': {
      const word = power === null || Math.abs(power) < 1 ? '' : power > 0 ? t('mapping.importing') : t('mapping.exporting');
      return { value: formatWatts(power, locale, true), extra: word };
    }
    default:
      return { value: formatWatts(power, locale), extra: 'PV' };
  }
}

export function deviceSource(device: DeviceView, sources: SourceView[], t: Translate, l: (text: LocalizedText) => string): string {
  const terms = device.mapping?.power ?? [];
  if (terms.length === 0) return t('overview.notMapped');
  const found = terms.map((term) => findChannel(sources, term));
  const sourceNames = [...new Set(found.map((f) => f?.source.name ?? '?'))].join(', ');
  const channels = found.map((f, i) => (f ? l(f.channel.label) : terms[i]!.key)).join(' + ');
  return t('overview.fromSource', { source: sourceNames, channel: channels });
}

export function needsAttention(device: DeviceView): boolean {
  return ['warning', 'rejected', 'stopped', 'unmapped', 'waiting'].includes(device.status);
}

export function reportErrorText(record: { code: string | null; status: number | null; message: string | null; kind: string }, t: Translate): string {
  if (record.kind === 'failed') return t('wabenwattError.failed', { message: record.message ?? '' });
  if (record.code) {
    const text = t(`wabenwattError.${record.code}`);
    if (text !== `wabenwattError.${record.code}`) return text;
  }
  return t('wabenwattError.unknown', { status: record.status ?? '?' });
}
