import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ez1Channels } from './apsystems-ez1.ts';
import { evccChannels } from './evcc.ts';
import { hm2mqttChannels } from './hm2mqtt.ts';
import { getPath, parsePath } from './jsonpath.ts';
import { marstekChannels } from './marstek-local.ts';
import { openDtuChannels } from './opendtu.ts';

const now = new Date('2026-12-04T12:00:00Z');
const byKey = (readings: { key: string; value: number | null }[]) => Object.fromEntries(readings.map((r) => [r.key, r.value]));

describe('evcc', () => {
  it('reads the current nested shape', () => {
    const r = byKey(evccChannels({ pv: [{ title: 'Ost', power: 700.4 }, { power: 582 }], battery: { power: -412, soc: 63 }, grid: { power: -803 }, homePower: 479 }, now));
    assert.equal(r['site.pvPower'], 1282.4);
    assert.equal(r['pv.0.power'], 700.4);
    assert.equal(r['battery.power'], -412);
    assert.equal(r['battery.soc'], 63);
    assert.equal(r['grid.power'], -803);
    assert.equal(r['site.homePower'], 479);
  });

  it('reads the older top-level shape wrapped in result', () => {
    const r = byKey(evccChannels({ result: { pvPower: 1200, batteryPower: 300, batterySoC: 40, gridPower: 100 } }, now));
    assert.equal(r['site.pvPower'], 1200);
    assert.equal(r['battery.power'], 300);
    assert.equal(r['battery.soc'], 40);
    assert.equal(r['grid.power'], 100);
  });
});

describe('APsystems EZ1', () => {
  it('sums both inputs', () => {
    const r = byKey(ez1Channels({ data: { p1: 250.5, p2: 261, e1: 1, e2: 1, te1: 9, te2: 9 }, message: 'SUCCESS', deviceId: 'E07' }, now));
    assert.equal(r['total'], 511.5);
    assert.equal(r['p1'], 250.5);
  });

  it('fails on anything but SUCCESS', () => {
    assert.throws(() => ez1Channels({ data: {}, message: 'FAILED' }, now));
  });
});

describe('OpenDTU', () => {
  it('reads total.Power with its unit', () => {
    const [r] = openDtuChannels({ total: { Power: { v: 140.79, u: 'W', d: 1 } }, inverters: [] }, now);
    assert.equal(r?.value, 140.79);
    assert.equal(r?.unit, 'W');
  });
});

describe('Marstek local', () => {
  it('maps ES.GetStatus as in the API document', () => {
    const r = marstekChannels('es', { id: 0, bat_soc: 98, bat_cap: 5120, pv_power: 0, ongrid_power: 100, offgrid_power: 0, bat_power: -120 }, now);
    assert.deepEqual(byKey(r), { 'es.pv_power': 0, 'es.bat_power': -120, 'es.bat_soc': 98, 'es.ongrid_power': 100, 'es.offgrid_power': 0 });
    assert.equal(r.find((x) => x.key === 'es.bat_power')?.hint?.sign, 'charge_positive');
  });

  it('maps the CT meter total', () => {
    assert.deepEqual(byKey(marstekChannels('em', { a_power: 1, b_power: 2, c_power: 3, total_power: 6 }, now)), { 'em.total_power': 6 });
  });
});

describe('hm2mqtt', () => {
  it('maps Venus and meter fields with their signs', () => {
    const venus = hm2mqttChannels('VNSA-0', 'bc2a', { batterySoc: 39, combinedPower: 786, totalPvPower: 0, batteryPower: -856 }, now);
    assert.equal(venus.find((r) => r.key.endsWith('batteryPower'))?.hint?.sign, 'charge_positive');
    const meter = hm2mqttChannels('HME-4', '18ce', { totalPower: 1318 }, now);
    assert.equal(meter[0]?.hint?.role, 'grid_power');
  });

  it('ignores unknown device families', () => {
    assert.deepEqual(hm2mqttChannels('XYZ-1', 'a', { power: 1 }, now), []);
  });
});

describe('jsonpath', () => {
  it('reads the usual forms', () => {
    const body = { data: { list: [{ 'a b': 5 }] }, ENERGY: { Power: 12 } };
    assert.equal(getPath(body, '$.data.list[0][\'a b\']'), 5);
    assert.equal(getPath(body, 'ENERGY.Power'), 12);
    assert.equal(getPath(body, 'data.list.0.missing'), undefined);
    assert.deepEqual(parsePath('$'), []);
  });
});
