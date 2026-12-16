import type { Config, DeviceConfig, LinkConfig } from '../config/schema.ts';
import type { Log } from '../log/ring.ts';
import type { LinkView, PairingView } from '../shared.ts';
import type { PollPairingResult, WabenwattLinkApi } from '../wabenwatt/client.ts';
import { UserError } from './bridge.ts';

export const SYNC_INTERVAL_MS = 10 * 60 * 1000;
const SLOW_DOWN_STEP_MS = 5_000;
const RETRY_AFTER_FAILURE_MS = 10_000;
const MIN_SYNC_GAP_MS = 60 * 1000;
// How long the result of a pairing stays on screen.
const RESULT_SHOWN_MS = 5 * 60 * 1000;

/** What the linker needs from the bridge: config access and device upserts. */
export interface LinkTarget {
  readonly current: Config;
  update(change: (config: Config) => Config): Promise<Config>;
  upsertLinkedDevice(wabenwattId: string, token: string, adopted: boolean): Promise<DeviceConfig>;
  assertSameSite(siteId: string | null | undefined, options?: { ignoreLink?: boolean }): void;
  onTokenInvalid(listener: ((deviceId: string) => void) | null): void;
}

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): NodeJS.Timeout;
  clearTimeout(timer: NodeJS.Timeout): void;
}

const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (timer) => clearTimeout(timer),
};

/**
 * Pairing with Wabenwatt (docs/70 on wabenwatt.de): runs the code flow
 * (start, poll, hand the tokens to the bridge) and, for a persistent pairing,
 * keeps the devices in step with the bridge key every 10 minutes.
 */
export class Linker {
  private readonly target: LinkTarget;
  private readonly api: (config: Config) => WabenwattLinkApi;
  private readonly log: Log;
  private readonly clock: Clock;
  private state: PairingView = { phase: 'idle' };
  private endedAt = 0;
  private pairing: { deviceCode: string; intervalMs: number; expiresAt: number; generation: number; webOrigin: string | null } | null = null;
  private generation = 0;
  private pollTimer: NodeJS.Timeout | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private syncing: Promise<void> | null = null;
  private lastSyncStartedAt = 0;

  constructor(target: LinkTarget, api: (config: Config) => WabenwattLinkApi, log: Log, clock: Clock = systemClock) {
    this.target = target;
    this.api = api;
    this.log = log;
    this.clock = clock;
  }

  start(): void {
    this.target.onTokenInvalid(() => {
      // A rotated token: fetch the new one now instead of in up to 10 minutes.
      if (this.clock.now() - this.lastSyncStartedAt >= MIN_SYNC_GAP_MS) void this.syncInBackground();
    });
    this.scheduleSync(5_000);
  }

  stop(): void {
    this.target.onTokenInvalid(null);
    this.cancelPairing();
    if (this.syncTimer) this.clock.clearTimeout(this.syncTimer);
    this.syncTimer = null;
  }

  get pairingView(): PairingView {
    if ((this.state.phase === 'done' || this.state.phase === 'ended') && this.clock.now() - this.endedAt > RESULT_SHOWN_MS) {
      this.state = { phase: 'idle' };
    }
    return this.state;
  }

  get linkView(): LinkView | null {
    const link = this.target.current.link;
    if (!link) return null;
    return {
      siteName: link.siteName,
      persistent: link.key !== null,
      autoAdopt: link.autoAdopt,
      pairedAt: link.pairedAt,
      lastSyncAt: link.lastSyncAt,
      revoked: link.revokedAt !== null,
      manageUrl: `${link.webOrigin ?? 'https://wabenwatt.de'}/app/sites`,
    };
  }

  // ---- code flow ----------------------------------------------------------

  async startPairing(): Promise<PairingView> {
    this.cancelPairing();
    const generation = ++this.generation;
    this.state = { phase: 'starting' };
    const result = await this.api(this.target.current).startPairing();
    if (generation !== this.generation) return this.state;
    if (result.kind !== 'ok') {
      this.state = { phase: 'ended', reason: 'failed', code: result.kind === 'rejected' ? result.code : 'wabenwatt_unreachable' };
      this.log({ level: 'warn', event: 'pairing_failed', details: { result } });
      return this.state;
    }
    const expiresAt = this.clock.now() + result.expiresIn * 1000;
    this.pairing = { deviceCode: result.deviceCode, intervalMs: result.interval * 1000, expiresAt, generation, webOrigin: originOf(result.verifyUrl) };
    this.state = {
      phase: 'waiting',
      userCode: result.userCode,
      verifyUrl: result.verifyUrl,
      verifyUrlComplete: result.verifyUrlComplete,
      expiresAt,
    };
    this.log({ level: 'info', event: 'pairing_started', details: { userCode: result.userCode } });
    this.schedulePoll(this.pairing.intervalMs);
    return this.state;
  }

  cancelPairing(): void {
    this.generation++;
    if (this.pollTimer) this.clock.clearTimeout(this.pollTimer);
    this.pollTimer = null;
    this.pairing = null;
    this.state = { phase: 'idle' };
  }

  /** One poll; public for tests, normally driven by the timer. */
  async poll(): Promise<void> {
    const pairing = this.pairing;
    if (!pairing) return;
    if (this.clock.now() >= pairing.expiresAt) {
      this.endPairing({ phase: 'ended', reason: 'expired', code: null });
      return;
    }
    const result = await this.api(this.target.current).pollPairing(pairing.deviceCode);
    if (pairing.generation !== this.generation) return;
    await this.handlePoll(pairing, result);
  }

