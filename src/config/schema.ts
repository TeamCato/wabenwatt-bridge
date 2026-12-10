import { z } from 'zod';
import { REPORT_INTERVAL } from '../shared.ts';

export const CONFIG_SCHEMA_VERSION = 1;

const termSchema = z.object({
  sourceId: z.string().min(1),
  key: z.string().min(1),
  factor: z.union([z.literal(1), z.literal(-1)]),
  abs: z.boolean().optional(),
});

export const mappingSchema = z.object({
  power: z.array(termSchema).min(1),
  soc: z.array(termSchema).max(1).optional(),
});

const whoAmISchema = z.object({
  deviceType: z.enum(['plant', 'battery', 'meter', 'site']),
  name: z.string(),
  siteId: z.string().nullish(),
  siteName: z.string().nullish(),
  systemClass: z.enum(['plugin', 'installed']).nullish(),
  hasBattery: z.boolean().nullish(),
  zeroExport: z.boolean().nullish(),
});

export const deviceSchema = z.object({
  id: z.string(),
  token: z.string(),
  info: whoAmISchema,
  mapping: mappingSchema.nullable(),
  enabled: z.boolean(),
  // The device's id on Wabenwatt, known once it came through a pairing (docs/70).
  wabenwattId: z.string().nullish(),
  // Set when a persistent pairing brought the device in on its own; cleared
  // with the first mapping, so the UI can say "new, not mapped yet".
  adoptedAt: z.number().nullish(),
});

// The pairing with Wabenwatt (docs/70). `key` is the bridge key of a persistent
// pairing, null for a one-time pairing. It is a secret like the tokens.
export const linkSchema = z.object({
  siteId: z.string(),
  siteName: z.string(),
  key: z.string().nullable(),
  autoAdopt: z.boolean(),
  pairedAt: z.number(),
  lastSyncAt: z.number().nullable(),
  revokedAt: z.number().nullable(),
  // Where the pairing was confirmed, for the link to its management page.
  webOrigin: z.string().nullish(),
});

export const sourceSchema = z.object({
  id: z.string(),
  driver: z.string(),
  name: z.string(),
  enabled: z.boolean(),
  config: z.record(z.string(), z.unknown()),
});

export const configSchema = z.object({
  schemaVersion: z.literal(CONFIG_SCHEMA_VERSION),
  passwordHash: z.string().nullable(),
  language: z.enum(['de', 'en']),
  reportIntervalSeconds: z.number().int().min(REPORT_INTERVAL.min).max(REPORT_INTERVAL.max),
  updateCheck: z.boolean(),
  setupCompleted: z.boolean(),
  wabenwatt: z.object({
    reportUrl: z.url(),
    apiUrl: z.url(),
  }),
  sources: z.array(sourceSchema),
  devices: z.array(deviceSchema),
  // Optional with a default: older files without it load unchanged.
  link: linkSchema.nullable().default(null),
});

export type Config = z.infer<typeof configSchema>;
export type SourceConfig = z.infer<typeof sourceSchema>;
export type DeviceConfig = z.infer<typeof deviceSchema>;
export type LinkConfig = z.infer<typeof linkSchema>;

export function defaultConfig(env: NodeJS.ProcessEnv = process.env): Config {
  return {
    schemaVersion: CONFIG_SCHEMA_VERSION,
    passwordHash: null,
    language: 'de',
    reportIntervalSeconds: REPORT_INTERVAL.default,
    updateCheck: true,
    setupCompleted: false,
    wabenwatt: {
      // Overridable for development against a local Wabenwatt API.
      reportUrl: env['WABENWATT_REPORT_URL'] ?? 'https://reports.wabenwatt.de/v1',
      apiUrl: env['WABENWATT_API_URL'] ?? 'https://api.wabenwatt.de',
    },
    sources: [],
    devices: [],
    link: null,
  };
}
