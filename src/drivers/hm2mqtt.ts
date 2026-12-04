import { z } from 'zod';
import { redactUrl } from './http.ts';
import { toNumber } from './jsonpath.ts';
import { normalizeBrokerUrl, parsePayload, subscribe } from './mqtt.ts';
import type { ChannelReading, SourceDriver } from './types.ts';
import type { ChannelHint, LocalizedText, Unit } from '../shared.ts';

const configSchema = z.object({
  brokerUrl: z.string().min(1),
  username: z.string().optional(),
  password: z.string().optional(),
  prefix: z.string().min(1).default('hm2mqtt'),
});
type Hm2mqttConfig = z.infer<typeof configSchema>;

interface KnownField {
  label: LocalizedText;
  unit: Unit;
  hint: ChannelHint;
}

// Field names of hm2mqtt's device data, signs verified on a Venus A and a
// CT002 on 2026-11-06 (marstek-bridge 0.9.0): batteryPower is negative while
// discharging, totalPower of a meter is positive on import.
const VENUS: Record<string, KnownField> = {
  totalPvPower: { label: { de: 'PV gesamt', en: 'PV total' }, unit: 'W', hint: { role: 'pv', total: true } },
  combinedPower: { label: { de: 'AC-Ausgang (PV + Akku)', en: 'AC output (PV + battery)' }, unit: 'W', hint: { role: 'ac_output' } },
  batteryPower: { label: { de: 'Akku Leistung', en: 'Battery power' }, unit: 'W', hint: { role: 'battery_power', sign: 'charge_positive' } },
  batterySoc: { label: { de: 'Akku Ladestand', en: 'Battery charge' }, unit: '%', hint: { role: 'soc' } },
};
const METER: Record<string, KnownField> = {
  totalPower: { label: { de: 'Netz (Zähler)', en: 'Grid (meter)' }, unit: 'W', hint: { role: 'grid_power', sign: 'import_positive' } },
};

function familyFields(type: string): Record<string, KnownField> {
  if (/^(HMG|VNS)/i.test(type)) return VENUS;
  if (/^(HME|TPM|SMR)/i.test(type)) return METER;
  return {};
}

export function hm2mqttChannels(type: string, mac: string, data: Record<string, unknown>, now: Date): ChannelReading[] {
  const known = familyFields(type);
  return Object.entries(known).flatMap(([field, spec]) => {
    const value = toNumber(data[field]);
    if (value === null) return [];
    return [{
      key: `${type}/${mac}.${field}`,
      label: { de: `${type} ${mac} · ${spec.label.de}`, en: `${type} ${mac} · ${spec.label.en}` },
      unit: spec.unit,
      value,
      measuredAt: now,
      hint: spec.hint,
    }];
  });
}

export const hm2mqttDriver: SourceDriver<Hm2mqttConfig> = {
  id: 'hm2mqtt',
  label: { de: 'Marstek über hm2mqtt', en: 'Marstek via hm2mqtt' },
  how: { de: 'MQTT, B2500, Jupiter, Venus', en: 'MQTT, B2500, Jupiter, Venus' },
  fields: [
    { name: 'brokerUrl', label: { de: 'Broker, an den hm2mqtt sendet', en: 'Broker hm2mqtt publishes to' }, type: 'text', required: true, placeholder: 'mqtt://192.168.1.5:1883' },
    { name: 'username', label: { de: 'Benutzer (optional)', en: 'User (optional)' }, type: 'text' },
    { name: 'password', label: { de: 'Passwort (optional)', en: 'Password (optional)' }, type: 'password' },
    { name: 'prefix', label: { de: 'Topic-Präfix', en: 'Topic prefix' }, type: 'text', default: 'hm2mqtt' },
  ],
  configSchema,
  staleAfterMs: 300_000,
  describe: (c) => `${redactUrl(normalizeBrokerUrl(c.brokerUrl))} · ${c.prefix}/…`,
  open(config, ctx) {
    const latest = new Map<string, ChannelReading[]>();
    const raw: Record<string, unknown> = {};
    const pattern = new RegExp(`^${config.prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/([^/]+)/device/([^/]+)/data$`);
    const client = subscribe(
      config,
      [`${config.prefix}/+/device/+/data`],
      (topic, text) => {
        const match = pattern.exec(topic);
        const payload = parsePayload(text);
        if (!match || payload === null || typeof payload !== 'object') return;
        const [, type = '', mac = ''] = match;
        raw[`${type}/${mac}`] = payload;
        latest.set(`${type}/${mac}`, hm2mqttChannels(type, mac, payload as Record<string, unknown>, new Date()));
        ctx.publish([...latest.values()].flat(), raw);
      },
      ctx.log,
    );
    return { close: async () => void (await client.endAsync()) };
  },
};