  private async handlePoll(pairing: NonNullable<Linker['pairing']>, result: PollPairingResult): Promise<void> {
    switch (result.kind) {
      case 'pending':
        this.schedulePoll(pairing.intervalMs);
        return;
      case 'slow_down':
        pairing.intervalMs += SLOW_DOWN_STEP_MS;
        this.schedulePoll(pairing.intervalMs);
        return;
      case 'failed':
        this.schedulePoll(Math.max(pairing.intervalMs, RETRY_AFTER_FAILURE_MS));
        return;
      case 'gone':
        this.endPairing({ phase: 'ended', reason: 'gone', code: null });
        return;
      case 'approved':
        try {
          await this.apply(result, pairing.webOrigin);
          this.endPairing({
            phase: 'done',
            siteName: result.site.name,
            count: result.devices.length,
            persistent: result.bridgeKey !== null,
          });
        } catch (error) {
          const code = error instanceof UserError ? error.code : 'failed';
          this.log({ level: 'error', event: 'pairing_apply_failed', details: { code, message: String(error) } });
          this.endPairing({ phase: 'ended', reason: 'failed', code });
        }
    }
  }

  private async apply(result: Extract<PollPairingResult, { kind: 'approved' }>, webOrigin: string | null): Promise<void> {
    this.target.assertSameSite(result.site.id, { ignoreLink: true });
    const link: LinkConfig = {
      siteId: result.site.id,
      siteName: result.site.name,
      key: result.bridgeKey,
      autoAdopt: false,
      pairedAt: this.clock.now(),
      lastSyncAt: null,
      revokedAt: null,
      webOrigin,
    };
    await this.target.update((c) => ({ ...c, link }));
    for (const device of result.devices) {
      await this.target.upsertLinkedDevice(device.id, device.token, false);
    }
    this.log({
      level: 'info',
      event: 'paired',
      details: { site: result.site.name, devices: result.devices.length, persistent: result.bridgeKey !== null },
    });
    if (result.bridgeKey) this.scheduleSync(2_000);
  }

  private endPairing(state: PairingView): void {
    if (this.pollTimer) this.clock.clearTimeout(this.pollTimer);
    this.pollTimer = null;
    this.pairing = null;
    this.state = state;
    this.endedAt = this.clock.now();
  }

  private schedulePoll(ms: number): void {
    if (this.pollTimer) this.clock.clearTimeout(this.pollTimer);
    this.pollTimer = this.clock.setTimeout(() => {
      this.pollTimer = null;
      void this.poll().catch((error) => this.log({ level: 'error', event: 'pairing_poll_failed', details: { message: String(error) } }));
    }, ms);
  }

  // ---- bridge key ---------------------------------------------------------

  /** Removes the pairing locally. Only wabenwatt.de can revoke the key itself. */
  async unlink(): Promise<void> {
    await this.target.update((c) => ({ ...c, link: null, devices: c.devices.map((d) => ({ ...d, adoptedAt: null })) }));
    this.log({ level: 'info', event: 'unlinked' });
  }

  /**
   * Brings the devices in step with the bridge key; no-op without one. Rejects
   * when something could not be fetched, so the UI never calls that a success.
   */
  sync(): Promise<void> {
    this.syncing ??= this.runSync().finally(() => {
      this.syncing = null;
    });
    return this.syncing;
  }

  private async syncInBackground(): Promise<void> {
    try {
      await this.sync();
    } catch (error) {
      this.log({ level: 'warn', event: 'link_sync_failed', details: { message: error instanceof Error ? error.message : String(error) } });
    }
  }

  private async runSync(): Promise<void> {
    const link = this.target.current.link;
    if (!link?.key || link.revokedAt) return;
    this.lastSyncStartedAt = this.clock.now();
    const api = this.api(this.target.current);
    const list = await api.linkedDevices(link.key);
    if (list.kind === 'revoked') {
      await this.markRevoked();
      return;
    }
    if (list.kind === 'failed') throw new UserError('wabenwatt_unreachable', list.message);
    // One device that fails does not keep the others from syncing.
    let failure: unknown = null;
    const known = new Map(this.target.current.devices.filter((d) => d.wabenwattId).map((d) => [d.wabenwattId!, d]));
    for (const remote of list.devices) {
      const local = known.get(remote.id);
      if (local && remote.tokenHint !== null && local.token.endsWith(remote.tokenHint)) continue;
      const token = await api.linkedToken(link.key, remote.id);
      if (token.kind === 'revoked') {
        await this.markRevoked();
        return;
      }
      if (token.kind !== 'ok') {
        this.log({ level: 'warn', event: 'link_token_failed', details: { device: remote.name, result: token.kind } });
        if (token.kind === 'failed') failure ??= new UserError('wabenwatt_unreachable', token.message);
        continue;
      }
      try {
        await this.target.upsertLinkedDevice(remote.id, token.token, !local);
      } catch (error) {
        this.log({ level: 'warn', event: 'link_device_failed', details: { device: remote.name, message: String(error) } });
        failure ??= error;
      }
    }
    await this.target.update((c) =>
      c.link ? { ...c, link: { ...c.link, siteName: list.site.name, autoAdopt: list.autoAdopt, lastSyncAt: this.clock.now() } } : c,
    );
    if (failure) throw failure;
  }

  private async markRevoked(): Promise<void> {
    await this.target.update((c) => (c.link ? { ...c, link: { ...c.link, revokedAt: this.clock.now() } } : c));
    this.log({ level: 'warn', event: 'link_revoked' });
  }

  private scheduleSync(ms: number): void {
    if (this.syncTimer) this.clock.clearTimeout(this.syncTimer);
    this.syncTimer = this.clock.setTimeout(() => {
      this.syncTimer = null;
      void this.syncInBackground().finally(() => this.scheduleSync(SYNC_INTERVAL_MS));
    }, ms);
  }
}

function originOf(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}
