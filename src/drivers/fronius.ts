import { z } from 'zod';
import { getJson, joinUrl, normalizeBaseUrl } from './http.ts';
import { getPath, toNumber } from './jsonpath.ts';
import type { ChannelReading, SourceDriver } from './types.ts';

const configSchema = z.object({ host: z.string().min(1) });
type FroniusConfig = z.infer<typeof configSchema>;

/**
 * Solar API v1 GetPowerFlowRealtimeData: Body.Data.Site holds P_PV, P_Grid
 * (positive = import), P_Akku (positive = discharge) and P_Load; the
 * battery charge sits per inverter in Body.Data.Inverters.<id>.SOC.
 * A sleeping inverter answers P_PV = null, which is 0 W, not "no value".
 */
export function froniusChannels(body: unknown, now: Date): ChannelReading[] {
  const code = toNumber(getPath(body, 'Head.Status.Code'));
  if (code !== null && code !== 0) throw new Error(`Fronius answered status ${code}: ${String(getPath(body, 'Head.Status.Reason') ?? '')}`);
  const site = getPath(body, 'Body.Data.Site');
  if (site === undefined || site === null) throw new Error('Fronius answer has no Body.Data.Site');

  const readings: ChannelReading[] = [];
  const w = (reading: Omit<ChannelReading, 'measuredAt' | 'unit'>) => {
    if (reading.value !== null) readings.push({ ...reading, unit: 'W', measuredAt: now });
  };
  w({ key: 'Site.P_PV', label: { de: 'PV gesamt', en: 'PV total' }, value: toNumber(getPath(site, 'P_PV')) ?? 0, hint: { role: 'pv', total: true } });
  w({ key: 'Site.P_Grid', label: { de: 'Netz', en: 'Grid' }, value: toNumber(getPath(site, 'P_Grid')), hint: { role: 'grid_power', sign: 'import_positive' } });
  w({ key: 'Site.P_Akku', label: { de: 'Akku Leistung', en: 'Battery power' }, value: toNumber(getPath(site, 'P_Akku')), hint: { role: 'battery_power', sign: 'discharge_positive' } });
  // Negative in Fronius' convention; shown so nobody looks for it, not reported.
  const load = toNumber(getPath(site, 'P_Load'));
  w({ key: 'Site.P_Load', label: { de: 'Hausverbrauch', en: 'Home consumption' }, value: load === null ? null : Math.abs(load) });

  const inverters = getPath(body, 'Body.Data.Inverters');
  if (inverters && typeof inverters === 'object') {
    for (const [id, inverter] of Object.entries(inverters as Record<string, unknown>)) {
      const soc = toNumber(getPath(inverter, 'SOC'));
      if (soc !== null) readings.push({ key: `Inverters.${id}.SOC`, label: { de: 'Akku Ladestand', en: 'Battery charge' }, unit: '%', value: soc, measuredAt: now, hint: { role: 'soc' } });
    }
  }
  return readings;
}

export const froniusDriver: SourceDriver<FroniusConfig> = {
  id: 'fronius',
  label: { de: 'Fronius', en: 'Fronius' },
  how: { de: 'Solar API v1, HTTP', en: 'Solar API v1, HTTP' },
  fields: [{ name: 'host', label: { de: 'IP-Adresse des Wechselrichters', en: 'Inverter IP address' }, type: 'text', required: true, placeholder: '192.168.1.80' }],
  configSchema,
  staleAfterMs: 300_000,
  notice: {
    de: 'Bei Fronius GEN24 ist die Solar API ab Werk aus. Einschalten in der Weboberfläche des Wechselrichters unter Kommunikation › Solar API (Anmeldung als „Kunde“).',
    en: 'On Fronius GEN24 the Solar API is off by default. Turn it on in the inverter web interface under Communication › Solar API (log in as "Customer").',
  },
  describe: (c) => normalizeBaseUrl(c.host, 80),
  open(config) {
    const url = joinUrl(normalizeBaseUrl(config.host, 80), '/solar_api/v1/GetPowerFlowRealtimeData.fcgi');
    return {
      pollIntervalMs: 30_000,
      async read() {
        const body = await getJson(url);
        return { readings: froniusChannels(body, new Date()), raw: body };
      },
      async close() {},
    };
  },
};
