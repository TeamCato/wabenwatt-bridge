import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ChannelHint, ChannelView, DeviceView, SourceView, WhoAmI } from '../shared.ts';
import { hasPowerValue, pendingDevices, resumeStep, sourceFits } from './assistant.ts';

const device = (info: WhoAmI, mapped = false): DeviceView => ({
  id: info.name,
  info,
  enabled: true,
  tokenHint: 'abcd',
  mapping: mapped ? { power: [{ sourceId: 's', key: 'k', factor: 1 }] } : null,
  status: mapped ? 'reporting' : 'unmapped',
  power: null,
  soc: null,
  skipReason: null,
  lastReport: null,
  recent: [],
  checks: [],
  sparkline: [],
  counts24h: { ok: 0, rejected: 0, failed: 0 },
  nextReportInMs: null,
  paired: false,
  isNew: false,
});

const channel = (key: string, hint?: ChannelHint, value: number | null = 1, unit = 'W'): ChannelView => ({
  sourceId: 's', key, label: { de: key, en: key }, unit, value, measuredAt: 0, hint, usedBy: [],
});

const source = (name: string, channels: ChannelView[], enabled = true): SourceView => ({
  id: name, driver: 'x', name, enabled, address: '', config: {}, lastSuccessAt: 0, lastError: null, staleAfterMs: 0, channels,
});

const evcc = source('evcc', [
  channel('pv.0.power', { role: 'pv' }),
  channel('site.pvPower', { role: 'pv', total: true }),
  channel('grid.power', { role: 'grid_power' }),
]);
const marstek = source('marstek', [
  channel('bat_power', { role: 'battery_power' }),
  channel('bat_soc', { role: 'soc' }, 50, '%'),
  channel('ongrid_power', { role: 'ac_output' }),
]);
const generic = source('http', [channel('value')]);

describe('add-device assistant', () => {
  it('offers only devices that report nothing yet', () => {
    const devices = [
      device({ deviceType: 'plant', name: 'Dach' }, true),
      device({ deviceType: 'battery', name: 'Akku' }),
      device({ deviceType: 'site', name: 'Haus' }),
    ];
    assert.deepEqual(pendingDevices(devices).map((d) => d.id), ['Akku']);
  });

  it('puts sources that carry the needed value first, the PV total ahead of single inputs', () => {
    const fits = sourceFits(device({ deviceType: 'plant', name: 'Dach' }), [generic, marstek, evcc]);
    assert.deepEqual(fits.map((f) => f.source.name), ['evcc', 'http', 'marstek']);
    assert.deepEqual(fits[0]!.matching.map((c) => c.key), ['site.pvPower', 'pv.0.power']);
    assert.deepEqual(fits[1]!.matching, []);
  });

  it('prefers the AC output for a plug-in plant with its battery in the value', () => {
    const fits = sourceFits(device({ deviceType: 'plant', name: 'Balkon', hasBattery: true }), [evcc, marstek]);
    assert.deepEqual(fits.map((f) => f.matching[0]?.key), ['site.pvPower', 'ongrid_power']);
    assert.equal(resumeStep(device({ deviceType: 'plant', name: 'Balkon', hasBattery: true }), [marstek]), 'mapping');
  });

  it('never offers the charge level as a battery\'s power', () => {
    const [fit] = sourceFits(device({ deviceType: 'battery', name: 'Akku' }), [marstek]);
    assert.deepEqual(fit!.matching.map((c) => c.key), ['bat_power']);
  });

  it('lets a generic source through the source step, and ignores paused or empty ones', () => {
    assert.equal(hasPowerValue([generic]), true);
    assert.equal(hasPowerValue([source('paused', [channel('value')], false)]), false);
    assert.equal(hasPowerValue([source('waiting', [channel('value', undefined, null)])]), false);
    assert.equal(hasPowerValue([source('soc only', [channel('soc', { role: 'soc' }, 50, '%')])]), false);
    assert.equal(hasPowerValue([]), false);
  });

  it('resumes where the device stands', () => {
    const meter = device({ deviceType: 'meter', name: 'Zähler' });
    assert.equal(resumeStep(meter, []), 'source');
    assert.equal(resumeStep(meter, [marstek, generic]), 'source');
    assert.equal(resumeStep(meter, [source('waiting', [channel('grid', { role: 'grid_power' }, null)])]), 'source');
    assert.equal(resumeStep(meter, [evcc]), 'mapping');
    assert.equal(resumeStep(device({ deviceType: 'meter', name: 'Zähler' }, true), []), 'test');
  });
});
