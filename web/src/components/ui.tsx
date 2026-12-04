import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react';
import { Link } from 'react-router';

// Small shadcn-style primitives in Wabenwatt colours.

type Variant = 'primary' | 'dark' | 'outline' | 'ghost' | 'danger';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-green text-[#111827] hover:bg-green-hover',
  dark: 'bg-ink text-paper hover:opacity-90',
  outline: 'border border-line bg-card text-ink hover:border-line-strong',
  ghost: 'text-ink hover:bg-gray-soft',
  danger: 'border border-line bg-card text-red-text hover:border-red-text',
};

const BASE = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-50';

export function Button({ variant = 'outline', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return <button type="button" className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />;
}

export function LinkButton({ to, variant = 'outline', children, className = '' }: { to: string; variant?: Variant; children: ReactNode; className?: string }) {
  return (
    <Link to={to} className={`${BASE} no-underline ${VARIANTS[variant]} ${className}`}>
      {children}
    </Link>
  );
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-2xl border border-line bg-card p-5 ${className}`}>{children}</div>;
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={`min-h-11 w-full rounded-xl border border-line-strong bg-card px-3 text-sm text-ink outline-none focus:border-green focus:ring-2 focus:ring-green/40 ${props.className ?? ''}`} />;
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} className={`min-h-11 w-full rounded-xl border border-line-strong bg-card px-3 text-sm text-ink outline-none focus:border-green focus:ring-2 focus:ring-green/40 ${props.className ?? ''}`} />;
}

export function Field({ id, label, hint, children }: { id: string; label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">{label}</label>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </div>
  );
}

export function Checkbox({ id, label, checked, onChange }: { id: string; label: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-5 accent-[#82c67c]" />
      {label}
    </label>
  );
}

type Tone = 'info' | 'ok' | 'warn' | 'error';
const TONES: Record<Tone, string> = {
  info: 'bg-blue-soft text-blue-text',
  ok: 'bg-green-soft text-green-text',
  warn: 'bg-honey-soft text-honey-text border border-honey-line',
  error: 'bg-red-soft text-red-text',
};

export function Alert({ tone, children, className = '' }: { tone: Tone; children: ReactNode; className?: string }) {
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-xl px-4 py-3 text-sm ${TONES[tone]} ${className}`}>{children}</div>;
}

export function PageHeader({ title, text, actions }: { title: string; text?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 text-2xl font-bold">{title}</h1>
        {text && <p className="m-0 text-[15px] text-muted">{text}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 28 28" aria-hidden="true">
      <polygon points="14,2 25,8 25,20 14,26 3,20 3,8" fill="#de911d" />
      <polygon points="14,8 19,11 19,17 14,20 9,17 9,11" fill="var(--color-paper)" />
    </svg>
  );
}
