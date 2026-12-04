import { z } from 'zod';
import { getJson, joinUrl, normalizeBaseUrl } from './http.ts';
import { getPath, toNumber } from './jsonpath.ts';
import type { ChannelReading, SourceDriver } from './types.ts';

const configSchema = z.object({ host: z.string().min(1) });
type Ez1Config = z.infer<typeof configSchema>;

// GET /getOutputData → { data: { p1, e1, te1, p2, e2, te2 }, message: "SUCCESS" }.
export function ez1Channels(body: unknown, now: Date): ChannelReading[] {
  if (getPath(body, 'message') !== 'SUCCESS') throw new Error(`EZ1 answered ${JSON.stringify(getPath(body, 'message'))}`);
  const p1 = toNumber(getPath(body, 'data.p1'));
  const p2 = toNumber(getPath(body, 'data.p2'));
  const total = p1 === null && p2 === null ? null : (p1 ?? 0) + (p2 ?? 0);
  const readings: ChannelReading[] = [];
  if (total !== null) readings.push({ key: 'total', label: { de: 'Leistung gesamt (p1 + p2)', en: 'Total power (p1 + p2)' }, unit: 'W', value: total, measuredAt: now, hint: { role: 'pv', total: true } });
  if (p1 !== null) readings.push({ key: 'p1', label: { de: 'Eingang 1', en: 'Input 1' }, unit: 'W', value: p1, measuredAt: now, hint: { role: 'pv' } });
  if (p2 !== null) readings.push({ key: 'p2', label: { de: 'Eingang 2', en: 'Input 2' }, unit: 'W', value: p2, measuredAt: now, hint: { role: 'pv' } });
  return readings;
}

export const ez1Driver: SourceDriver<Ez1Config> = {
  id: 'apsystems-ez1',
  label: { de: 'APsystems EZ1', en: 'APsystems EZ1' },
  how: { de: 'Lokale API, HTTP :8050', en: 'Local API, HTTP :8050' },
  fields: [{ name: 'host', label: { de: 'IP-Adresse des EZ1', en: 'EZ1 IP address' }, type: 'text', required: true, placeholder: '192.168.1.60' }],
  configSchema,
  staleAfterMs: 300_000,
  notice: {
    de: 'Der lokale Modus des EZ1 schaltet die Meldung an die APsystems-Cloud ab. Die App zeigt dann keine Werte mehr. Freigeschaltet wird er per Bluetooth in der AP-EasyPower-App.',
    en: 'Local mode on the EZ1 stops reporting to the APsystems cloud, so the app shows no values any more. Turn it on over Bluetooth in the AP EasyPower app.',
  },
  describe: (c) => normalizeBaseUrl(c.host, 8050),
  open(config) {
    const url = joinUrl(normalizeBaseUrl(config.host, 8050), '/getOutputData');
    return {
      pollIntervalMs: 30_000,
      async read() {
        const body = await getJson(url);
        return { readings: ez1Channels(body, new Date()), raw: body };
      },
      async close() {},
    };
  },
};
