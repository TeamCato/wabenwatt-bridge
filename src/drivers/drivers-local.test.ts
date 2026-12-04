import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { describe, it } from 'node:test';
import { deyeChannels } from './deye.ts';
import { froniusChannels } from './fronius.ts';
import { digestHeader, getJson, parseChallenge, redactUrl } from './http.ts';
import { decodeRecords, encodeQuery, servicesFrom } from './mdns.ts';
import { shellyGen1Channels, shellyGen2Channels } from './shelly.ts';
import { tasmotaChannels, tasmotaUrl } from './tasmota.ts';
import { zendureChannels } from './zendure.ts';

const now = new Date('2026-12-04T12:00:00Z');
const byKey = (readings: { key: string; value: number | null }[]) => Object.fromEntries(readings.map((r) => [r.key, r.value]));

describe('Shelly', () => {
  it('reads Gen2 plugs and the Pro 3EM from Shelly.GetStatus', () => {
    const status = {
      'switch:0': { id: 0, output: true, apower: 512.3, voltage: 231 },
      'em:0': { id: 0, a_act_power: 100, b_act_power: -400, c_act_power: 50, total_act_power: -250 },
      'em1:1': { id: 1, act_power: 75 },
      sys: { uptime: 5 },
    };
    const r = shellyGen2Channels(status, { 'switch:0': 'Balkon' }, now);
    assert.deepEqual(byKey(r), { 'switch:0.apower': 512.3, 'em:0.total_act_power': -250, 'em:0.a_act_power': 100, 'em:0.b_act_power': -400, 'em:0.c_act_power': 50, 'em1:1.act_power': 75 });
    assert.equal(r[0]?.label.de, 'Ausgang (Balkon)');
    assert.equal(r.find((x) => x.key === 'em:0.total_act_power')?.hint?.role, 'grid_power');
  });

  it('skips a null total_act_power', () => {
    assert.deepEqual(byKey(shellyGen2Channels({ 'em:0': { total_act_power: null } }, {}, now)), {});
  });

  it('reads Gen1 meters and the 3EM total', () => {
    assert.deepEqual(byKey(shellyGen1Channels({ meters: [{ power: 230.5, is_valid: true }] }, now)), { 'meters.0.power': 230.5 });
    const em = shellyGen1Channels({ emeters: [{ power: 10 }, { power: 20 }, { power: -5 }], total_power: 25 }, now);
    assert.equal(byKey(em)['total_power'], 25);
    assert.equal(em.find((x) => x.key === 'emeters.0.power')?.hint, undefined);
  });
});

describe('Fronius', () => {
  const body = (site: Record<string, unknown>, inverters: Record<string, unknown> = {}) => ({
    Body: { Data: { Site: site, Inverters: inverters } },
    Head: { Status: { Code: 0, Reason: '' } },
  });

  it('reads PV, grid, battery and charge', () => {
    const r = byKey(froniusChannels(body({ P_PV: 4210.5, P_Grid: -1800, P_Akku: -1500, P_Load: -910 }, { '1': { P: 2700, SOC: 54.2 } }), now));
    assert.deepEqual(r, { 'Site.P_PV': 4210.5, 'Site.P_Grid': -1800, 'Site.P_Akku': -1500, 'Site.P_Load': 910, 'Inverters.1.SOC': 54.2 });
  });

  it('treats a sleeping inverter as 0 W PV', () => {
    const r = byKey(froniusChannels(body({ P_PV: null, P_Grid: 300, P_Akku: null, P_Load: -300 }), now));
    assert.equal(r['Site.P_PV'], 0);
    assert.equal('Site.P_Akku' in r, false);
  });

  it('fails on an error status', () => {
    assert.throws(() => froniusChannels({ Head: { Status: { Code: 255, Reason: 'not ready' } }, Body: {} }, now), /255/);
  });
});

describe('Tasmota', () => {
  it('reads a plug and skips reactive power and energy', () => {
    const r = tasmotaChannels({ StatusSNS: { Time: '2026-12-04T13:00:00', ENERGY: { Total: 12.3, Today: 1.1, Power: 480, ApparentPower: 500, ReactivePower: 40, Factor: 0.96, Voltage: 230 } } }, now);
    assert.deepEqual(byKey(r), { 'ENERGY.Power': 480 });
    assert.equal(r[0]?.hint?.role, 'pv');
  });

  it('reads an SML reader and array powers', () => {
    const r = tasmotaChannels({ StatusSNS: { MT681: { Total_in: 1234.5, Total_out: 99, Power_curr: -412 }, ENERGY: { Power: [10, 20] } } }, now);
    assert.deepEqual(byKey(r), { 'MT681.Power_curr': -412, 'ENERGY.Power.0': 10, 'ENERGY.Power.1': 20 });
    assert.equal(r[0]?.hint?.role, 'grid_power');
  });

  it('puts the password in the query and masks it in logs', () => {
    const url = tasmotaUrl({ host: '192.168.1.9', password: 'geheim' });
    assert.equal(url, 'http://192.168.1.9:80/cm?user=admin&password=geheim&cmnd=Status%2010');
    assert.equal(redactUrl(url).includes('geheim'), false);
  });
});

