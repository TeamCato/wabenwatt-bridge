import { z } from 'zod';
import { getJson, joinUrl, normalizeBaseUrl, redactUrl } from './http.ts';
import { getPath, toNumber } from './jsonpath.ts';
import type { ChannelReading, SourceDriver } from './types.ts';
import type { Unit } from '../shared.ts';

const configSchema = z.object({
  url: z.string().min(1),
  username: z.string().optional(),
  password: z.string().optional(),
});
type OpenDtuConfig = z.infer<typeof configSchema>;

// GET /api/livedata/status → { total: { Power: { v, u, d } }, inverters: [...] }.
export function openDtuChannels(body: unknown, now: Date): ChannelReading[] {
  const value = toNumber(getPath(body, 'total.Power.v'));
  if (value === null) return [];
  const unitText = getPath(body, 'total.Power.u');
  const unit: Unit = unitText === 'kW' ? 'kW' : 'W';
  return [{ key: 'total.Power', label: { de: 'AC-Leistung gesamt', en: 'Total AC power' }, unit, value, measuredAt: now, hint: { role: 'pv', total: true } }];
}

export const openDtuDriver: SourceDriver<OpenDtuConfig> = {
  id: 'opendtu',
  label: { de: 'OpenDTU', en: 'OpenDTU' },
  how: { de: 'Hoymiles über OpenDTU, REST', en: 'Hoymiles via OpenDTU, REST' },
  fields: [
    { name: 'url', label: { de: 'Adresse der OpenDTU', en: 'OpenDTU address' }, type: 'url', required: true, placeholder: 'http://192.168.1.50' },
    { name: 'username', label: { de: 'Benutzer (nur wenn die API geschützt ist)', en: 'User (only if the API is protected)' }, type: 'text' },
    { name: 'password', label: { de: 'Passwort', en: 'Password' }, type: 'password' },
  ],
  configSchema,
  staleAfterMs: 300_000,
  describe: (c) => redactUrl(normalizeBaseUrl(c.url, 80)),
  open(config) {
    const url = joinUrl(normalizeBaseUrl(config.url, 80), '/api/livedata/status');
    return {
      pollIntervalMs: 30_000,
      async read() {
        const body = await getJson(url, { username: config.username, password: config.password });
        return { readings: openDtuChannels(body, new Date()), raw: body };
      },
      async close() {},
    };
  },
};
