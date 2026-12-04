import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CachedChannel } from '../runtime/cache.ts';
import { suggestMapping } from './suggest.ts';

const ch = (sourceId: string, key: string, hint: CachedChannel['hint']): CachedChannel => ({
  sourceId, key, hint, label: { de: key, en: key }, unit: 'W', value: 1, measuredAt: 0, history: [],
});

const channels = [
  ch('evcc', 'pv.0.power', { role: 'pv' }),
  ch('evcc', 'site.pvPower', { role: 'pv', total: true }),
  ch('m', 'es.bat_power', { role: 'battery_power', sign: 'charge_positive' }),
  ch('m', 'es.bat_soc', { role: 'soc' }),
  ch('m', 'es.ongrid_power', { role: 'ac_output' }),
  ch('evcc', 'grid.power', { role: 'grid_power', sign: 'import_positive' }),
];

describe('suggestMapping', () => {
  it('prefers the PV total for a plant', () => {
    assert.deepEqual(suggestMapping({ deviceType: 'plant', name: 'Dach' }, channels, new Set()), {
      power: [{ sourceId: 'evcc', key: 'site.pvPower', factor: 1 }],
    });
  });

  it('takes the AC output for a plug-in plant with its battery in the value', () => {
    const m = suggestMapping({ deviceType: 'plant', name: 'Balkon', hasBattery: true }, channels, new Set());
    assert.equal(m?.power[0]?.key, 'es.ongrid_power');
  });

  it('inverts a charge-positive battery and adds the charge level of the same source', () => {
    assert.deepEqual(suggestMapping({ deviceType: 'battery', name: 'Akku' }, channels, new Set()), {
      power: [{ sourceId: 'm', key: 'es.bat_power', factor: -1 }],
      soc: [{ sourceId: 'm', key: 'es.bat_soc', factor: 1 }],
    });
  });

  it('skips channels other devices already use', () => {
    const m = suggestMapping({ deviceType: 'plant', name: 'Zweites Dach' }, channels, new Set(['evcc/site.pvPower']));
    assert.equal(m?.power[0]?.key, 'pv.0.power');
  });

  it('has nothing for a site token', () => {
    assert.equal(suggestMapping({ deviceType: 'site', name: 'Zuhause' }, channels, new Set()), null);
  });
});
