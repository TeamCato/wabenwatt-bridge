import type { CachedChannel } from '../runtime/cache.ts';
import type { ChannelRole, Mapping, Term, WhoAmI } from '../shared.ts';

function term(c: CachedChannel, factor: 1 | -1 = 1): Term {
  return { sourceId: c.sourceId, key: c.key, factor };
}

function pick(channels: CachedChannel[], role: ChannelRole, used: Set<string>): CachedChannel | undefined {
  const fresh = channels.filter((c) => c.hint?.role === role && !used.has(`${c.sourceId}/${c.key}`));
  return fresh.find((c) => c.hint?.total) ?? fresh[0];
}

/**
 * The driver hints that mark a value as this device's power, best first. A
 * plug-in system with its battery inside the measured value reports the AC
 * output; any other plant only its PV (docs/02, hasBattery).
 */
export function powerRoles(info: WhoAmI): ChannelRole[] {
  switch (info.deviceType) {
    case 'plant':
      return info.hasBattery ? ['ac_output', 'pv'] : ['pv'];
    case 'battery':
      return ['battery_power'];
    case 'meter':
      return ['grid_power'];
    case 'site':
      return [];
  }
}

function pickPower(info: WhoAmI, channels: CachedChannel[], used: Set<string>): CachedChannel | undefined {
  for (const role of powerRoles(info)) {
    const c = pick(channels, role, used);
    if (c) return c;
  }
  return undefined;
}

/**
 * A first mapping from the drivers' hints: the user confirms or changes it.
 * `used` holds channels other devices already report, so two plants do not
 * get the same PV total suggested.
 */
export function suggestMapping(info: WhoAmI, channels: CachedChannel[], used: Set<string>): Mapping | null {
  switch (info.deviceType) {
    case 'plant': {
      const c = pickPower(info, channels, used);
      return c ? { power: [term(c)] } : null;
    }
    case 'battery': {
      const c = pickPower(info, channels, used);
      if (!c) return null;
      const soc = channels.find((s) => s.sourceId === c.sourceId && s.hint?.role === 'soc') ?? pick(channels, 'soc', used);
      return { power: [term(c, c.hint?.sign === 'charge_positive' ? -1 : 1)], ...(soc ? { soc: [term(soc)] } : {}) };
    }
    case 'meter': {
      const c = pickPower(info, channels, used);
      return c ? { power: [term(c, c.hint?.sign === 'export_positive' ? -1 : 1)] } : null;
    }
    case 'site':
      return null;
  }
}
