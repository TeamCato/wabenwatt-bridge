import { z } from 'zod';
import type { ChannelReading } from './types.ts';
import { toNumber } from './jsonpath.ts';

// A channel the user defines for the generic drivers.
export const userChannelSchema = z.object({
  key: z.string().min(1).max(64),
  label: z.string().min(1).max(80),
  unit: z.enum(['W', 'kW', '%']),
  role: z.enum(['pv', 'ac_output', 'battery_power', 'soc', 'grid_power']).optional(),
  // JSONPath into the HTTP body or the MQTT payload; empty = the payload itself.
  path: z.string().max(200).optional(),
  topic: z.string().max(200).optional(),
});
export type UserChannel = z.infer<typeof userChannelSchema>;

export function userReading(channel: UserChannel, raw: unknown, now: Date): ChannelReading {
  return {
    key: channel.key,
    label: { de: channel.label, en: channel.label },
    unit: channel.unit,
    value: toNumber(raw),
    measuredAt: now,
    hint: channel.role ? { role: channel.role } : undefined,
  };
}
