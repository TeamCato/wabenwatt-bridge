const SECRET_KEY = /pass|pwd|token|secret|salt|key|auth/i;

/** Deep copy with secret-looking fields masked, for the raw-data view. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEY.test(k) ? '***' : redact(v)]),
  );
}
