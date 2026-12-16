import type { ChannelView, DeviceView, SourceView } from '../shared.ts';
import { powerRoles } from './suggest.ts';

// The "add a device" assistant (web/src/pages/AddDevicePage.tsx): which
// device still needs it, and what each source can offer that device. Kept
// here, free of UI, so the rules are tested like the rest of the mapping.

export const ADD_STEPS = ['device', 'source', 'mapping', 'test'] as const;
export type AddStep = (typeof ADD_STEPS)[number];

const POWER_UNITS = ['W', 'kW'];

/** Devices known here that report nothing yet: no mapping saved. */
export function pendingDevices(devices: DeviceView[]): DeviceView[] {
  return devices.filter((d) => d.mapping === null && d.info.deviceType !== 'site');
}

export interface SourceFit {
  source: SourceView;
  /** Values a driver marked as this device's power, in the order the suggestion prefers. */
  matching: ChannelView[];
}

/** Every source with what it offers this device; sources that fit come first. */
export function sourceFits(device: DeviceView, sources: SourceView[]): SourceFit[] {
  const roles = powerRoles(device.info);
  const rank = (c: ChannelView) => roles.indexOf(c.hint!.role);
  return sources
    .map((source) => ({
      source,
      matching: source.channels
        .filter((c) => c.hint !== undefined && roles.includes(c.hint.role))
        .sort((a, b) => rank(a) - rank(b) || Number(b.hint?.total ?? false) - Number(a.hint?.total ?? false)),
    }))
    .sort((a, b) => Number(b.matching.length > 0) - Number(a.matching.length > 0));
}

/**
 * The source step is done once some source delivers a power value. Any power
 * value counts, not only a marked one: generic sources (HTTP, MQTT) carry no
 * hint and are mapped by hand.
 */
export function hasPowerValue(sources: SourceView[]): boolean {
  return sources.some((s) => s.enabled && s.channels.some((c) => POWER_UNITS.includes(c.unit) && c.value !== null));
}

/** Where the assistant picks a device up again. */
export function resumeStep(device: DeviceView, sources: SourceView[]): Exclude<AddStep, 'device'> {
  if (device.mapping !== null) return 'test';
  return sourceFits(device, sources).some((f) => f.matching.some((c) => c.value !== null)) ? 'mapping' : 'source';
}
