import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatPath, isPickable, normalizePath, suggestChannel } from './json-pick.ts';
import { getPath } from './jsonpath.ts';

describe('formatPath', () => {
  it('writes the dialect getPath reads', () => {
    const body = { data: { 'ac-power': [{ p: 5 }] }, ENERGY: { Power: 7 } };
    for (const parts of [['data', 'ac-power', 0, 'p'], ['ENERGY', 'Power']] as const) {
      const path = formatPath([...parts]);
      assert.equal(typeof getPath(body, path), 'number', path);
    }
    assert.equal(formatPath(['data', 'ac-power', 0, 'p']), "$.data['ac-power'][0].p");
    assert.equal(formatPath([]), '');
  });
});

describe('isPickable', () => {
  it('accepts numbers and numeric strings only', () => {
    assert.equal(isPickable(12), true);
    assert.equal(isPickable('12.5'), true);
    assert.equal(isPickable('on'), false);
    assert.equal(isPickable(true), false);
    assert.equal(isPickable(null), false);
  });
});

describe('suggestChannel', () => {
  it('names a generic leaf after its parent', () => {
    const c = suggestChannel(['ENERGY', 'Power'], 'http', []);
    assert.deepEqual(c, { key: 'energy_power', label: 'Energy power', unit: 'W', path: '$.ENERGY.Power' });
  });

  it('carries array indexes into the name, counted from 1', () => {
    const c = suggestChannel(['inverters', 0, 'power'], 'http', []);
    assert.equal(c.key, 'inverters_1_power');
    assert.equal(c.label, 'Inverters 1 power');
    assert.equal(c.role, 'pv');
    const named = suggestChannel(['inverters', 1, 'ac_power'], 'http', []);
    assert.equal(named.label, 'Inverters 2 AC power');
    assert.equal(named.key, 'inverters_2_ac_power');
    assert.equal(suggestChannel(['data', 'list', 0, 'deep', 'more', 'power'], 'http', []).key, 'list_1_more_power');
  });

  it('splits camelCase and guesses unit and role', () => {
    const soc = suggestChannel(['properties', 'electricLevel'], 'http', []);
    assert.equal(soc.label, 'Electric level');
    assert.equal(soc.unit, '%');
    const pv = suggestChannel(['properties', 'solarInputPower'], 'http', []);
    assert.equal(pv.key, 'solar_input_power');
    assert.equal(pv.role, 'pv');
    const grid = suggestChannel(['grid', 'power'], 'http', []);
    assert.equal(grid.role, 'grid_power');
    const batt = suggestChannel(['battery', 'soc'], 'http', []);
    assert.equal(batt.role, 'soc');
    assert.equal(suggestChannel(['pv_kw'], 'http', []).unit, 'kW');
  });

  it('avoids keys already taken', () => {
    assert.equal(suggestChannel(['ENERGY', 'Power'], 'http', ['energy_power', 'energy_power_2']).key, 'energy_power_3');
  });

  it('splits an MQTT pick into topic and path', () => {
    const inner = suggestChannel(['tele/plug/SENSOR', 'ENERGY', 'Power'], 'mqtt', []);
    assert.equal(inner.topic, 'tele/plug/SENSOR');
    assert.equal(inner.path, '$.ENERGY.Power');
    const whole = suggestChannel(['solar/pv_power'], 'mqtt', []);
    assert.deepEqual(whole, { key: 'pv_power', label: 'PV power', unit: 'W', role: 'pv', path: '', topic: 'solar/pv_power' });
  });
});

describe('normalizePath', () => {
  it('maps the spellings of one path to one form', () => {
    assert.equal(normalizePath('ENERGY.Power'), '$.ENERGY.Power');
    assert.equal(normalizePath("$['ENERGY'].Power"), '$.ENERGY.Power');
    assert.equal(normalizePath('meters.0.power'), '$.meters[0].power');
    assert.equal(normalizePath(''), '');
  });
});
