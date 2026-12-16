import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultConfig } from '../config/schema.ts';
import { MemoryConfigStore } from '../config/store.ts';
import type {
  LinkedDevicesResult,
  LinkedTokenResult,
  PollPairingResult,
  ReportBody,
  ReportResult,
  StartPairingResult,
  WabenwattApi,
  WabenwattLinkApi,
  WhoAmIResult,
} from '../wabenwatt/client.ts';
import { Bridge, UserError } from './bridge.ts';
import { Linker, type Clock } from './link.ts';

class FakeApi implements WabenwattApi, WabenwattLinkApi {
  infos: Record<string, WhoAmIResult> = {
    wbw_roof: { kind: 'ok', info: { deviceType: 'plant', name: 'Dach', siteId: 'site-1', siteName: 'Zuhause' } },
    wbw_roof_new: { kind: 'ok', info: { deviceType: 'plant', name: 'Dach', siteId: 'site-1', siteName: 'Zuhause' } },
    wbw_battery: { kind: 'ok', info: { deviceType: 'battery', name: 'Akku', siteId: 'site-1', siteName: 'Zuhause' } },
    wbw_balcony: { kind: 'ok', info: { deviceType: 'plant', name: 'Balkon', siteId: 'site-1', siteName: 'Zuhause' } },
    wbw_elsewhere: { kind: 'ok', info: { deviceType: 'plant', name: 'Garage', siteId: 'site-2', siteName: 'Garage' } },
  };
  polls: PollPairingResult[] = [];
  remote: LinkedDevicesResult = { kind: 'ok', site: { id: 'site-1', name: 'Zuhause' }, autoAdopt: true, devices: [] };
  tokens: Record<string, string> = {};
  tokenFetches: string[] = [];
  unreachable = new Set<string>();
  reports: ReportResult = { kind: 'ok', status: 204 };

  async whoami(token: string): Promise<WhoAmIResult> {
    return this.infos[token] ?? { kind: 'invalid_token' };
  }
  async report(_token: string, _body: ReportBody): Promise<ReportResult> {
    return this.reports;
  }
  async startPairing(): Promise<StartPairingResult> {
    return {
      kind: 'ok',
      deviceCode: 'secret-device-code',
      userCode: '7K3Q-M9XP',
      verifyUrl: 'https://wabenwatt.de/bridge',
      verifyUrlComplete: 'https://wabenwatt.de/bridge?code=7K3Q-M9XP',
      expiresIn: 600,
      interval: 5,
    };
  }
  async pollPairing(): Promise<PollPairingResult> {
    return this.polls.shift() ?? { kind: 'pending' };
  }
  async linkedDevices(): Promise<LinkedDevicesResult> {
    return this.remote;
  }
  async linkedToken(_key: string, id: string): Promise<LinkedTokenResult> {
    this.tokenFetches.push(id);
    if (this.unreachable.has(id)) return { kind: 'failed', message: 'fetch failed' };
    const token = this.tokens[id];
    return token ? { kind: 'ok', token } : { kind: 'not_found' };
  }
}

class ManualClock implements Clock {
  time = 1_000_000;
  pending: { at: number; fn: () => void; timer: NodeJS.Timeout }[] = [];
  now(): number {
    return this.time;
  }
  setTimeout(fn: () => void, ms: number): NodeJS.Timeout {
    const timer = { id: Symbol('t') } as unknown as NodeJS.Timeout;
    this.pending.push({ at: this.time + ms, fn, timer });
    return timer;
  }
  clearTimeout(timer: NodeJS.Timeout): void {
    this.pending = this.pending.filter((p) => p.timer !== timer);
  }
}

async function setup() {
  const api = new FakeApi();
  const clock = new ManualClock();
  const bridge = new Bridge(new MemoryConfigStore(defaultConfig({})), () => api, () => {});
  await bridge.start();
  const linker = new Linker(bridge, () => api, () => {}, clock);
  return { api, clock, bridge, linker };
}

const approved = (bridgeKey: string | null): PollPairingResult => ({
  kind: 'approved',
  site: { id: 'site-1', name: 'Zuhause' },
  devices: [
    { id: 'dev-roof', deviceType: 'plant', name: 'Dach', token: 'wbw_roof' },
    { id: 'dev-battery', deviceType: 'battery', name: 'Akku', token: 'wbw_battery' },
  ],
  bridgeKey,
});

