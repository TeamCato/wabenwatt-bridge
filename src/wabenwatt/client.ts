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
export class WabenwattClient implements WabenwattApi {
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
