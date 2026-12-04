import { z } from 'zod';
import { getJson, joinUrl, normalizeBaseUrl } from './http.ts';
import { getPath, toNumber } from './jsonpath.ts';
import { browse } from './mdns.ts';
import type { ChannelReading, SourceCandidate, SourceDriver } from './types.ts';
import type { ChannelHint, LocalizedText } from '../shared.ts';

const configSchema = z.object({
  host: z.string().min(1),
  // Gen1 only; Gen2+ always uses "admin".
  username: z.string().optional(),
  password: z.string().optional(),
});
type ShellyConfig = z.infer<typeof configSchema>;

type Reading = Omit<ChannelReading, 'measuredAt' | 'unit'>;

// A plug or relay usually sits between a balcony inverter and the socket,
// a 3EM/Pro EM at the grid connection. Both are only suggestions: the user
// confirms the role in the mapping.
const PLUG_HINT: ChannelHint = { role: 'pv' };
const GRID_HINT: ChannelHint = { role: 'grid_power', sign: 'import_positive' };

const label = (de: string, en: string, id: string, name: unknown): LocalizedText => {
  const suffix = typeof name === 'string' && name !== '' ? ` (${name})` : ` ${Number(id) + 1}`;
  return { de: de + suffix, en: en + suffix };
};

/**
 * Gen2+ RPC Shelly.GetStatus: one object per component, keyed "switch:0",
 * "pm1:0", "em:0", "em1:0". Names come from Shelly.GetConfig when known.
 */
export function shellyGen2Channels(status: unknown, names: Record<string, unknown>, now: Date): ChannelReading[] {
  const readings: Reading[] = [];
  for (const [key, component] of Object.entries((status ?? {}) as Record<string, unknown>)) {
    const [kind, id = '0'] = key.split(':');
    const name = names[key];
    if (kind === 'switch' || kind === 'pm1') {
      readings.push({ key: `${key}.apower`, label: label('Ausgang', 'Output', id, name), value: toNumber(getPath(component, 'apower')), hint: PLUG_HINT });
    } else if (kind === 'em') {
      readings.push({ key: `${key}.total_act_power`, label: label('Zähler gesamt', 'Meter total', id, name), value: toNumber(getPath(component, 'total_act_power')), hint: GRID_HINT });
      for (const phase of ['a', 'b', 'c']) {
        readings.push({ key: `${key}.${phase}_act_power`, label: { de: `Phase ${phase.toUpperCase()}`, en: `Phase ${phase.toUpperCase()}` }, value: toNumber(getPath(component, `${phase}_act_power`)) });
      }
    } else if (kind === 'em1') {
      readings.push({ key: `${key}.act_power`, label: label('Messkanal', 'Meter channel', id, name), value: toNumber(getPath(component, 'act_power')), hint: GRID_HINT });
    }
  }
  return complete(readings, now);
}

/** Gen1 GET /status: plugs and relays in meters[], EM and 3EM in emeters[]. */
export function shellyGen1Channels(status: unknown, now: Date): ChannelReading[] {
  const readings: Reading[] = [];
  const meters = getPath(status, 'meters');
  if (Array.isArray(meters)) {
    meters.forEach((m, i) => readings.push({ key: `meters.${i}.power`, label: label('Ausgang', 'Output', String(i), null), value: toNumber(getPath(m, 'power')), hint: PLUG_HINT }));
  }
  const emeters = getPath(status, 'emeters');
  if (Array.isArray(emeters)) {
    const total = toNumber(getPath(status, 'total_power'));
    if (total !== null) readings.push({ key: 'total_power', label: { de: 'Zähler gesamt', en: 'Meter total' }, value: total, hint: GRID_HINT });
    emeters.forEach((m, i) =>
      readings.push({ key: `emeters.${i}.power`, label: label('Messkanal', 'Meter channel', String(i), null), value: toNumber(getPath(m, 'power')), hint: total === null ? GRID_HINT : undefined }),
    );
  }
  return complete(readings, now);
}

function complete(readings: Reading[], now: Date): ChannelReading[] {
  return readings.filter((r) => r.value !== null).map((r) => ({ ...r, unit: 'W', measuredAt: now }));
}

