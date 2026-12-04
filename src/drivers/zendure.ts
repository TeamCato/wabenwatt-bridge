import { z } from 'zod';
import { getJson, joinUrl, normalizeBaseUrl } from './http.ts';
import { getPath, toNumber } from './jsonpath.ts';
import { browse } from './mdns.ts';
import type { ChannelReading, SourceCandidate, SourceDriver } from './types.ts';

const configSchema = z.object({ host: z.string().min(1) });
type ZendureConfig = z.infer<typeof configSchema>;

/**
 * zenSDK GET /properties/report (docs/en_properties.md). All powers are
 * non-negative: packInputPower = battery discharging, outputPackPower =
 * battery charging, so the battery power is their difference.
 */
export function zendureChannels(body: unknown, now: Date): ChannelReading[] {
  const props = (getPath(body, 'properties') ?? body) as Record<string, unknown>;
  const readings: ChannelReading[] = [];
  const w = (reading: Omit<ChannelReading, 'measuredAt' | 'unit'>) => {
    if (reading.value !== null) readings.push({ ...reading, unit: 'W', measuredAt: now });
  };
  w({ key: 'solarInputPower', label: { de: 'PV gesamt', en: 'PV total' }, value: toNumber(props['solarInputPower']), hint: { role: 'pv', total: true } });
  for (let n = 1; n <= 6; n++) {
    w({ key: `solarPower${n}`, label: { de: `PV-Eingang ${n}`, en: `PV input ${n}` }, value: toNumber(props[`solarPower${n}`]), hint: { role: 'pv' } });
  }
  const discharge = toNumber(props['packInputPower']);
  const charge = toNumber(props['outputPackPower']);
  w({
    key: 'batteryPower',
    label: { de: 'Akku Leistung (Entladen − Laden)', en: 'Battery power (discharge − charge)' },
    value: discharge === null && charge === null ? null : (discharge ?? 0) - (charge ?? 0),
    hint: { role: 'battery_power', sign: 'discharge_positive' },
  });
  w({ key: 'outputHomePower', label: { de: 'Ausgang ins Haus', en: 'Output to home' }, value: toNumber(props['outputHomePower']), hint: { role: 'ac_output' } });
  w({ key: 'gridInputPower', label: { de: 'Laden aus dem Netz', en: 'Charging from grid' }, value: toNumber(props['gridInputPower']) });
  const soc = toNumber(props['electricLevel']);
  if (soc !== null) readings.push({ key: 'electricLevel', label: { de: 'Akku Ladestand', en: 'Battery charge' }, unit: '%', value: soc, measuredAt: now, hint: { role: 'soc' } });
  return readings;
}

async function discover(timeoutMs: number): Promise<SourceCandidate[]> {
  const services = await browse(['_zendure._tcp.local'], timeoutMs);
  return services.map((s) => ({
    driver: 'zendure',
    // Instance name is "Zendure-<Model>-<MAC>".
    name: s.instance.replace(/-[0-9A-Z]{8,}$/i, '').replace(/-/g, ' '),
    address: `${s.address} · ${s.instance}`,
    config: { host: s.port === 80 ? s.address : `${s.address}:${s.port}` },
  }));
}

export const zendureDriver: SourceDriver<ZendureConfig> = {
  id: 'zendure',
  label: { de: 'Zendure SolarFlow', en: 'Zendure SolarFlow' },
  how: { de: 'Lokale API (zenSDK), HTTP', en: 'Local API (zenSDK), HTTP' },
  fields: [{ name: 'host', label: { de: 'IP-Adresse des SolarFlow', en: 'SolarFlow IP address' }, type: 'text', required: true, placeholder: '192.168.1.95' }],
  configSchema,
  staleAfterMs: 300_000,
  notice: {
    de: 'Je nach Firmware ist die lokale API erst aktiv, wenn in der Zendure-App „HEMS“ hinzugefügt und wieder verlassen wurde.',
    en: 'Depending on the firmware, the local API only works after adding "HEMS" in the Zendure app and leaving it again.',
  },
  discover: (ctx) => discover(ctx.timeoutMs),
  describe: (c) => normalizeBaseUrl(c.host, 80),
  open(config) {
    const url = joinUrl(normalizeBaseUrl(config.host, 80), '/properties/report');
    return {
      pollIntervalMs: 30_000,
      async read() {
        // The Wi-Fi module answers slowly at times; community reports advise generous timeouts.
        const body = await getJson(url, { timeoutMs: 10_000 });
        return { readings: zendureChannels(body, new Date()), raw: body };
      },
      async close() {},
    };
  },
};
