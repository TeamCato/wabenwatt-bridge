import { QueryClient, useQuery } from '@tanstack/react-query';
import type {
  BuildPreview, CandidateView, DriverView, LogEntryView, Mapping, PairingView, StatusView, TestChannel, WhoAmI,
} from '../../../src/shared.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const json = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
  if (!response.ok) {
    if (response.status === 401 && path !== '/api/session') window.dispatchEvent(new Event('wbb:unauthorized'));
    throw new ApiError(response.status, json?.error?.code ?? 'unknown', json?.error?.message ?? `HTTP ${response.status}`);
  }
  return json as T;
}

export const api = {
  meta: () => request<{ version: string; passwordSet: boolean; authenticated: boolean; language: 'de' | 'en' }>('GET', '/api/meta'),
  setPassword: (password: string, language: 'de' | 'en') => request('POST', '/api/setup/password', { password, language }),
  login: (password: string) => request('POST', '/api/session', { password }),
  logout: () => request('DELETE', '/api/session'),
  status: () => request<StatusView>('GET', '/api/status'),
  drivers: () => request<DriverView[]>('GET', '/api/drivers'),
  discover: () => request<CandidateView[]>('GET', '/api/discover'),
  testSource: (driver: string, config: Record<string, unknown>) =>
    request<{ ok: true; channels: TestChannel[]; raw: unknown } | { ok: false; message: string }>('POST', '/api/sources/test', { driver, config }),
  addSource: (driver: string, name: string, config: Record<string, unknown>) => request<{ id: string }>('POST', '/api/sources', { driver, name, config }),
  updateSource: (id: string, input: { name?: string; enabled?: boolean; config?: Record<string, unknown> }) => request('PUT', `/api/sources/${id}`, input),
  removeSource: (id: string) => request('DELETE', `/api/sources/${id}`),
  sourceRaw: (id: string) => request<{ raw: unknown }>('GET', `/api/sources/${id}/raw`),
  addDevice: (token: string) => request<{ id: string; info: WhoAmI }>('POST', '/api/devices', { token }),
  replaceToken: (id: string, token: string) => request('PUT', `/api/devices/${id}/token`, { token }),
  refreshDevice: (id: string) => request('POST', `/api/devices/${id}/refresh`),
  setMapping: (id: string, mapping: Mapping | null) => request('PUT', `/api/devices/${id}/mapping`, { mapping }),
  preview: (id: string, mapping: Mapping) => request<BuildPreview>('POST', `/api/devices/${id}/preview`, { mapping }),
  suggest: (id: string) => request<{ mapping: Mapping | null }>('GET', `/api/devices/${id}/suggest`),
  setDeviceEnabled: (id: string, enabled: boolean) => request('PUT', `/api/devices/${id}/enabled`, { enabled }),
  removeDevice: (id: string) => request('DELETE', `/api/devices/${id}`),
  settings: (input: { language?: 'de' | 'en'; reportIntervalSeconds?: number; updateCheck?: boolean; setupCompleted?: boolean }) => request('PUT', '/api/settings', input),
  changePassword: (current: string, next: string) => request('POST', '/api/settings/password', { current, next }),
  retryClient: () => request('POST', '/api/client-unsupported/retry'),
  log: () => request<LogEntryView[]>('GET', '/api/log'),
  startPairing: () => request<PairingView>('POST', '/api/link/pairing'),
  cancelPairing: () => request('DELETE', '/api/link/pairing'),
  syncLink: () => request('POST', '/api/link/sync'),
  unlink: () => request('DELETE', '/api/link'),
};

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: true } } });

export function useStatus() {
  return useQuery({ queryKey: ['status'], queryFn: api.status, refetchInterval: 3000 });
}

export function useDrivers() {
  return useQuery({ queryKey: ['drivers'], queryFn: api.drivers, staleTime: Infinity });
}

export function refreshStatus(): Promise<void> {
  return queryClient.invalidateQueries({ queryKey: ['status'] });
}
