import { z } from 'zod';
import { getText, joinUrl, normalizeBaseUrl } from './http.ts';
import type { ChannelReading, SourceDriver } from './types.ts';

const configSchema = z.object({
  host: z.string().min(1),
  username: z.string().optional(),
  password: z.string().optional(),
});
type DeyeConfig = z.infer<typeof configSchema>;

/** Reads `var webdata_x = "value";` assignments from the logger's status page. */
export function parseWebdata(html: string): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const match of html.matchAll(/var\s+(webdata_\w+)\s*=\s*"([^"]*)"/g)) vars[match[1]!] = match[2]!.trim();
  return vars;
}

/**
 * Solarman logger in Deye micro inverters (SUN600/800/M80 and rebrands):
 * GET /status.html with Basic auth. webdata_now_p is the AC power in W.
 * An empty value means the inverter sleeps (night), which is 0 W.
 */
export function deyeChannels(html: string, now: Date): ChannelReading[] {
  const vars = parseWebdata(html);
  if (!('webdata_now_p' in vars)) throw new Error('No webdata_now_p on status.html: logger firmware not supported');
  const power = vars['webdata_now_p'] === '' ? 0 : Number(vars['webdata_now_p']);
  if (!Number.isFinite(power)) throw new Error(`webdata_now_p is not a number: ${vars['webdata_now_p']}`);
  return [{ key: 'now_p', label: { de: 'Leistung', en: 'Power' }, unit: 'W', value: power, measuredAt: now, hint: { role: 'pv', total: true } }];
}

export const deyeDriver: SourceDriver<DeyeConfig> = {
  id: 'deye',
  label: { de: 'Deye / Solarman', en: 'Deye / Solarman' },
  how: { de: 'Mikro-Wechselrichter, Logger-Webseite', en: 'Micro inverter, logger web page' },
  fields: [
    { name: 'host', label: { de: 'IP-Adresse des Wechselrichters', en: 'Inverter IP address' }, type: 'text', required: true, placeholder: '192.168.1.91' },
    { name: 'username', label: { de: 'Benutzer', en: 'User' }, type: 'text', placeholder: 'admin' },
    { name: 'password', label: { de: 'Passwort', en: 'Password' }, type: 'password', help: { de: 'Ab Werk admin / admin.', en: 'Factory default admin / admin.' } },
  ],
  configSchema,
  staleAfterMs: 300_000,
  notice: {
    de: 'Liest die Statusseite des eingebauten Solarman-Loggers. Nicht jede Logger-Firmware hat sie; der Test vor dem Speichern zeigt, ob es klappt.',
    en: 'Reads the status page of the built-in Solarman logger. Not every logger firmware has it; the test before saving shows whether it works.',
  },
  describe: (c) => normalizeBaseUrl(c.host, 80),
  open(config) {
    const url = joinUrl(normalizeBaseUrl(config.host, 80), '/status.html');
    return {
      // The logger is slow and drops connections when asked too often.
      pollIntervalMs: 60_000,
      async read() {
        const html = await getText(url, { username: config.username || 'admin', password: config.password ?? 'admin', timeoutMs: 15_000 });
        return { readings: deyeChannels(html, new Date()), raw: parseWebdata(html) };
      },
      async close() {},
    };
  },
};
