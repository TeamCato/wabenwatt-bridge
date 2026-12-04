import { createHash, randomBytes } from 'node:crypto';

const DEFAULT_TIMEOUT_MS = 8_000;

export interface GetOptions {
  username?: string;
  password?: string;
  // basic: send credentials up front. digest: answer a 401 challenge (Shelly Gen2+).
  auth?: 'basic' | 'digest';
  timeoutMs?: number;
  fetch?: typeof fetch;
}

export async function getJson(url: string, options: GetOptions = {}): Promise<unknown> {
  const response = await get(url, 'application/json', options);
  return response.json();
}

export async function getText(url: string, options: GetOptions = {}): Promise<string> {
  const response = await get(url, 'text/html, text/plain, */*', options);
  return response.text();
}

async function get(url: string, accept: string, options: GetOptions): Promise<Response> {
  const doFetch = options.fetch ?? fetch;
  const send = (authorization?: string) =>
    doFetch(url, {
      headers: authorization ? { accept, authorization } : { accept },
      signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });
  const mode = options.auth ?? 'basic';
  let response = await send(options.username && mode === 'basic' ? basicHeader(options.username, options.password ?? '') : undefined);
  if (response.status === 401 && mode === 'digest' && options.password) {
    const challenge = response.headers.get('www-authenticate');
    if (challenge && /^digest /i.test(challenge)) {
      await response.body?.cancel();
      response = await send(digestHeader(challenge, 'GET', new URL(url), options.username ?? 'admin', options.password));
    }
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`HTTP ${response.status} from ${redactUrl(url)}`);
  }
  return response;
}

function basicHeader(username: string, password: string): string {
  return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
}

export function parseChallenge(header: string): Record<string, string> {
  const params: Record<string, string> = {};
  for (const match of header.replace(/^digest\s+/i, '').matchAll(/(\w+)=(?:"([^"]*)"|([^,\s]*))/g)) {
    params[match[1]!.toLowerCase()] = match[2] ?? match[3] ?? '';
  }
  return params;
}

// RFC 7616 with qop=auth; Shelly Gen2+ uses SHA-256, older devices MD5.
export function digestHeader(challenge: string, method: string, url: URL, username: string, password: string, cnonce = randomBytes(8).toString('hex')): string {
  const c = parseChallenge(challenge);
  const algorithm = (c['algorithm'] ?? 'MD5').toUpperCase();
  const hashName = algorithm.startsWith('SHA-256') ? 'sha256' : 'md5';
  const h = (s: string) => createHash(hashName).update(s).digest('hex');
  const realm = c['realm'] ?? '';
  const nonce = c['nonce'] ?? '';
  const uri = url.pathname + url.search;
  const nc = '00000001';
  const ha1 = h(`${username}:${realm}:${password}`);
  const ha2 = h(`${method}:${uri}`);
  const qop = c['qop']?.split(',').map((q) => q.trim()).includes('auth') ? 'auth' : undefined;
  const response = qop ? h(`${ha1}:${nonce}:${nc}:${cnonce}:${qop}:${ha2}`) : h(`${ha1}:${nonce}:${ha2}`);
  const parts = [`username="${username}"`, `realm="${realm}"`, `nonce="${nonce}"`, `uri="${uri}"`, `algorithm=${algorithm}`, `response="${response}"`];
  if (qop) parts.push(`qop=${qop}`, `nc=${nc}`, `cnonce="${cnonce}"`);
  if (c['opaque']) parts.push(`opaque="${c['opaque']}"`);
  return `Digest ${parts.join(', ')}`;
}

export function redactUrl(url: string): string {
  return url.replace(/\/\/[^@/]*@/, '//***@').replace(/([?&]password=)[^&]*/i, '$1***');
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
