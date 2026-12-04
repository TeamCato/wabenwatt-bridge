const DEFAULT_TIMEOUT_MS = 8_000;

export interface GetJsonOptions {
  username?: string;
  password?: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export async function getJson(url: string, options: GetJsonOptions = {}): Promise<unknown> {
  const headers: Record<string, string> = { accept: 'application/json' };
  if (options.username) {
    headers['authorization'] = `Basic ${Buffer.from(`${options.username}:${options.password ?? ''}`).toString('base64')}`;
  }
  const response = await (options.fetch ?? fetch)(url, {
    headers,
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${redactUrl(url)}`);
  return response.json();
}

export function redactUrl(url: string): string {
  return url.replace(/\/\/[^@/]*@/, '//***@');
}

export function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

// Accepts "192.168.1.10", "192.168.1.10:7070" or a full URL.
export function normalizeBaseUrl(input: string, defaultPort: number): string {
  const trimmed = input.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/+$/, '');
  return /:\d+$/.test(trimmed) ? `http://${trimmed}` : `http://${trimmed}:${defaultPort}`;
}
