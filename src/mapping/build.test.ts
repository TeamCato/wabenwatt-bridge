import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildPayload, type Lookup } from './build.ts';

const now = 1_000_000_000;
const values: Record<string, { value: number | null; unit: string; age?: number }> = {
  pv: { value: 1234.56, unit: 'W' },
  pv2: { value: 100, unit: 'W' },
  neg: { value: -3, unit: 'W' },
  bat: { value: 412, unit: 'W' },
  soc: { value: 101, unit: '%' },
  old: { value: 5, unit: 'W', age: 400_000 },
  kwh: { value: 5, unit: 'kWh' },
  charge: { value: 300, unit: 'W' },
  discharge: { value: 0, unit: 'W' },
};
const lookup: Lookup = (t) => {
  const v = values[t.key];
  return v && { value: v.value, unit: v.unit, measuredAt: now - (v.age ?? 1000), staleAfterMs: 300_000 };
};
const term = (key: string, factor: 1 | -1 = 1, abs?: boolean) => ({ sourceId: 's', key, factor, abs });

describe('buildPayload', () => {
  it('sums plant channels and never goes below zero', () => {
    const r = buildPayload('plant', { power: [term('pv'), term('pv2')] }, lookup, now);
    assert.deepEqual(r.kind === 'ok' && r.body, { powerW: 1334.6 });
    const n = buildPayload('plant', { power: [term('neg')] }, lookup, now);
    assert.deepEqual(n.kind === 'ok' && n.body, { powerW: 0 });
  });

  it('inverts the battery sign and clamps the charge level', () => {
    const r = buildPayload('battery', { power: [term('bat', -1)], soc: [term('soc')] }, lookup, now);
    assert.deepEqual(r.kind === 'ok' && r.body, { batteryPowerW: -412, socPercent: 100 });
  });

  it('sends socPercent null without a charge channel', () => {
    const r = buildPayload('battery', { power: [term('bat')] }, lookup, now);
    assert.deepEqual(r.kind === 'ok' && r.body, { batteryPowerW: 412, socPercent: null });
  });

  it('builds discharge minus charge from two channels', () => {
    const r = buildPayload('battery', { power: [term('discharge', 1, true), term('charge', -1, true)] }, lookup, now);
    assert.equal(r.kind === 'ok' && r.body['batteryPowerW'], -300);
  });

  it('reports a meter as gridPowerW', () => {
    const r = buildPayload('meter', { power: [term('neg')] }, lookup, now);
    assert.deepEqual(r.kind === 'ok' && r.body, { gridPowerW: -3 });
  });

  it('skips stale, missing and non-power channels', () => {
    assert.equal(buildPayload('plant', { power: [term('old')] }, lookup, now).kind === 'skip' && 'stale', 'stale');
    const missing = buildPayload('plant', { power: [term('nope')] }, lookup, now);
    assert.equal(missing.kind === 'skip' && missing.reason, 'no_value');
    const energy = buildPayload('plant', { power: [term('kwh')] }, lookup, now);
    assert.equal(energy.kind === 'skip' && energy.reason, 'wrong_unit');
  });
});