async function discover(timeoutMs: number): Promise<SourceCandidate[]> {
  const services = await browse(['_shelly._tcp.local', '_http._tcp.local'], timeoutMs);
  // Gen2+ announce the id ("shellyplus1pm-…") and, once named in the app, the
  // name as well; Gen1 only announce the id, under _http with txt "id".
  const byAddress = new Map<string, { id?: string; name?: string; model?: string }>();
  for (const s of services) {
    const isShelly = s.type === '_shelly._tcp.local' || /^shelly/i.test(s.txt['id'] ?? s.instance) || s.txt['gen'] !== undefined;
    if (!isShelly) continue;
    const entry = byAddress.get(s.address) ?? {};
    if (/^shelly/i.test(s.instance)) entry.id = s.instance;
    else entry.name = s.instance;
    entry.model ??= s.txt['app'];
    byAddress.set(s.address, entry);
  }
  // The Gen1 Shelly 1 reports a meter that always reads 0 W.
  const NO_METERING = new Set(['switch1']);
  const candidates: SourceCandidate[] = [...byAddress.entries()].filter(([, e]) => !NO_METERING.has(e.model ?? '')).map(([address, e]) => ({
    driver: 'shelly',
    name: e.name ?? `Shelly ${e.model ?? e.id ?? address}`,
    address: `${address} · ${e.model ?? e.id ?? 'Shelly'}`,
    config: { host: address },
  }));
  // Many Shellies only switch lights. Keep those that report power, and those
  // we cannot ask (password set), so the list only offers useful sources.
  const probed = await Promise.all(
    candidates.map(async (c) => {
      const session = shellyDriver.open(c.config as ShellyConfig, { publish() {}, log() {} });
      try {
        const { readings } = await session.read!();
        return readings.length > 0 ? c : null;
      } catch (error) {
        return error instanceof Error && /HTTP 401/.test(error.message) ? c : null;
      }
    }),
  );
  // Likely solar sources (by the name given in the Shelly app) and energy
  // meters (by model) first; lights and other loads after them.
  const SOLAR = /pv|solar|inverter|wechselrichter|balkon|bkw|ez1|hoymiles|deye/i;
  const METER = /em3|3em|pro.?em|em1|emg3/i;
  const solarFirst = (c: SourceCandidate) => (SOLAR.test(c.name) || METER.test(c.address) ? 0 : 1);
  return probed.filter((c): c is SourceCandidate => c !== null).sort((a, b) => solarFirst(a) - solarFirst(b));
}

export const shellyDriver: SourceDriver<ShellyConfig> = {
  id: 'shelly',
  label: { de: 'Shelly', en: 'Shelly' },
  how: { de: 'Plug, PM, EM, 3EM · lokale HTTP-API', en: 'Plug, PM, EM, 3EM · local HTTP API' },
  fields: [
    { name: 'host', label: { de: 'IP-Adresse des Shelly', en: 'Shelly IP address' }, type: 'text', required: true, placeholder: '192.168.1.70' },
    {
      name: 'password',
      label: { de: 'Passwort (nur wenn der Shelly geschützt ist)', en: 'Password (only if the Shelly is protected)' },
      type: 'password',
    },
    {
      name: 'username',
      label: { de: 'Benutzer (nur ältere Shelly der 1. Generation)', en: 'User (older first-generation Shelly only)' },
      type: 'text',
      placeholder: 'admin',
      help: { de: 'Neuere Shelly nutzen immer „admin“.', en: 'Newer Shelly devices always use "admin".' },
    },
  ],
  configSchema,
  staleAfterMs: 300_000,
  discover: (ctx) => discover(ctx.timeoutMs),
  describe: (c) => normalizeBaseUrl(c.host, 80),
  open(config) {
    const base = normalizeBaseUrl(config.host, 80);
    const auth = { username: 'admin', password: config.password };
    // Detected on the first read: Gen2+ answers /rpc, Gen1 only /status.
    let generation: 1 | 2 | null = null;
    let names: Record<string, unknown> = {};
    return {
      pollIntervalMs: 30_000,
      async read() {
        if (generation !== 1) {
          try {
            const status = await getJson(joinUrl(base, '/rpc/Shelly.GetStatus'), { ...auth, auth: 'digest' });
            if (generation === null) {
              generation = 2;
              names = await componentNames(base, auth.password);
            }
            return { readings: shellyGen2Channels(status, names, new Date()), raw: status };
          } catch (error) {
            if (generation === 2 || !(error instanceof Error) || !/HTTP 404/.test(error.message)) throw error;
            generation = 1;
          }
        }
        const gen1User = auth.password ? config.username || 'admin' : undefined;
        const status = await getJson(joinUrl(base, '/status'), { username: gen1User, password: auth.password });
        return { readings: shellyGen1Channels(status, new Date()), raw: status };
      },
      async close() {},
    };
  },
};

async function componentNames(base: string, password: string | undefined): Promise<Record<string, unknown>> {
  try {
    const config = (await getJson(joinUrl(base, '/rpc/Shelly.GetConfig'), { username: 'admin', password, auth: 'digest' })) as Record<string, unknown>;
    const names: Record<string, unknown> = Object.fromEntries(Object.entries(config ?? {}).map(([key, value]) => [key, getPath(value, 'name')]));
    // An unnamed single output takes the device name, e.g. "pv_inverter_ez1_1".
    const outputs = Object.keys(names).filter((k) => /^(switch|pm1|em|em1):/.test(k));
    const device = getPath(config, 'sys.device.name');
    if (outputs.length === 1 && !names[outputs[0]!] && typeof device === 'string') names[outputs[0]!] = device;
    return names;
  } catch {
    return {};
  }
}