describe('Deye', () => {
  it('reads webdata_now_p from status.html', () => {
    const html = '<script>var webdata_sn = "2306123456";\nvar webdata_now_p = "372";\nvar webdata_today_e = "1.9";</script>';
    assert.deepEqual(byKey(deyeChannels(html, now)), { now_p: 372 });
  });

  it('treats an empty value as 0 W and a missing one as unsupported', () => {
    assert.deepEqual(byKey(deyeChannels('var webdata_now_p = "";', now)), { now_p: 0 });
    assert.throws(() => deyeChannels('<html>login</html>', now), /not supported/);
  });
});

describe('Zendure', () => {
  it('derives the battery power from charge and discharge', () => {
    const body = { sn: 'X', product: 'solarFlow800Pro', properties: { solarInputPower: 620, solarPower1: 300, solarPower2: 320, packInputPower: 0, outputPackPower: 420, outputHomePower: 200, electricLevel: 47, gridInputPower: 0 } };
    const r = byKey(zendureChannels(body, now));
    assert.equal(r['batteryPower'], -420);
    assert.equal(r['solarInputPower'], 620);
    assert.equal(r['electricLevel'], 47);
    assert.equal(r['outputHomePower'], 200);
    assert.equal('solarPower3' in r, false);
  });
});

describe('HTTP digest', () => {
  it('builds an RFC 7616 SHA-256 response', () => {
    const challenge = 'Digest qop="auth", realm="shellyplus1pm-abc", nonce="60dc59c6", algorithm=SHA-256';
    const header = digestHeader(challenge, 'GET', new URL('http://h/rpc/Shelly.GetStatus'), 'admin', 'pw', 'c0ffee');
    const h = (s: string) => createHash('sha256').update(s).digest('hex');
    const expected = h(`${h('admin:shellyplus1pm-abc:pw')}:60dc59c6:00000001:c0ffee:auth:${h('GET:/rpc/Shelly.GetStatus')}`);
    assert.equal(parseChallenge(header)['response'], expected);
  });

  it('answers a 401 challenge once', async () => {
    const seen: (string | null)[] = [];
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string>)['authorization'] ?? null;
      seen.push(auth);
      if (!auth) return new Response('', { status: 401, headers: { 'www-authenticate': 'Digest realm="r", nonce="n", qop="auth", algorithm=SHA-256' } });
      return Response.json({ ok: true });
    }) as typeof fetch;
    assert.deepEqual(await getJson('http://h/rpc/x', { username: 'admin', password: 'pw', auth: 'digest', fetch: fakeFetch }), { ok: true });
    assert.equal(seen.length, 2);
    assert.match(seen[1] ?? '', /^Digest /);
  });
});

describe('mDNS', () => {
  // Builds a response with PTR, SRV, TXT and A records, using name pointers like real responders.
  function response(): Buffer {
    const name = (labels: string[]) => Buffer.concat([...labels.map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0])]);
    const rr = (owner: Buffer, type: number, data: Buffer) => {
      const head = Buffer.alloc(10);
      head.writeUInt16BE(type, 0);
      head.writeUInt16BE(0x8001, 2);
      head.writeUInt32BE(120, 4);
      head.writeUInt16BE(data.length, 8);
      return Buffer.concat([owner, head, data]);
    };
    const header = Buffer.alloc(12);
    header.writeUInt16BE(0x8400, 2);
    header.writeUInt16BE(4, 6);
    const typeName = name(['_shelly', '_tcp', 'local']);
    const ptrOwnerOffset = 12;
    const ptr = rr(typeName, 12, Buffer.concat([Buffer.from([13]), Buffer.from('shellyplug-01'), Buffer.from([0xc0, ptrOwnerOffset])]));
    const instanceOffset = 12 + typeName.length + 10;
    const instance = Buffer.from([0xc0, instanceOffset]);
    const srvData = Buffer.alloc(6);
    srvData.writeUInt16BE(80, 4);
    const srv = rr(instance, 33, Buffer.concat([srvData, name(['shellyplug-01', 'local'])]));
    const txt = rr(instance, 16, Buffer.concat([Buffer.from([8]), Buffer.from('gen=2xyz'), Buffer.from([12]), Buffer.from('app=PlugSG3x')]));
    const a = rr(name(['shellyplug-01', 'local']), 1, Buffer.from([192, 168, 1, 70]));
    return Buffer.concat([header, ptr, srv, txt, a]);
  }

  it('encodes a PTR question', () => {
    const q = encodeQuery(['_zendure._tcp.local']);
    assert.equal(q.readUInt16BE(4), 1);
    assert.equal(q.subarray(12, 21).toString('latin1'), '\u0008_zendure');
  });

  it('resolves PTR → SRV → A', () => {
    assert.equal(decodeRecords(response()).length, 4);
    const [s] = servicesFrom([response()], ['_shelly._tcp.local']);
    assert.equal(s?.instance, 'shellyplug-01');
    assert.equal(s?.address, '192.168.1.70');
    assert.equal(s?.port, 80);
    assert.equal(s?.txt['app'], 'PlugSG3x');
  });

  it('ignores garbage packets', () => {
    assert.deepEqual(servicesFrom([Buffer.from([1, 2, 3])], ['_shelly._tcp.local']), []);
  });
});
