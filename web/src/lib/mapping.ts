import type { ChannelRole, ChannelView, Mapping, SourceView, Term, WabenwattDeviceType } from '../../../src/shared.ts';

// The editor works on a flat draft; it is converted to the server's Mapping
// (a sum of terms) only when previewing or saving.

export type ReportingType = Exclude<WabenwattDeviceType, 'site'>;
export type PowerMode = 'single' | 'split' | 'sum';

export interface Draft {
  mode: PowerMode;
  // Channel ids ("sourceId|key"); '' = not chosen yet. In split mode:
  // battery [charge, discharge], meter [import, export].
  ids: string[];
  invert: boolean;
  soc: string;
}

export const POWER_ROLES: Record<ReportingType, ChannelRole[]> = {
  plant: ['pv', 'ac_output'],
  battery: ['battery_power'],
  meter: ['grid_power'],
};

// Factor of the [first, second] term in split mode.
const SPLIT_FACTORS: Record<'battery' | 'meter', [1 | -1, 1 | -1]> = {
  battery: [-1, 1],
  meter: [1, -1],
};

export const channelId = (t: { sourceId: string; key: string }): string => `${t.sourceId}|${t.key}`;

export function parseChannelId(id: string): { sourceId: string; key: string } | null {
  const i = id.indexOf('|');
  return i <= 0 ? null : { sourceId: id.slice(0, i), key: id.slice(i + 1) };
}

export function draftFrom(type: ReportingType, mapping: Mapping | null): Draft {
  const power = mapping?.power ?? [];
  const soc = mapping?.soc?.[0] ? channelId(mapping.soc[0]) : '';
  if (type !== 'plant' && power.length === 2 && power.every((t) => t.abs)) {
    const [f0] = SPLIT_FACTORS[type];
    const ordered = power[0]!.factor === f0 ? power : [power[1]!, power[0]!];
    return { mode: 'split', ids: ordered.map(channelId), invert: false, soc };
  }
  return {
    mode: type === 'plant' ? 'sum' : 'single',
    ids: power.length ? power.map(channelId) : [''],
    invert: power[0]?.factor === -1,
    soc,
  };
}

export function mappingFrom(type: ReportingType, draft: Draft): Mapping | null {
  const parsed = draft.ids.map(parseChannelId);
  let power: Term[];
  if (draft.mode === 'split') {
    if (type === 'plant' || parsed.length !== 2 || parsed.some((p) => p === null)) return null;
    const factors = SPLIT_FACTORS[type];
    power = parsed.map((p, i) => ({ ...p!, factor: factors[i]!, abs: true }));
  } else {
    const chosen = parsed.filter((p): p is { sourceId: string; key: string } => p !== null);
    if (chosen.length === 0 || (draft.mode === 'single' && chosen.length !== 1)) return null;
    power = chosen.map((p) => ({ ...p, factor: draft.invert ? -1 : 1 }));
  }
  const soc = type === 'battery' ? parseChannelId(draft.soc) : null;
  return soc ? { power, soc: [{ ...soc, factor: 1 }] } : { power };
}

export function invertMapping(mapping: Mapping): Mapping {
  return { ...mapping, power: mapping.power.map((t) => ({ ...t, factor: t.factor === 1 ? -1 : 1 })) };
}

export function findChannel(sources: SourceView[], ref: { sourceId: string; key: string }): { source: SourceView; channel: ChannelView } | null {
  const source = sources.find((s) => s.id === ref.sourceId);
  const channel = source?.channels.find((c) => c.key === ref.key);
  return source && channel ? { source, channel } : null;
}
