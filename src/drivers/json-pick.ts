import type { ChannelRole } from '../shared.ts';
import { parsePath, toNumber } from './jsonpath.ts';

/**
 * Turning a click in the raw JSON into a channel row: the path, plus a key,
 * label, unit and role guessed from the names along the way. Pure, so the web
 * UI and the tests share it.
 */

export type PathPart = string | number;

export interface PickedChannel {
  key: string;
  label: string;
  unit: 'W' | 'kW' | '%';
  role?: ChannelRole;
  path: string;
  topic?: string;
}

const SIMPLE_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

// Same dialect `parsePath` reads: `$.a.b[0]`, quoted keys where needed.
export function formatPath(parts: PathPart[]): string {
  if (parts.length === 0) return '';
  let out = '$';
  for (const part of parts) {
    if (typeof part === 'number') out += `[${part}]`;
    else if (SIMPLE_KEY.test(part)) out += `.${part}`;
    else out += `['${part}']`;
  }
  return out;
}

// `ENERGY.Power`, `$.ENERGY.Power` and `$['ENERGY'].Power` read the same value.
export function normalizePath(path: string): string {
  return formatPath(parsePath(path).map((p) => (/^\d+$/.test(p) ? Number(p) : p)));
}

// A leaf is pickable when the bridge could read a number from it.
export function isPickable(value: unknown): boolean {
  return (typeof value === 'number' || typeof value === 'string') && toNumber(value) !== null;
}

// Names that say nothing without their parent: `meters[0].power` → "Meters 1 power".
const GENERIC = new Set(['power', 'value', 'val', 'p', 'w', 'state', 'total', 'now', 'current', 'apower', 'act_power', 'data', 'status']);

const ACRONYMS = new Set(['pv', 'soc', 'ac', 'dc', 'mppt', 'kw', 'em']);

function words(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.toLowerCase());
}

function nameParts(parts: PathPart[]): string[] {
  // An array index names which of several alike entries this is, so the
  // name keeps the nearest indexed parent: inverters[1].ac_power → "inverters 2 ac power".
  const lastIndex = parts.findLastIndex((p) => typeof p === 'number');
  const named: string[] = [];
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = parts[i]!;
    if (typeof part === 'number') {
      const owner = parts[i - 1];
      if (typeof owner === 'string') {
        named.unshift(`${owner} ${part + 1}`);
        i--;
      } else named.unshift(String(part + 1));
    } else if (named.length < 2 || i <= lastIndex) {
      named.unshift(part);
    }
    const leaf = named[named.length - 1]!.toLowerCase();
    // Short leaves (`soc`, `p`) read better with their parent: "Battery SOC".
    const leafSays = named.length >= 2 || (!GENERIC.has(leaf) && leaf.length > 3);
    if (leafSays && (lastIndex === -1 || i <= lastIndex)) break;
  }
  return named;
}

function guessUnit(text: string): PickedChannel['unit'] {
  if (/\b(soc|percent|percentage|level)\b/.test(text)) return '%';
  if (/\bkw\b/.test(text)) return 'kW';
  return 'W';
}

function guessRole(text: string, unit: PickedChannel['unit']): ChannelRole | undefined {
  if (unit === '%') return /\b(soc|battery|batt|akku|pack|charge|electric)\b/.test(text) ? 'soc' : undefined;
  if (/\b(pv|solar|inverter|inverters|produc\w*|yield|dc)\b/.test(text)) return 'pv';
  if (/\b(grid|netz|meter|import|export|em|emeters?)\b/.test(text)) return 'grid_power';
  if (/\b(battery|batt|akku|pack)\b/.test(text)) return 'battery_power';
  return undefined;
}

function uniqueKey(base: string, taken: ReadonlySet<string>): string {
  const clean = base.slice(0, 60) || 'value';
  if (!taken.has(clean)) return clean;
  for (let n = 2; ; n++) if (!taken.has(`${clean}_${n}`)) return `${clean}_${n}`;
}

/**
 * `parts` is the path into the raw value. For an MQTT source the raw value is
 * `{ topic: payload }`, so the first part is the topic and the rest the path
 * into the payload.
 */
export function suggestChannel(parts: PathPart[], mode: 'http' | 'mqtt', takenKeys: Iterable<string>): PickedChannel {
  const topic = mode === 'mqtt' ? String(parts[0] ?? '') : undefined;
  const inner = mode === 'mqtt' ? parts.slice(1) : parts;
  const named = inner.length > 0 ? nameParts(inner) : [topic!.split('/').filter(Boolean).pop() ?? 'value'];
  const nameWords = named.flatMap(words);
  // The unit and role may also hide in the parents: `battery.soc`, `pv.power`.
  const context = [...(topic ? topic.split('/') : []), ...inner.filter((p): p is string => typeof p === 'string')].flatMap(words).join(' ');
  const unit = guessUnit(`${context} ${nameWords.join(' ')}`);
  const role = guessRole(`${context} ${nameWords.join(' ')}`, unit);
  const label = nameWords.map((w) => (ACRONYMS.has(w) ? w.toUpperCase() : w)).join(' ');
  return {
    key: uniqueKey(nameWords.join('_'), new Set(takenKeys)),
    label: label.charAt(0).toUpperCase() + label.slice(1),
    unit,
    ...(role ? { role } : {}),
    path: formatPath(inner),
    ...(topic !== undefined ? { topic } : {}),
  };
}
