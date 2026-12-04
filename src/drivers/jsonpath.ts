/**
 * The subset of JSONPath people actually paste: `$.a.b[0].c`, `a.b.0.c` and
 * `['a key']`. No filters or wildcards; a path either names one value or none.
 */
export function parsePath(path: string): string[] {
  const text = path.trim().replace(/^\$\.?/, '');
  const parts: string[] = [];
  const pattern = /\[(\d+)\]|\['([^']*)'\]|\["([^"]*)"\]|([^.[\]]+)/g;
  for (const match of text.matchAll(pattern)) {
    const part = match[1] ?? match[2] ?? match[3] ?? match[4];
    if (part !== undefined) parts.push(part);
  }
  return parts;
}

export function getPath(value: unknown, path: string): unknown {
  let current: unknown = value;
  for (const part of parsePath(path)) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

export function toNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}
