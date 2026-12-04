import type { CheckResult, Mapping, WhoAmI } from '../shared.ts';
import type { BuildResult } from '../mapping/build.ts';

export interface SentSample {
  at: number;
  power: number;
  soc: number | null;
}

export interface CheckInput {
  info: WhoAmI;
  mapping: Mapping;
  // Role hints of the mapped power channels.
  powerRoles: (string | undefined)[];
  lastBuild: BuildResult | null;
  // Values the bridge built (sent or about to be), oldest first, last hour.
  history: SentSample[];
  now: number;
}

const SIGN_WINDOW_MS = 20 * 60 * 1000;
const SIGN_MIN_SOC_DELTA = 1;
const SIGN_MIN_MEAN_W = 50;
const SIGN_IDLE_MEAN_W = 20;
const FROZEN_MS = 15 * 60 * 1000;

/**
 * Battery sign from the charge level (docs/41, "Vorzeichen-Prüfung", moved
 * in front of the first report): a rising charge level needs negative
 * (charging) power, a falling one positive.
 */
export function batterySign(history: SentSample[], now: number): CheckResult {
  const window = history.filter((s) => s.at >= now - SIGN_WINDOW_MS && s.soc !== null);
  const first = window[0];
  const last = window.at(-1);
  if (!first || !last || first === last) {
    return { id: 'battery_sign', state: 'observing', messageKey: 'check.battery_sign.observing', values: { minutes: 20 } };
  }
  const socDelta = (last.soc ?? 0) - (first.soc ?? 0);
  const mean = window.reduce((sum, s) => sum + s.power, 0) / window.length;
  const values = { from: first.soc ?? 0, to: last.soc ?? 0, minutes: Math.round((last.at - first.at) / 60000), mean: Math.round(mean) };
  if (Math.abs(socDelta) < SIGN_MIN_SOC_DELTA) {
    const remaining = Math.max(1, Math.round((first.at + SIGN_WINDOW_MS - now) / 60000));
    return { id: 'battery_sign', state: 'observing', messageKey: 'check.battery_sign.no_movement', values: { minutes: remaining } };
  }
  if (Math.abs(mean) < SIGN_IDLE_MEAN_W) {
    return { id: 'battery_sign', state: 'warn', messageKey: socDelta > 0 ? 'check.battery_sign.charge_missing' : 'check.battery_sign.discharge_missing', values };
  }
  const inverted = (socDelta > 0 && mean > SIGN_MIN_MEAN_W) || (socDelta < 0 && mean < -SIGN_MIN_MEAN_W);
  if (inverted) return { id: 'battery_sign', state: 'warn', messageKey: 'check.battery_sign.inverted', values, fix: 'invert_power' };
  return { id: 'battery_sign', state: 'ok', messageKey: 'check.battery_sign.ok', values };
}

// Wabenwatt rejects the same fine-grained value for 15 minutes (docs/04, rule 5).
export function valueMoving(history: SentSample[], now: number): CheckResult {
  const window = history.filter((s) => s.at >= now - FROZEN_MS);
  const first = window[0];
  const fine = (v: number) => !Number.isInteger(v) || v % 10 !== 0;
  if (window.length >= 3 && first && now - first.at >= FROZEN_MS * 0.9 && window.every((s) => s.power === first.power) && fine(first.power)) {
    return { id: 'value_moving', state: 'warn', messageKey: 'check.value_moving.frozen', values: { value: first.power } };
  }
  return { id: 'value_moving', state: 'ok', messageKey: 'check.value_moving.ok' };
}

function sourceFresh(build: BuildResult | null): CheckResult {
  if (!build) return { id: 'source_fresh', state: 'observing', messageKey: 'check.source_fresh.waiting' };
  if (build.kind === 'skip') return { id: 'source_fresh', state: 'warn', messageKey: `check.source_fresh.${build.reason}` };
  return { id: 'source_fresh', state: 'ok', messageKey: 'check.source_fresh.ok' };
}

/**
 * A channel with PV and battery together on a plant without "Akku im
 * Messwert" reports discharge at night, which Wabenwatt rejects as
 * REPORT_NIGHT_POWER and which would make the load profile public.
 */
function typeFit(info: WhoAmI, powerRoles: (string | undefined)[]): CheckResult {
  if (info.deviceType !== 'plant') return { id: 'type_fit', state: 'na', messageKey: 'check.type_fit.na' };
  if (powerRoles.includes('ac_output') && info.hasBattery !== true) {
    return { id: 'type_fit', state: 'warn', messageKey: info.hasBattery === false ? 'check.type_fit.needs_battery_flag' : 'check.type_fit.check_battery_flag' };
  }
  return { id: 'type_fit', state: 'ok', messageKey: 'check.type_fit.ok' };
}

export function runChecks(input: CheckInput): CheckResult[] {
  const results: CheckResult[] = [
    sourceFresh(input.lastBuild),
    { id: 'token_type', state: 'ok', messageKey: `check.token_type.${input.info.deviceType}` },
    typeFit(input.info, input.powerRoles),
  ];
  if (input.info.deviceType !== 'meter' && input.info.deviceType !== 'battery') results.push(valueMoving(input.history, input.now));
  if (input.info.deviceType === 'battery' && input.mapping.soc && input.mapping.soc.length > 0) {
    results.push(batterySign(input.history, input.now));
  }
  return results.filter((r) => r.state !== 'na');
}
