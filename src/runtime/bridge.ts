import { randomUUID } from 'node:crypto';
import { runChecks, type SentSample } from '../checks/checks.ts';
import type { Config, DeviceConfig, SourceConfig } from '../config/schema.ts';
import type { ConfigStore } from '../config/store.ts';
import { DRIVERS, getDriver } from '../drivers/registry.ts';
import type { Log } from '../log/ring.ts';
import { buildPayload, type BuildResult, type Lookup } from '../mapping/build.ts';
import { suggestMapping } from '../mapping/suggest.ts';
import type { CheckResult, DeviceStatus, DeviceView, Mapping, ReportRecord, SourceView, Term, WhoAmI } from '../shared.ts';
import type { ReportResult, WabenwattApi } from '../wabenwatt/client.ts';
import { ChannelCache } from './cache.ts';
import { SourceManager } from './sources.ts';

const HISTORY_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const CHECKING_PHASE_MS = 30 * 60 * 1000;

interface DeviceRuntime {
  lastBuild: BuildResult | null;
  lastReport: ReportRecord | null;
  recent: ReportRecord[];
  stopped: 'token_invalid' | null;
  history: SentSample[];
  firstReportAt: number | null;
  outcomes: { at: number; kind: ReportResult['kind'] }[];
}

/**
 * Holds the configuration and everything running from it: source sessions,
 * the channel cache and one report timer per Wabenwatt device.
 */
export class Bridge {
  readonly cache = new ChannelCache();
  readonly sources: SourceManager;
  private config!: Config;
  private readonly store: ConfigStore;
  private readonly api: (config: Config) => WabenwattApi;
  private readonly log: Log;
  private readonly runtime = new Map<string, DeviceRuntime>();
  private readonly timers = new Map<string, { timer: NodeJS.Timeout; nextAt: number }>();
  private clientUnsupported = false;
  private tokenInvalidListener: ((deviceId: string) => void) | null = null;

  constructor(store: ConfigStore, api: (config: Config) => WabenwattApi, log: Log) {
    this.store = store;
    this.api = api;
    this.log = log;
    this.sources = new SourceManager(this.cache, log);
  }

  async start(): Promise<void> {
    this.config = await this.store.load();
    await this.sources.sync(this.config.sources);
    this.reschedule();
  }