describe('Linker', () => {
  it('shows the code, keeps polling while pending and adds the devices once approved', async () => {
    const { api, bridge, linker } = await setup();
    const view = await linker.startPairing();
    assert.equal(view.phase, 'waiting');
    assert.equal(view.phase === 'waiting' && view.userCode, '7K3Q-M9XP');

    await linker.poll();
    assert.equal(linker.pairingView.phase, 'waiting');

    api.polls.push(approved(null));
    await linker.poll();
    assert.deepEqual(linker.pairingView, { phase: 'done', siteName: 'Zuhause', count: 2, persistent: false });
    assert.deepEqual(bridge.current.devices.map((d) => [d.info.name, d.wabenwattId, d.mapping]), [
      ['Dach', 'dev-roof', null],
      ['Akku', 'dev-battery', null],
    ]);
    assert.equal(bridge.current.link?.key, null);
    assert.equal(linker.linkView?.persistent, false);
    await bridge.stop();
  });

  it('updates a device that was added by token instead of adding it twice', async () => {
    const { api, bridge, linker } = await setup();
    const existing = await bridge.addDevice('wbw_roof');
    await linker.startPairing();
    api.polls.push(approved(null));
    await linker.poll();
    assert.equal(bridge.current.devices.length, 2);
    assert.equal(bridge.current.devices.find((d) => d.id === existing.id)?.wabenwattId, 'dev-roof');
    await bridge.stop();
  });

  it('refuses a pairing for another site than the devices it already has', async () => {
    const { api, bridge, linker } = await setup();
    await bridge.addDevice('wbw_elsewhere');
    await linker.startPairing();
    api.polls.push(approved('wbb_key'));
    await linker.poll();
    assert.deepEqual(linker.pairingView, { phase: 'ended', reason: 'failed', code: 'other_site' });
    assert.equal(bridge.current.link, null);
    await bridge.stop();
  });

  it('slows down on request and ends when the code is gone or expired', async () => {
    const { api, clock, bridge, linker } = await setup();
    await linker.startPairing();
    api.polls.push({ kind: 'slow_down' });
    await linker.poll();
    assert.equal(clock.pending.at(-1)!.at - clock.time, 10_000);

    api.polls.push({ kind: 'gone' });
    await linker.poll();
    assert.deepEqual(linker.pairingView, { phase: 'ended', reason: 'gone', code: null });

    await linker.startPairing();
    clock.time += 601_000;
    await linker.poll();
    assert.deepEqual(linker.pairingView, { phase: 'ended', reason: 'expired', code: null });
    await bridge.stop();
  });

  it('with a key: adopts new devices unmapped, fetches rotated tokens, skips unchanged ones', async () => {
    const { api, bridge, linker } = await setup();
    await linker.startPairing();
    api.polls.push(approved('wbb_key'));
    await linker.poll();

    api.remote = {
      kind: 'ok',
      site: { id: 'site-1', name: 'Zuhause' },
      autoAdopt: true,
      devices: [
        { id: 'dev-roof', deviceType: 'plant', name: 'Dach', tokenHint: '_new' },
        { id: 'dev-battery', deviceType: 'battery', name: 'Akku', tokenHint: 'tery' },
        { id: 'dev-balcony', deviceType: 'plant', name: 'Balkon', tokenHint: null },
      ],
    };
    api.tokens = { 'dev-roof': 'wbw_roof_new', 'dev-balcony': 'wbw_balcony' };
    await linker.sync();

    assert.deepEqual(api.tokenFetches.sort(), ['dev-balcony', 'dev-roof']);
    const byName = Object.fromEntries(bridge.current.devices.map((d) => [d.info.name, d]));
    assert.equal(byName['Dach']?.token, 'wbw_roof_new');
    assert.ok(byName['Balkon']?.adoptedAt);
    assert.equal(bridge.deviceViews().find((d) => d.info.name === 'Balkon')?.isNew, true);
    assert.equal(linker.linkView?.autoAdopt, true);
    assert.ok(linker.linkView?.lastSyncAt);
    await bridge.stop();
  });

  it('marks a revoked key and keeps the devices reporting', async () => {
    const { api, bridge, linker } = await setup();
    await linker.startPairing();
    api.polls.push(approved('wbb_key'));
    await linker.poll();
    api.remote = { kind: 'revoked' };
    await linker.sync();
    assert.equal(linker.linkView?.revoked, true);
    assert.equal(bridge.current.devices.length, 2);
    api.remote = { kind: 'ok', site: { id: 'site-1', name: 'Zuhause' }, autoAdopt: false, devices: [] };
    await linker.sync();
    assert.equal(api.tokenFetches.length, 0, 'a revoked link is not used again');
    await bridge.stop();
  });

  it('rejects a sync when wabenwatt.de cannot be reached, but not in the background', async () => {
    const { api, clock, bridge, linker } = await setup();
    await linker.startPairing();
    api.polls.push(approved('wbb_key'));
    await linker.poll();
    const unreachable = (e: UserError) => e.code === 'wabenwatt_unreachable';

    api.remote = { kind: 'failed', message: 'fetch failed' };
    await assert.rejects(linker.sync(), unreachable);
    assert.equal(linker.linkView?.lastSyncAt, null);

    linker.start();
    const scheduled = clock.pending.at(-1)!;
    clock.clearTimeout(scheduled.timer);
    scheduled.fn();
    await new Promise((resolve) => setImmediate(resolve));
    assert.ok(clock.pending.length > 0, 'the next sync is scheduled');
    linker.stop();
    await bridge.stop();
  });

  it('syncs the other devices when one token cannot be fetched, and still reports the failure', async () => {
    const { api, bridge, linker } = await setup();
    await linker.startPairing();
    api.polls.push(approved('wbb_key'));
    await linker.poll();
    api.remote = {
      kind: 'ok',
      site: { id: 'site-1', name: 'Zuhause' },
      autoAdopt: true,
      devices: [
        { id: 'dev-offline', deviceType: 'meter', name: 'Zähler', tokenHint: null },
        { id: 'dev-balcony', deviceType: 'plant', name: 'Balkon', tokenHint: null },
      ],
    };
    api.tokens = { 'dev-balcony': 'wbw_balcony' };
    api.unreachable.add('dev-offline');
    await assert.rejects(linker.sync(), (e: UserError) => e.code === 'wabenwatt_unreachable');
    assert.ok(bridge.current.devices.some((d) => d.info.name === 'Balkon'));
    await bridge.stop();
  });

  it('unlinks locally and forgets the key', async () => {
    const { api, bridge, linker } = await setup();
    await linker.startPairing();
    api.polls.push(approved('wbb_key'));
    await linker.poll();
    await linker.unlink();
    assert.equal(bridge.current.link, null);
    assert.equal(bridge.current.devices.length, 2);
    await bridge.stop();
  });
});
