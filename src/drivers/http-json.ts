import { z } from 'zod';
import { userChannelSchema, userReading } from './channel-spec.ts';
import { getJson, redactUrl } from './http.ts';
import { getPath } from './jsonpath.ts';
import type { SourceDriver } from './types.ts';

const configSchema = z.object({
  url: z.url(),
  intervalSeconds: z.coerce.number().int().min(10).max(300).default(30),
  username: z.string().optional(),
  password: z.string().optional(),
  channels: z.array(userChannelSchema).min(1).max(20),
});
type HttpJsonConfig = z.infer<typeof configSchema>;

export const httpJsonDriver: SourceDriver<HttpJsonConfig> = {
  id: 'http-json',
  label: { de: 'HTTP-JSON', en: 'HTTP JSON' },
  how: { de: 'Beliebige URL + JSONPath', en: 'Any URL + JSONPath' },
  fields: [
    { name: 'url', label: { de: 'URL', en: 'URL' }, type: 'url', required: true, placeholder: 'http://192.168.1.20/status' },
    { name: 'intervalSeconds', label: { de: 'Abfrage alle … Sekunden', en: 'Poll every … seconds' }, type: 'number', default: 30 },
    { name: 'username', label: { de: 'Benutzer (optional)', en: 'User (optional)' }, type: 'text' },
    { name: 'password', label: { de: 'Passwort (optional)', en: 'Password (optional)' }, type: 'password' },
    {
      name: 'channels',
      label: { de: 'Werte', en: 'Values' },
      type: 'channels-http',
      required: true,
      help: { de: 'JSONPath wie $.data.power oder ENERGY.Power', en: 'JSONPath such as $.data.power or ENERGY.Power' },
    },
  ],
  configSchema,
  staleAfterMs: 300_000,
  describe: (c) => redactUrl(c.url),
  open(config) {
    return {
      pollIntervalMs: config.intervalSeconds * 1000,
      async read() {
        const body = await getJson(config.url, { username: config.username, password: config.password });
        const now = new Date();
        return { readings: config.channels.map((ch) => userReading(ch, getPath(body, ch.path ?? ''), now)), raw: body };
      },
      async close() {},
    };
  },
};
