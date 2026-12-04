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
 * A first mapping from the drivers' hints: the user confirms or changes it.
 * `used` holds channels other devices already report, so two plants do not
 * get the same PV total suggested.
 */
export function suggestMapping(info: WhoAmI, channels: CachedChannel[], used: Set<string>): Mapping | null {
  switch (info.deviceType) {
    case 'plant': {
      // A plug-in system with its battery inside the measured value reports
      // the AC output; any other plant only its PV (docs/02, hasBattery).
      const c = info.hasBattery ? pick(channels, 'ac_output', used) ?? pick(channels, 'pv', used) : pick(channels, 'pv', used);
      return c ? { power: [term(c)] } : null;
    }
    case 'battery': {
      const c = pick(channels, 'battery_power', used);
      if (!c) return null;
      const soc = channels.find((s) => s.sourceId === c.sourceId && s.hint?.role === 'soc') ?? pick(channels, 'soc', used);
      return { power: [term(c, c.hint?.sign === 'charge_positive' ? -1 : 1)], ...(soc ? { soc: [term(soc)] } : {}) };
    }
    case 'meter': {
      const c = pick(channels, 'grid_power', used);
      return c ? { power: [term(c, c.hint?.sign === 'export_positive' ? -1 : 1)] } : null;
    }
    case 'site':
      return null;
  }
}
