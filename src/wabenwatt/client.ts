import { z } from 'zod';
import type { WhoAmI } from '../shared.ts';
import { VERSION } from '../version.ts';

const REQUEST_TIMEOUT_MS = 10_000;

const whoAmIResponse = z.object({
  deviceType: z.enum(['plant', 'battery', 'meter', 'site']),
  name: z.string(),
  siteId: z.string().nullish(),
  siteName: z.string().nullish(),
  systemClass: z.enum(['plugin', 'installed']).nullish(),
  hasBattery: z.boolean().nullish(),
  zeroExport: z.boolean().nullish(),
});

export type ReportBody = Record<string, number | null>;

export type ReportResult =
  | { kind: 'ok'; status: number }
  | { kind: 'rejected'; status: number; code: string | null; message: string | null }
  | { kind: 'failed'; message: string };

export type WhoAmIResult =
  | { kind: 'ok'; info: WhoAmI }
  | { kind: 'invalid_token' }
  | { kind: 'failed'; message: string };

export interface WabenwattApi {
  whoami(token: string): Promise<WhoAmIResult>;
  report(token: string, body: ReportBody, driver: string | null): Promise<ReportResult>;
}

export type LinkedDeviceType = 'plant' | 'battery' | 'meter';

export type StartPairingResult =
  | { kind: 'ok'; deviceCode: string; userCode: string; verifyUrl: string; verifyUrlComplete: string; expiresIn: number; interval: number }
  | { kind: 'rejected'; status: number; code: string | null; message: string | null }
  | { kind: 'failed'; message: string };

export type PollPairingResult =
  | { kind: 'pending' }
  | { kind: 'slow_down' }
  | { kind: 'gone' }
  | {
      kind: 'approved';
      site: { id: string; name: string };
      devices: { id: string; deviceType: LinkedDeviceType; name: string; token: string }[];
      bridgeKey: string | null;
    }
  | { kind: 'failed'; message: string };

export type LinkedDevicesResult =
  | { kind: 'ok'; site: { id: string; name: string }; autoAdopt: boolean; devices: { id: string; deviceType: LinkedDeviceType; name: string; tokenHint: string | null }[] }
  | { kind: 'revoked' }
  | { kind: 'failed'; message: string };

export type LinkedTokenResult =
  | { kind: 'ok'; token: string }
  | { kind: 'revoked' }
  | { kind: 'not_found' }
  | { kind: 'hidden' }
  | { kind: 'failed'; message: string };

/** Pairing with Wabenwatt and the bridge key of a persistent pairing (docs/70). */
export interface WabenwattLinkApi {
  startPairing(): Promise<StartPairingResult>;
  pollPairing(deviceCode: string): Promise<PollPairingResult>;
  linkedDevices(key: string): Promise<LinkedDevicesResult>;
  linkedToken(key: string, deviceId: string): Promise<LinkedTokenResult>;
}

const deviceTypeSchema = z.enum(['plant', 'battery', 'meter']);
const startResponse = z.object({
  deviceCode: z.string(),
  userCode: z.string(),
  verifyUrl: z.string(),
  verifyUrlComplete: z.string(),
  expiresIn: z.number(),
  interval: z.number(),
});
const approvedResponse = z.object({
  site: z.object({ id: z.string(), name: z.string() }),
  devices: z.array(z.object({ id: z.string(), deviceType: deviceTypeSchema, name: z.string(), token: z.string() })),
  bridgeKey: z.string().nullable(),
});
const linkedDevicesResponse = z.object({
  site: z.object({ id: z.string(), name: z.string() }),
  autoAdopt: z.boolean(),
  devices: z.array(z.object({ id: z.string(), deviceType: deviceTypeSchema, name: z.string(), tokenHint: z.string().nullable() })),
});

export interface WabenwattClientOptions {
  reportUrl: string;
  apiUrl: string;
  fetch?: typeof fetch;
}

/**
 * The two Wabenwatt calls the bridge makes. Every request carries the
 * X-Wabenwatt-Client marker (docs/43, docs/63); the User-Agent also names
 * the driver, so the admin sees which source a report came from.
 */
export class WabenwattClient implements WabenwattApi, WabenwattLinkApi {
  private readonly options: WabenwattClientOptions;
  private readonly fetchImpl: typeof fetch;

  constructor(options: WabenwattClientOptions) {
    this.options = options;
    this.fetchImpl = options.fetch ?? fetch;
  }

