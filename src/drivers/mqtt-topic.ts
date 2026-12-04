import { z } from 'zod';
import { userChannelSchema, userReading } from './channel-spec.ts';
import { getPath } from './jsonpath.ts';
import { normalizeBrokerUrl, parsePayload, subscribe } from './mqtt.ts';
import { redactUrl } from './http.ts';
import type { SourceDriver } from './types.ts';

const configSchema = z.object({
  brokerUrl: z.string().min(1),
  username: z.string().optional(),
  password: z.string().optional(),
  channels: z.array(userChannelSchema.extend({ topic: z.string().min(1).max(200) })).min(1).max(20),
});
type MqttTopicConfig = z.infer<typeof configSchema>;

export const mqttTopicDriver: SourceDriver<MqttTopicConfig> = {
  id: 'mqtt-topic',
  label: { de: 'MQTT-Topic', en: 'MQTT topic' },
  how: { de: 'Broker + Topic (+ JSONPath)', en: 'Broker + topic (+ JSONPath)' },
  fields: [
    { name: 'brokerUrl', label: { de: 'Broker', en: 'Broker' }, type: 'text', required: true, placeholder: 'mqtt://192.168.1.5:1883' },
    { name: 'username', label: { de: 'Benutzer (optional)', en: 'User (optional)' }, type: 'text' },
    { name: 'password', label: { de: 'Passwort (optional)', en: 'Password (optional)' }, type: 'password' },
    {
      name: 'channels',
      label: { de: 'Werte', en: 'Values' },
      type: 'channels-mqtt',
      required: true,
      help: { de: 'Topic je Wert; JSONPath nur, wenn die Nachricht JSON ist', en: 'One topic per value; JSONPath only when the message is JSON' },
    },
  ],
  configSchema,
  staleAfterMs: 300_000,
  describe: (c) => redactUrl(normalizeBrokerUrl(c.brokerUrl)),
  open(config, ctx) {
    const latest = new Map<string, ReturnType<typeof userReading>>();
    const raw: Record<string, unknown> = {};
    const client = subscribe(
      config,
      [...new Set(config.channels.map((c) => c.topic))],
      (topic, text) => {
        const payload = parsePayload(text);
        raw[topic] = payload;
        const now = new Date();
        for (const channel of config.channels.filter((c) => c.topic === topic)) {
          latest.set(channel.key, userReading(channel, channel.path ? getPath(payload, channel.path) : payload, now));
        }
        ctx.publish([...latest.values()], raw);
      },
      ctx.log,
    );
    return { close: async () => void (await client.endAsync()) };
  },
};
