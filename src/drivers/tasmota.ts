import { z } from 'zod';
import { getJson, joinUrl, normalizeBaseUrl } from './http.ts';
import { getPath, toNumber } from './jsonpath.ts';
import type { ChannelReading, SourceDriver } from './types.ts';
import type { ChannelHint } from '../shared.ts';

const configSchema = z.object({
  host: z.string().min(1),
  username: z.string().optional(),
  password: z.string().optional(),
});
type TasmotaConfig = z.infer<typeof configSchema>;

// Active power only: ENERGY also has ApparentPower, ReactivePower and Factor.
const POWER_KEY = /power|watt|^p$|_p$/i;
const NOT_ACTIVE = /apparent|reactive|factor/i;

const PLUG_HINT: ChannelHint = { role: 'pv' };
// SML/IR heads read the utility meter: positive = import on almost all of them.
const METER_HINT: ChannelHint = { role: 'grid_power', sign: 'import_positive' };

/**
 * "Status 10" answers { StatusSNS: { Time, ENERGY: {...}, <sensor>: {...} } }.
 * Sensor names depend on the device (plug: ENERGY; SML reader: whatever the
 * meter script calls it), so every active-power leaf becomes a channel.
 */
export function tasmotaChannels(body: unknown, now: Date): ChannelReading[] {
  const sns = getPath(body, 'StatusSNS');
  if (!sns || typeof sns !== 'object') throw new Error('Tasmota answer has no StatusSNS');
  const readings: ChannelReading[] = [];
  for (const [sensor, values] of Object.entries(sns as Record<string, unknown>)) {
    if (!values || typeof values !== 'object' || Array.isArray(values)) continue;
    const hint = sensor === 'ENERGY' ? PLUG_HINT : METER_HINT;
    for (const [field, raw] of Object.entries(values as Record<string, unknown>)) {
      if (!POWER_KEY.test(field) || NOT_ACTIVE.test(field)) continue;
      const list = Array.isArray(raw) ? raw : [raw];
      list.forEach((item, i) => {
        const value = toNumber(item);
        if (value === null) return;
        const suffix = list.length > 1 ? ` ${i + 1}` : '';
        readings.push({
          key: list.length > 1 ? `${sensor}.${field}.${i}` : `${sensor}.${field}`,
          label: { de: `${sensor} › ${field}${suffix}`, en: `${sensor} › ${field}${suffix}` },
          unit: 'W',
          value,
          measuredAt: now,
          hint,
        });
      });
    }
  }
  return readings;
}

export function tasmotaUrl(config: TasmotaConfig): string {
  const params = new URLSearchParams();
  // Tasmota's web password goes in the query; there is no header auth.
  if (config.password) {
    params.set('user', config.username || 'admin');
    params.set('password', config.password);
  }
  params.set('cmnd', 'Status 10');
  return `${joinUrl(normalizeBaseUrl(config.host, 80), '/cm')}?${params.toString().replace(/\+/g, '%20')}`;
}

export const tasmotaDriver: SourceDriver<TasmotaConfig> = {
  id: 'tasmota',
  label: { de: 'Tasmota', en: 'Tasmota' },
  how: { de: 'Steckdose oder Lesekopf, HTTP', en: 'Plug or meter reading head, HTTP' },
  fields: [
    { name: 'host', label: { de: 'IP-Adresse des Tasmota-Geräts', en: 'Tasmota device IP address' }, type: 'text', required: true, placeholder: '192.168.1.90' },
    { name: 'password', label: { de: 'Web-Passwort (nur wenn gesetzt)', en: 'Web password (only if set)' }, type: 'password' },
    { name: 'username', label: { de: 'Benutzer', en: 'User' }, type: 'text', placeholder: 'admin' },
  ],
  configSchema,
  staleAfterMs: 300_000,
  describe: (c) => normalizeBaseUrl(c.host, 80),
  open(config) {
    const url = tasmotaUrl(config);
    return {
      pollIntervalMs: 30_000,
      async read() {
        const body = await getJson(url);
        return { readings: tasmotaChannels(body, new Date()), raw: body };
      },
      async close() {},
    };
  },
};