  async whoami(token: string): Promise<WhoAmIResult> {
    let response: Response;
    try {
      response = await this.fetchImpl(new URL('/api/v1/report/whoami', this.options.apiUrl), {
        headers: this.headers(token, null),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      return { kind: 'failed', message: errorMessage(error) };
    }
    if (response.status === 401) return { kind: 'invalid_token' };
    if (!response.ok) return { kind: 'failed', message: `HTTP ${response.status}` };
    const parsed = whoAmIResponse.safeParse(await response.json().catch(() => null));
    if (!parsed.success) return { kind: 'failed', message: 'unexpected whoami response' };
    return { kind: 'ok', info: parsed.data };
  }

  async report(token: string, body: ReportBody, driver: string | null): Promise<ReportResult> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.options.reportUrl, {
        method: 'POST',
        headers: { ...this.headers(token, driver), 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      return { kind: 'failed', message: errorMessage(error) };
    }
    if (response.ok) return { kind: 'ok', status: response.status };
    const text = await response.text().catch(() => '');
    const { code, message } = parseError(text);
    return { kind: 'rejected', status: response.status, code, message };
  }

  async startPairing(): Promise<StartPairingResult> {
    const response = await this.call('/api/v1/bridge/pairings', { method: 'POST', body: { clientVersion: VERSION } });
    if ('failed' in response) return { kind: 'failed', message: response.failed };
    if (response.status !== 201) {
      const { code, message } = parseError(await response.text().catch(() => ''));
      return { kind: 'rejected', status: response.status, code, message };
    }
    const parsed = startResponse.safeParse(await response.json().catch(() => null));
    return parsed.success ? { kind: 'ok', ...parsed.data } : { kind: 'failed', message: 'unexpected pairing response' };
  }

  async pollPairing(deviceCode: string): Promise<PollPairingResult> {
    const response = await this.call('/api/v1/bridge/pairings/poll', { method: 'POST', body: { deviceCode } });
    if ('failed' in response) return { kind: 'failed', message: response.failed };
    if (response.status === 202) return { kind: 'pending' };
    if (response.status === 429) return { kind: 'slow_down' };
    if (response.status === 410) return { kind: 'gone' };
    if (!response.ok) return { kind: 'failed', message: `HTTP ${response.status}` };
    const parsed = approvedResponse.safeParse(await response.json().catch(() => null));
    return parsed.success ? { kind: 'approved', ...parsed.data } : { kind: 'failed', message: 'unexpected pairing response' };
  }

  async linkedDevices(key: string): Promise<LinkedDevicesResult> {
    const response = await this.call('/api/v1/bridge/devices', { key });
    if ('failed' in response) return { kind: 'failed', message: response.failed };
    if (response.status === 401) return { kind: 'revoked' };
    if (!response.ok) return { kind: 'failed', message: `HTTP ${response.status}` };
    const parsed = linkedDevicesResponse.safeParse(await response.json().catch(() => null));
    return parsed.success ? { kind: 'ok', ...parsed.data } : { kind: 'failed', message: 'unexpected device list' };
  }

  async linkedToken(key: string, deviceId: string): Promise<LinkedTokenResult> {
    const response = await this.call(`/api/v1/bridge/devices/${encodeURIComponent(deviceId)}/token`, { method: 'POST', key });
    if ('failed' in response) return { kind: 'failed', message: response.failed };
    if (response.status === 401) return { kind: 'revoked' };
    if (response.status === 404) return { kind: 'not_found' };
    if (response.status === 409) return { kind: 'hidden' };
    if (!response.ok) return { kind: 'failed', message: `HTTP ${response.status}` };
    const parsed = z.object({ token: z.string() }).safeParse(await response.json().catch(() => null));
    return parsed.success ? { kind: 'ok', token: parsed.data.token } : { kind: 'failed', message: 'unexpected token response' };
  }

  private async call(
    path: string,
    options: { method?: 'GET' | 'POST'; body?: unknown; key?: string },
  ): Promise<Response | { failed: string }> {
    const headers: Record<string, string> = {
      'user-agent': `wabenwatt-bridge/${VERSION}`,
      'x-wabenwatt-client': `wabenwatt-bridge/${VERSION}`,
    };
    if (options.key) headers['authorization'] = `Bearer ${options.key}`;
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    try {
      return await this.fetchImpl(new URL(path, this.options.apiUrl), {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (error) {
      return { failed: errorMessage(error) };
    }
  }

  private headers(token: string, driver: string | null): Record<string, string> {
    return {
      authorization: `Bearer ${token}`,
      'user-agent': driver ? `wabenwatt-bridge/${VERSION} (${driver})` : `wabenwatt-bridge/${VERSION}`,
      'x-wabenwatt-client': `wabenwatt-bridge/${VERSION}`,
    };
  }
}

function parseError(text: string): { code: string | null; message: string | null } {
  try {
    const json = JSON.parse(text) as { error?: { code?: unknown; message?: unknown }; code?: unknown; message?: unknown };
    const source = json.error ?? json;
    return {
      code: typeof source.code === 'string' ? source.code : null,
      message: typeof source.message === 'string' ? source.message : null,
    };
  } catch {
    return { code: null, message: text.slice(0, 300) || null };
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
