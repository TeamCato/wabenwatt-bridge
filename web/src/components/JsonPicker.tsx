import { Check } from 'lucide-react';
import type { ReactNode } from 'react';
import { formatPath, isPickable, type PathPart } from '../../../src/drivers/json-pick.ts';
import { useI18n } from '../i18n/index.tsx';

export type PickMode = 'http' | 'mqtt';

// The identity of a pick, matching what a channel row stores.
export function pickId(parts: PathPart[], mode: PickMode): string {
  return mode === 'mqtt' ? `${String(parts[0] ?? '')}\u0000${formatPath(parts.slice(1))}` : formatPath(parts);
}

/**
 * Raw JSON as it reads in a `<pre>`, but every value the bridge can read as a
 * number is a button. Clicking one hands its path to `onPick`.
 */
export function JsonPicker({ value, mode, used, onPick }: {
  value: unknown;
  mode: PickMode;
  used: ReadonlySet<string>;
  onPick: (parts: PathPart[]) => void;
}) {
  const { t } = useI18n();

  const leaf = (v: unknown, parts: PathPart[]): ReactNode => {
    const text = JSON.stringify(v);
    if (!isPickable(v)) return <span className="text-muted">{text}</span>;
    const id = pickId(parts, mode);
    const isUsed = used.has(id);
    const path = mode === 'mqtt' ? `${String(parts[0])} ${formatPath(parts.slice(1))}`.trim() : formatPath(parts);
    return (
      <button
        type="button"
        onClick={() => onPick(parts)}
        title={isUsed ? `${path} · ${t('sources.pickUsed')}` : path}
        aria-pressed={isUsed}
        className={`inline-flex cursor-pointer items-center gap-1 rounded-md border px-0.5 font-mono text-xs ${
          isUsed ? 'border-green bg-green-soft font-semibold text-green-text' : 'border-transparent text-ink underline decoration-dotted underline-offset-2 hover:border-green hover:bg-green-soft'
        }`}
      >
        {text}
        {isUsed && <Check size={12} aria-hidden="true" />}
      </button>
    );
  };

  const node = (v: unknown, parts: PathPart[], indent: string, comma: string): ReactNode => {
    const inner = `${indent}  `;
    if (Array.isArray(v)) {
      if (v.length === 0) return <>{'[]'}{comma}</>;
      return (
        <>
          {'[\n'}
          {v.map((item, i) => (
            <span key={i}>
              {inner}
              {node(item, [...parts, i], inner, i < v.length - 1 ? ',' : '')}
              {'\n'}
            </span>
          ))}
          {indent}]{comma}
        </>
      );
    }
    if (v !== null && typeof v === 'object') {
      const entries = Object.entries(v);
      if (entries.length === 0) return <>{'{}'}{comma}</>;
      return (
        <>
          {'{\n'}
          {entries.map(([k, item], i) => (
            <span key={k}>
              {inner}
              <span className="text-muted">{JSON.stringify(k)}: </span>
              {node(item, [...parts, k], inner, i < entries.length - 1 ? ',' : '')}
              {'\n'}
            </span>
          ))}
          {indent}
          {'}'}
          {comma}
        </>
      );
    }
    return <>{leaf(v, parts)}{comma}</>;
  };

  return <pre className="m-0 max-h-96 overflow-auto rounded-xl bg-code p-3 text-xs leading-6">{node(value, [], '', '')}</pre>;
}
