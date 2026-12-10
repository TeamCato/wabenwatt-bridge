import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultConfig } from '../config/schema.ts';
import { MemoryConfigStore } from '../config/store.ts';
import { LogRing } from '../log/ring.ts';
import { Bridge } from '../runtime/bridge.ts';
import { Linker } from '../runtime/link.ts';
import { buildServer } from './server.ts';
import { newer } from './update-check.ts';

async function app() {
  const logs = new LogRing(50, false);
  const bridge = new Bridge(new MemoryConfigStore(defaultConfig({})), () => ({
    whoami: async () => ({ kind: 'invalid_token' as const }),
    report: async () => ({ kind: 'ok' as const, status: 204 }),
  }), logs.log);
  await bridge.start();
  const linker = new Linker(bridge, () => ({
    startPairing: async () => ({ kind: 'failed' as const, message: 'offline' }),
    pollPairing: async () => ({ kind: 'gone' as const }),
    linkedDevices: async () => ({ kind: 'revoked' as const }),
    linkedToken: async () => ({ kind: 'revoked' as const }),
  }), logs.log);
  return { server: await buildServer({ bridge, linker, logs, webRoot: null }), bridge };
}

describe('server', () => {
  it('sets the password once, then requires a login', async () => {
    const { server, bridge } = await app();
    assert.equal((await server.inject({ url: '/api/status' })).statusCode, 401);
    const setup = await server.inject({ method: 'POST', url: '/api/setup/password', payload: { password: 'geheim123' } });
    assert.equal(setup.statusCode, 200);
    const cookie = setup.cookies[0]?.value;
    assert.ok(cookie);
    assert.equal((await server.inject({ url: '/api/status', cookies: { wbb_session: cookie } })).statusCode, 200);
    assert.equal((await server.inject({ method: 'POST', url: '/api/setup/password', payload: { password: 'anderes99' } })).statusCode, 409);
    assert.equal((await server.inject({ method: 'POST', url: '/api/session', payload: { password: 'falsch' } })).statusCode, 401);
    assert.equal((await server.inject({ method: 'POST', url: '/api/session', payload: { password: 'geheim123' } })).statusCode, 200);
    await server.close();
    await bridge.stop();
  });

  it('keeps tokens out of the diagnostics', async () => {
    const { server, bridge } = await app();
    await bridge.update((c) => ({ ...c, devices: [{ id: 'd', token: 'wbw_secret_token_value', info: { deviceType: 'plant', name: 'Dach' }, mapping: null, enabled: true }] }));
    const setup = await server.inject({ method: 'POST', url: '/api/setup/password', payload: { password: 'geheim123' } });
    const res = await server.inject({ url: '/api/diagnostics', cookies: { wbb_session: setup.cookies[0]!.value } });
    assert.equal(res.body.includes('wbw_secret_token_value'), false);
    await server.close();
    await bridge.stop();
  });
});

describe('newer', () => {
  it('compares versions', () => {
    assert.equal(newer('0.2.0', '0.1.9'), true);
    assert.equal(newer('0.1.0', '0.1.0'), false);
    assert.equal(newer('1.0.0', '1.0.1'), false);
  });
});