  async stop(): Promise<void> {
    for (const { timer } of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    await this.sources.stopAll();
  }

  get current(): Config {
    return this.config;
  }

  /** Called when Wabenwatt answers a report with 401, so a pairing can fetch the new token. */
  onTokenInvalid(listener: ((deviceId: string) => void) | null): void {
    this.tokenInvalidListener = listener;
  }

  get isClientUnsupported(): boolean {
    return this.clientUnsupported;
  }

  async update(change: (config: Config) => Config): Promise<Config> {
    const next = change(structuredClone(this.config));
    await this.store.save(next);
    this.config = next;
    return next;
  }

  // ---- sources ------------------------------------------------------------

  async addSource(input: { driver: string; name: string; config: Record<string, unknown> }): Promise<SourceConfig> {
    const driver = getDriver(input.driver);
    if (!driver) throw new UserError('unknown_driver');
    const parsed = driver.configSchema.safeParse(input.config);
    if (!parsed.success) throw new UserError('invalid_config');
    const source: SourceConfig = { id: randomUUID(), driver: input.driver, name: input.name, enabled: true, config: parsed.data as Record<string, unknown> };
    await this.update((c) => ({ ...c, sources: [...c.sources, source] }));
    await this.sources.restart(source);
    this.log({ level: 'info', event: 'source_added', sourceId: source.id, details: { driver: source.driver } });
    return source;
  }

  async updateSource(id: string, input: { name?: string; enabled?: boolean; config?: Record<string, unknown> }): Promise<SourceConfig> {
    const existing = this.config.sources.find((s) => s.id === id);
    if (!existing) throw new UserError('not_found');
    const driver = getDriver(existing.driver);
    let config = existing.config;
    if (input.config) {
      const merged = Object.fromEntries(
        Object.entries(input.config).map(([k, v]) => [k, v === MASK ? existing.config[k] : v]),
      );
      const parsed = driver?.configSchema.safeParse(merged);
      if (!parsed?.success) throw new UserError('invalid_config');
      config = parsed.data as Record<string, unknown>;
    }
    const next: SourceConfig = { ...existing, name: input.name ?? existing.name, enabled: input.enabled ?? existing.enabled, config };
    await this.update((c) => ({ ...c, sources: c.sources.map((s) => (s.id === id ? next : s)) }));
    await this.sources.restart(next);
    return next;
  }

  async removeSource(id: string): Promise<void> {
    if (this.config.devices.some((d) => d.mapping && termsOf(d.mapping).some((t) => t.sourceId === id))) throw new UserError('source_in_use');
    await this.update((c) => ({ ...c, sources: c.sources.filter((s) => s.id !== id) }));
    await this.sources.sync(this.config.sources);
  }

  // ---- devices ------------------------------------------------------------

  async addDevice(token: string): Promise<DeviceConfig> {
    const trimmed = token.trim();
    if (this.config.devices.some((d) => d.token === trimmed)) throw new UserError('token_known');
    const info = await this.whoami(trimmed);
    if (info.deviceType === 'site') throw new UserError('site_token');
    this.assertSameSite(info.siteId);
    const device: DeviceConfig = { id: randomUUID(), token: trimmed, info, mapping: null, enabled: true };
    await this.update((c) => ({ ...c, devices: [...c.devices, device] }));
    this.log({ level: 'info', event: 'device_added', deviceId: device.id, details: { type: info.deviceType, name: info.name } });
    return device;
  }

  /**
   * A device handed over by a pairing (docs/70): matched by its Wabenwatt id,
   * else by its token; a known device gets the new token, an unknown one is
   * added unmapped. `adopted` marks devices a persistent pairing brought in on
   * its own, shown as "new" until they are mapped.
   */
  async upsertLinkedDevice(wabenwattId: string, token: string, adopted: boolean): Promise<DeviceConfig> {
    const info = await this.whoami(token);
    if (info.deviceType === 'site') throw new UserError('site_token');
    const existing = this.config.devices.find((d) => d.wabenwattId === wabenwattId || d.token === token);
    if (existing) {
      const next: DeviceConfig = { ...existing, token, info, wabenwattId };
      await this.update((c) => ({ ...c, devices: c.devices.map((d) => (d.id === existing.id ? next : d)) }));
      if (existing.token !== token) {
        this.resetRuntime(existing.id);
        this.reschedule();
        this.log({ level: 'info', event: 'token_updated', deviceId: existing.id, details: { name: info.name } });
      }
      return next;
    }
    this.assertSameSite(info.siteId);
    const device: DeviceConfig = {
      id: randomUUID(),
      token,
      info,
      mapping: null,
      enabled: true,
      wabenwattId,
      adoptedAt: adopted ? Date.now() : null,
    };
    await this.update((c) => ({ ...c, devices: [...c.devices, device] }));
    this.log({ level: 'info', event: 'device_added', deviceId: device.id, details: { type: info.deviceType, name: info.name, paired: true } });
    return device;
  }

  /** One bridge serves one site (docs/68): devices and the pairing must agree. */
  assertSameSite(siteId: string | null | undefined, options: { ignoreLink?: boolean } = {}): void {
    if (!siteId) return;
    const sites = new Set(this.config.devices.map((d) => d.info.siteId).filter(Boolean));
    if (!options.ignoreLink && this.config.link && !this.config.link.revokedAt) sites.add(this.config.link.siteId);
    if (sites.size > 0 && !sites.has(siteId)) throw new UserError('other_site');
  }

  async replaceToken(id: string, token: string): Promise<void> {
    const device = this.device(id);
    const info = await this.whoami(token.trim());
    if (info.deviceType !== device.info.deviceType) throw new UserError('token_type_changed');
    await this.update((c) => ({ ...c, devices: c.devices.map((d) => (d.id === id ? { ...d, token: token.trim(), info } : d)) }));
    this.resetRuntime(id);
    this.reschedule();
  }

  async refreshInfo(id: string): Promise<void> {
    const device = this.device(id);
    const info = await this.whoami(device.token);
    await this.update((c) => ({ ...c, devices: c.devices.map((d) => (d.id === id ? { ...d, info } : d)) }));
  }

  async setMapping(id: string, mapping: Mapping | null): Promise<void> {
    this.device(id);
    if (mapping) this.validateMapping(mapping);
    await this.update((c) => ({ ...c, devices: c.devices.map((d) => (d.id === id ? { ...d, mapping, adoptedAt: mapping ? null : d.adoptedAt } : d)) }));
    this.resetRuntime(id);
    this.log({ level: 'info', event: 'mapping_changed', deviceId: id });
    this.reschedule();
  }

  async setDeviceEnabled(id: string, enabled: boolean): Promise<void> {
    this.device(id);
    await this.update((c) => ({ ...c, devices: c.devices.map((d) => (d.id === id ? { ...d, enabled } : d)) }));
    this.reschedule();
  }

  async removeDevice(id: string): Promise<void> {
    await this.update((c) => ({ ...c, devices: c.devices.filter((d) => d.id !== id) }));
    this.runtime.delete(id);
    this.reschedule();
  }

  suggest(id: string): Mapping | null {
    const device = this.device(id);
    const used = new Set(
      this.config.devices.filter((d) => d.id !== id && d.mapping).flatMap((d) => termsOf(d.mapping!).map((t) => `${t.sourceId}/${t.key}`)),
    );
    return suggestMapping(device.info, this.cache.all(), used);
  }

  preview(id: string, mapping: Mapping): BuildResult {
    const device = this.device(id);
    this.validateMapping(mapping);
    return buildPayload(device.info.deviceType, mapping, this.lookup, Date.now());
  }

  async settingsChanged(): Promise<void> {
    this.reschedule();
  }

  async clearClientUnsupported(): Promise<void> {
    this.clientUnsupported = false;
    this.reschedule();
  }

  // ---- views --------------------------------------------------------------

  sourceViews(): SourceView[] {
    const usedBy = new Map<string, string[]>();
    for (const d of this.config.devices) {
      if (!d.mapping) continue;
      for (const t of termsOf(d.mapping)) {
        const k = `${t.sourceId}/${t.key}`;
        usedBy.set(k, [...(usedBy.get(k) ?? []), d.info.name]);
      }
    }
    return this.config.sources.map((s) => {
      const rt = this.sources.runtime(s.id);
      const driver = getDriver(s.driver);
      return {
        id: s.id,
        driver: s.driver,
        name: s.name,
        enabled: s.enabled,
        address: driver ? driver.describe(s.config) : s.driver,
        config: maskSecrets(s.config),
        lastSuccessAt: rt.lastSuccessAt,
        lastError: rt.lastError,
        staleAfterMs: driver?.staleAfterMs ?? 300_000,
        channels: this.cache.forSource(s.id).map((c) => ({
          sourceId: c.sourceId,
          key: c.key,
          label: c.label,
          unit: c.unit,
          value: c.value,
          measuredAt: c.measuredAt,
          hint: c.hint,
          usedBy: usedBy.get(`${c.sourceId}/${c.key}`) ?? [],
        })),
      };
    });
  }

  sourceRaw(id: string): unknown {
    if (!this.config.sources.some((s) => s.id === id)) throw new UserError('not_found');
    return this.sources.runtime(id).raw;
  }

  deviceViews(now = Date.now()): DeviceView[] {
    return this.config.devices.map((d) => this.deviceView(d, now));
  }

  private deviceView(d: DeviceConfig, now: number): DeviceView {
    const rt = this.rt(d.id);
    const checks = d.mapping
      ? runChecks({
          info: d.info,
          mapping: d.mapping,
          powerRoles: d.mapping.power.map((t) => this.cache.get(t.sourceId, t.key)?.hint?.role),
          lastBuild: rt.lastBuild,
          history: rt.history,
          now,
        })
      : [];
    const build = rt.lastBuild;
    // Show what would be sent now, so a fresh device does not sit at "–"
    // until its first staggered tick.
    const live = d.mapping ? buildPayload(d.info.deviceType, d.mapping, this.lookup, now) : null;
    const shown = live?.kind === 'ok' ? live : build;
    const timer = this.timers.get(d.id);
    const day = rt.outcomes.filter((o) => o.at > now - DAY_MS);
    return {
      id: d.id,
      info: d.info,
      enabled: d.enabled,
      tokenHint: d.token.slice(-4),
      mapping: d.mapping,
      status: this.status(d, rt, checks, now),
      power: shown?.kind === 'ok' ? shown.power : null,
      soc: shown?.kind === 'ok' ? shown.soc : null,
      skipReason: build?.kind === 'skip' ? build.reason : null,
      lastReport: rt.lastReport,
      recent: rt.recent,
      checks,
      sparkline: rt.history.map((s) => s.power),
      counts24h: {
        ok: day.filter((o) => o.kind === 'ok').length,
        rejected: day.filter((o) => o.kind === 'rejected').length,
        failed: day.filter((o) => o.kind === 'failed').length,
      },
      nextReportInMs: timer ? Math.max(0, timer.nextAt - now) : null,
      paired: Boolean(d.wabenwattId),
      isNew: Boolean(d.adoptedAt) && !d.mapping,
    };
  }

  private status(d: DeviceConfig, rt: DeviceRuntime, checks: CheckResult[], now: number): DeviceStatus {
    if (!d.enabled) return 'paused';
    if (!d.mapping) return 'unmapped';
    if (rt.stopped || this.clientUnsupported) return 'stopped';
    if (rt.lastBuild?.kind === 'skip') return 'waiting';
    if (rt.lastReport?.kind === 'rejected') return 'rejected';
    if (checks.some((c) => c.state === 'warn')) return 'warning';
    const young = rt.firstReportAt === null || now - rt.firstReportAt < CHECKING_PHASE_MS;
    if (young && checks.some((c) => c.state === 'observing')) return 'checking';
    if (!rt.lastReport) return 'checking';
    return 'reporting';
  }

  // ---- sending ------------------------------------------------------------

  private reschedule(): void {
    for (const { timer } of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    const intervalMs = this.config.reportIntervalSeconds * 1000;
    const active = this.config.devices.filter((d) => d.enabled && d.mapping);
    active.forEach((d, i) => {
      // Stagger devices so they do not hit Wabenwatt in the same second.
      const first = 5_000 + Math.round((intervalMs / Math.max(1, active.length)) * i);
      this.schedule(d.id, first, intervalMs);
    });
  }

  private schedule(id: string, delayMs: number, intervalMs: number): void {
    const timer = setTimeout(async () => {
      await this.tick(id).catch((error) => this.log({ level: 'error', event: 'tick_failed', deviceId: id, details: { message: String(error) } }));
      if (this.timers.get(id)?.timer === timer) this.schedule(id, intervalMs, intervalMs);
    }, delayMs);
    this.timers.set(id, { timer, nextAt: Date.now() + delayMs });
  }

  async tick(id: string): Promise<void> {
    const device = this.config.devices.find((d) => d.id === id);
    if (!device || !device.enabled || !device.mapping) return;
    const rt = this.rt(id);
    if (rt.stopped || this.clientUnsupported) return;
    const now = Date.now();
    const build = buildPayload(device.info.deviceType, device.mapping, this.lookup, now);
    const previous = rt.lastBuild;
    rt.lastBuild = build;
    if (build.kind === 'skip') {
      if (previous?.kind !== 'skip' || previous.reason !== build.reason) {
        this.log({ level: 'warn', event: 'report_skipped', deviceId: id, details: { reason: build.reason, channel: build.term.key } });
      }
      return;
    }
    rt.history.push({ at: now, power: build.power, soc: build.soc });
    rt.history = rt.history.filter((s) => s.at > now - HISTORY_MS);
    const driver = this.driverOf(device.mapping);
    const result = await this.api(this.config).report(device.token, build.body, driver);
    this.record(device, rt, result, build.body);
  }

  private record(device: DeviceConfig, rt: DeviceRuntime, result: ReportResult, body: Record<string, number | null>): void {
    const at = Date.now();
    const record: ReportRecord = {
      at,
      kind: result.kind,
      status: result.kind === 'failed' ? null : result.status,
      code: result.kind === 'rejected' ? result.code : null,
      message: result.kind === 'ok' ? null : result.message,
      body,
    };
    rt.lastReport = record;
    rt.recent = [record, ...rt.recent].slice(0, 10);
    rt.outcomes = [...rt.outcomes.filter((o) => o.at > at - DAY_MS), { at, kind: result.kind }];
    if (result.kind === 'ok') {
      rt.firstReportAt ??= at;
      return;
    }
    if (result.kind === 'rejected' && result.status === 401) {
      rt.stopped = 'token_invalid';
      this.log({ level: 'error', event: 'token_invalid', deviceId: device.id });
      this.tokenInvalidListener?.(device.id);
      return;
    }
    if (result.kind === 'rejected' && result.status === 426) {
      this.clientUnsupported = true;
      this.log({ level: 'error', event: 'client_unsupported', details: { message: result.message } });
      return;
    }
    // Rate limit and server errors are only counted (docs/68, Sender).
    const level = result.kind === 'rejected' && result.status < 500 && result.status !== 429 ? 'warn' : 'info';
    this.log({ level, event: result.kind === 'rejected' ? 'report_rejected' : 'report_failed', deviceId: device.id, details: { status: record.status, code: record.code, message: record.message, sent: body } });
  }

  private readonly lookup: Lookup = (term: Term) => {
    const c = this.cache.get(term.sourceId, term.key);
    if (!c) return undefined;
    const source = this.config.sources.find((s) => s.id === term.sourceId);
    const staleAfterMs = (source && getDriver(source.driver)?.staleAfterMs) ?? 300_000;
    return { value: c.value, unit: c.unit, measuredAt: c.measuredAt, staleAfterMs };
  };

  private driverOf(mapping: Mapping): string | null {
    const ids = new Set(termsOf(mapping).map((t) => this.config.sources.find((s) => s.id === t.sourceId)?.driver).filter(Boolean));
    return ids.size > 0 ? [...ids].join('+') : null;
  }

  private validateMapping(mapping: Mapping): void {
    for (const t of termsOf(mapping)) {
      if (!this.config.sources.some((s) => s.id === t.sourceId)) throw new UserError('unknown_source');
    }
  }

  private async whoami(token: string): Promise<WhoAmI> {
    const result = await this.api(this.config).whoami(token);
    if (result.kind === 'invalid_token') throw new UserError('token_invalid');
    if (result.kind === 'failed') throw new UserError('wabenwatt_unreachable', result.message);
    return result.info;
  }

  private device(id: string): DeviceConfig {
    const d = this.config.devices.find((x) => x.id === id);
    if (!d) throw new UserError('not_found');
    return d;
  }

  private rt(id: string): DeviceRuntime {
    let rt = this.runtime.get(id);
    if (!rt) {
      rt = { lastBuild: null, lastReport: null, recent: [], stopped: null, history: [], firstReportAt: null, outcomes: [] };
      this.runtime.set(id, rt);
    }
    return rt;
  }

  private resetRuntime(id: string): void {
    this.runtime.delete(id);
  }
}

export class UserError extends Error {
  readonly code: string;
  constructor(code: string, message?: string) {
    super(message ?? code);
    this.code = code;
  }
}

export function termsOf(mapping: Mapping): Term[] {
  return [...mapping.power, ...(mapping.soc ?? [])];
}

const SECRET_FIELD = /pass|token|secret/i;
const MASK = '********';

function maskSecrets(config: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(config).map(([k, v]) => [k, SECRET_FIELD.test(k) && v ? MASK : v]));
}

export const DRIVER_LIST = Object.values(DRIVERS);
