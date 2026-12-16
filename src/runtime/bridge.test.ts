import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultConfig } from '../config/schema.ts';
import { MemoryConfigStore } from '../config/store.ts';
import type { ReportBody, ReportResult, WabenwattApi, WhoAmIResult } from '../wabenwatt/client.ts';
import { Bridge, UserError } from './bridge.ts';

class FakeApi implements WabenwattApi {
  reports: { token: string; body: ReportBody; driver: string | null }[] = [];
  next: ReportResult = { kind: 'ok', status: 204 };
  infos: Record<string, WhoAmIResult> = {
    wbw_plant_token: { kind: 'ok', info: { deviceType: 'plant', name: 'Dach', siteId: 'site-1' } },
    wbw_other_site: { kind: 'ok', info: { deviceType: 'meter', name: 'Werkstatt', siteId: 'site-2' } },
    wbw_site_token: { kind: 'ok', info: { deviceType: 'site', name: 'Zuhause', siteId: 'site-1' } },
  };
  async whoami(token: string): Promise<WhoAmIResult> {
    return this.infos[token] ?? { kind: 'invalid_token' };
  }
  async report(token: string, body: ReportBody, driver: string | null): Promise<ReportResult> {
    this.reports.push({ token, body, driver });
    return this.next;
  }
}

async function setup() {
  const api = new FakeApi();
  const bridge = new Bridge(new MemoryConfigStore(defaultConfig({})), () => api, () => {});
  await bridge.start();
  const source = await bridge.update((c) => ({ ...c, sources: [{ id: 'src', driver: 'evcc', name: 'evcc', enabled: false, config: { url: 'http://x' } }] }));
  bridge.cache.put('src', [{ key: 'site.pvPower', label: { de: 'PV', en: 'PV' }, unit: 'kW', value: 1.5, measuredAt: new Date(), hint: { role: 'pv', total: true } }]);
  return { api, bridge, source };
}

describe('Bridge', () => {
  it('adds a device from whoami and refuses site tokens, unknown tokens and other sites', async () => {
    const { bridge } = await setup();
    const d = await bridge.addDevice(' wbw_plant_token ');
    assert.equal(d.info.name, 'Dach');
    await assert.rejects(bridge.addDevice('wbw_site_token'), (e: UserError) => e.code === 'site_token');
    await assert.rejects(bridge.addDevice('wbw_nope_nope'), (e: UserError) => e.code === 'token_invalid');
    await assert.rejects(bridge.addDevice('wbw_other_site'), (e: UserError) => e.code === 'other_site');
    await assert.rejects(bridge.addDevice('wbw_plant_token'), (e: UserError) => e.code === 'token_known');
    await bridge.stop();
  });

  it('suggests, maps and reports in watts with the driver named', async () => {
    const { bridge, api } = await setup();
    const d = await bridge.addDevice('wbw_plant_token');
    const mapping = bridge.suggest(d.id);
    assert.ok(mapping);
    await bridge.setMapping(d.id, mapping);
    await bridge.tick(d.id);
    assert.deepEqual(api.reports[0], { token: 'wbw_plant_token', body: { powerW: 1500 }, driver: 'evcc' });
    assert.equal(bridge.deviceViews()[0]?.lastReport?.status, 204);
    await bridge.stop();
  });

  it('stops a device on 401 and everything on 426', async () => {
    const { bridge, api } = await setup();
    const d = await bridge.addDevice('wbw_plant_token');
    await bridge.setMapping(d.id, bridge.suggest(d.id));
    api.next = { kind: 'rejected', status: 401, code: 'PLANT_TOKEN_INVALID', message: null };
    await bridge.tick(d.id);
    await bridge.tick(d.id);
    assert.equal(api.reports.length, 1);
    assert.equal(bridge.deviceViews()[0]?.status, 'stopped');

    await bridge.setMapping(d.id, bridge.suggest(d.id));
    api.next = { kind: 'rejected', status: 426, code: 'CLIENT_UNSUPPORTED', message: 'update' };
    await bridge.tick(d.id);
    assert.equal(bridge.isClientUnsupported, true);
    await bridge.tick(d.id);
    assert.equal(api.reports.length, 2);
    await bridge.stop();
  });

  it('shows a paused device as paused, whatever happened before, and sends nothing', async () => {
    const { bridge, api } = await setup();
    const d = await bridge.addDevice('wbw_plant_token');
    await bridge.setDeviceEnabled(d.id, false);
    assert.equal(bridge.deviceViews()[0]?.status, 'paused');

    await bridge.setMapping(d.id, bridge.suggest(d.id));
    await bridge.setDeviceEnabled(d.id, true);
    api.next = { kind: 'rejected', status: 401, code: 'PLANT_TOKEN_INVALID', message: null };
    await bridge.tick(d.id);
    await bridge.setDeviceEnabled(d.id, false);
    await bridge.tick(d.id);
    assert.equal(bridge.deviceViews()[0]?.status, 'paused');
    assert.equal(api.reports.length, 1);

    await bridge.setDeviceEnabled(d.id, true);
    assert.equal(bridge.deviceViews()[0]?.status, 'stopped');
    await bridge.stop();
  });

  it('refuses to remove a source a mapping still uses', async () => {
    const { bridge } = await setup();
    const d = await bridge.addDevice('wbw_plant_token');
    await bridge.setMapping(d.id, bridge.suggest(d.id));
    await assert.rejects(bridge.removeSource('src'), (e: UserError) => e.code === 'source_in_use');
    await bridge.stop();
  });
});
