import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { batterySign, runChecks, valueMoving, type SentSample } from './checks.ts';

const min = 60_000;
const series = (socFrom: number, socTo: number, power: number, minutes = 12): SentSample[] =>
  Array.from({ length: minutes + 1 }, (_, i) => ({ at: i * min, power, soc: socFrom + ((socTo - socFrom) * i) / minutes }));

describe('batterySign', () => {
  it('flags discharge reported while the charge level rises', () => {
    const r = batterySign(series(61, 63, 412), 12 * min);
    assert.equal(r.state, 'warn');
    assert.equal(r.messageKey, 'check.battery_sign.inverted');
    assert.equal(r.fix, 'invert_power');
  });

  it('accepts charging reported negative', () => {
    assert.equal(batterySign(series(61, 63, -412), 12 * min).state, 'ok');
  });

  it('keeps observing while the charge level does not move', () => {
    assert.equal(batterySign(series(50, 50, 0), 12 * min).state, 'observing');
  });

  it('spots a sensor that only knows one direction', () => {
    const r = batterySign(series(5, 30, 0), 12 * min);
    assert.equal(r.messageKey, 'check.battery_sign.charge_missing');
  });
});

describe('valueMoving', () => {
  it('warns on the same fine value for 15 minutes', () => {
    const h = Array.from({ length: 16 }, (_, i) => ({ at: i * min, power: 87.3, soc: null }));
    assert.equal(valueMoving(h, 15 * min).state, 'warn');
  });

  it('ignores round values (kW sensors, night zero)', () => {
    const h = Array.from({ length: 16 }, (_, i) => ({ at: i * min, power: 400, soc: null }));
    assert.equal(valueMoving(h, 15 * min).state, 'ok');
  });
});

describe('runChecks', () => {
  it('warns when a plant reports PV and battery together without the battery flag', () => {
    const results = runChecks({
      info: { deviceType: 'plant', name: 'Balkon', hasBattery: false },
      mapping: { power: [{ sourceId: 's', key: 'k', factor: 1 }] },
      powerRoles: ['ac_output'],
      lastBuild: null,
      history: [],
      now: 0,
    });
    assert.equal(results.find((r) => r.id === 'type_fit')?.messageKey, 'check.type_fit.needs_battery_flag');
  });
});
