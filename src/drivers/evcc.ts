import { z } from 'zod';
import { getJson, joinUrl, normalizeBaseUrl, redactUrl } from './http.ts';
import { getPath, toNumber } from './jsonpath.ts';
import type { ChannelReading, SourceDriver } from './types.ts';

const configSchema = z.object({ url: z.string().min(1) });
type EvccConfig = z.infer<typeof configSchema>;

/**
 * Reads GET /api/state. The shape changed between evcc releases (docs/10,
 * 2026-08-14): newer ones list PV meters under `pv[]` and nest battery and
 * grid (`battery.power`, `grid.power`), older ones had top-level
 * `pvPower`/`batteryPower`/`gridPower`; some wrap everything in `result`.
 * Both forms are read.
 */
export function evccChannels(body: unknown, now: Date): ChannelReading[] {
  const state = (getPath(body, 'result') ?? body) as Record<string, unknown>;
  const readings: ChannelReading[] = [];
  const add = (reading: Omit<ChannelReading, 'measuredAt' | 'unit'>) => {
    if (reading.value !== null) readings.push({ ...reading, unit: 'W', measuredAt: now });
  };

  const pvList = Array.isArray(state['pv']) ? (state['pv'] as unknown[]) : [];
  const pvSum = pvList.length > 0 ? pvList.reduce<number>((sum, m) => sum + (toNumber(getPath(m, 'power')) ?? 0), 0) : null;
  add({
    key: 'site.pvPower',
    label: { de: 'PV gesamt', en: 'PV total' },
    value: toNumber(state['pvPower']) ?? pvSum,
    hint: { role: 'pv', total: true },
  });
  pvList.forEach((meter, i) => {
    const title = getPath(meter, 'title') ?? getPath(meter, 'name');
    const name = typeof title === 'string' && title !== '' ? title : `${i + 1}`;
    add({
      key: `pv.${i}.power`,
      label: { de: `PV › ${name}`, en: `PV › ${name}` },
      value: toNumber(getPath(meter, 'power')),
      hint: { role: 'pv' },
    });
  });

  // Positive = discharging (evcc docs), the same as Wabenwatt.
  add({
    key: 'battery.power',
    label: { de: 'Akku Leistung', en: 'Battery power' },
    value: toNumber(getPath(state, 'battery.power')) ?? toNumber(state['batteryPower']),
    hint: { role: 'battery_power', sign: 'discharge_positive' },
  });
  const soc = toNumber(getPath(state, 'battery.soc')) ?? toNumber(state['batterySoc']) ?? toNumber(state['batterySoC']);
  if (soc !== null) {
    readings.push({ key: 'battery.soc', label: { de: 'Akku Ladestand', en: 'Battery charge' }, unit: '%', value: soc, measuredAt: now, hint: { role: 'soc' } });
  }
  add({
    key: 'grid.power',
    label: { de: 'Netz', en: 'Grid' },
    value: toNumber(getPath(state, 'grid.power')) ?? toNumber(state['gridPower']),
    hint: { role: 'grid_power', sign: 'import_positive' },
  });
  // Shown so nobody searches for it, but Wabenwatt has no field for it.
  add({ key: 'site.homePower', label: { de: 'Hausverbrauch', en: 'Home consumption' }, value: toNumber(state['homePower']) });
  return readings;
}

export const evccDriver: SourceDriver<EvccConfig> = {
  id: 'evcc',
  label: { de: 'evcc', en: 'evcc' },
  how: { de: 'REST /api/state', en: 'REST /api/state' },
  fields: [
    {
      name: 'url',
      label: { de: 'Adresse von evcc', en: 'evcc address' },
      type: 'url',
      required: true,
      placeholder: 'http://192.168.1.10:7070',
    },
  ],
  configSchema,
  staleAfterMs: 300_000,
  describe: (c) => redactUrl(normalizeBaseUrl(c.url, 7070)),
  open(config) {
    const url = joinUrl(normalizeBaseUrl(config.url, 7070), '/api/state');
    return {
      pollIntervalMs: 30_000,
      async read() {
        const body = await getJson(url);
        return { readings: evccChannels(body, new Date()), raw: body };
      },
      async close() {},
    };
  },
};
