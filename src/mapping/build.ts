import type { Mapping, Term, WabenwattDeviceType } from '../shared.ts';
import type { ReportBody } from '../wabenwatt/client.ts';

export interface TermValue {
  value: number | null;
  unit: string;
  measuredAt: number;
  staleAfterMs: number;
}

export type Lookup = (term: Term) => TermValue | undefined;

export type BuildResult =
  | { kind: 'ok'; body: ReportBody; power: number; soc: number | null; oldestAt: number }
  | { kind: 'skip'; reason: 'no_value' | 'stale' | 'wrong_unit'; term: Term };

type FieldName = 'powerW' | 'batteryPowerW' | 'gridPowerW';

// Which Wabenwatt field a device type's power goes to (docs/04-reporting.md).
const POWER_FIELD: Record<Exclude<WabenwattDeviceType, 'site'>, FieldName> = {
  plant: 'powerW',
  battery: 'batteryPowerW',
  meter: 'gridPowerW',
};

function sum(terms: Term[], lookup: Lookup, unit: string, now: number): { value: number; oldestAt: number } | { skip: BuildResult } {
  let value = 0;
  let oldestAt = now;
  for (const term of terms) {
    const v = lookup(term);
    if (!v || v.value === null) return { skip: { kind: 'skip', reason: 'no_value', term } };
    if (v.unit !== unit) return { skip: { kind: 'skip', reason: 'wrong_unit', term } };
    if (now - v.measuredAt > v.staleAfterMs) return { skip: { kind: 'skip', reason: 'stale', term } };
    value += term.factor * (term.abs ? Math.abs(v.value) : v.value);
    oldestAt = Math.min(oldestAt, v.measuredAt);
  }
  return { value, oldestAt };
}

/**
 * Turns a mapping into the report body for one Wabenwatt device. Never the
 * combined plant+battery payload: each device reports through its own token.
 */
export function buildPayload(type: WabenwattDeviceType, mapping: Mapping, lookup: Lookup, now: number): BuildResult {
  if (type === 'site') throw new Error('a site token cannot report');
  const power = sum(mapping.power, lookup, 'W', now);
  if ('skip' in power) return power.skip;
  // A plant never reports negative power: standby draw at night is consumption, not production.
  const powerValue = type === 'plant' ? Math.max(0, power.value) : power.value;
  const body: ReportBody = { [POWER_FIELD[type]]: round1(powerValue) };
  let soc: number | null = null;
  let oldestAt = power.oldestAt;
  if (type === 'battery') {
    if (mapping.soc && mapping.soc.length > 0) {
      const s = sum(mapping.soc, lookup, '%', now);
      if ('skip' in s) return s.skip;
      soc = Math.min(100, Math.max(0, s.value));
      oldestAt = Math.min(oldestAt, s.oldestAt);
    }
    body['socPercent'] = soc;
  }
  return { kind: 'ok', body, power: powerValue, soc, oldestAt };
}

// Wabenwatt rounds itself (docs/04, 2026-09-15); one decimal keeps the
// frozen-value check working on fine values.
function round1(n: number): number {
  return Math.round(n * 10) / 10;
}
