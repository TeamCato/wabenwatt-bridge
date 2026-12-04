import { createContext, useContext, type ReactNode } from 'react';
import type { LocalizedText, Locale } from '../../../src/shared.ts';
import { de } from './de.ts';
import { en, type Dict } from './en.ts';

const DICTS: Record<Locale, Dict> = { de, en };

export type Translate = (key: string, values?: Record<string, string | number>) => string;

interface I18n {
  locale: Locale;
  t: Translate;
  l: (text: LocalizedText) => string;
}

const I18nContext = createContext<I18n | null>(null);

export function makeT(locale: Locale): Translate {
  return (key, values) => {
    let node: unknown = DICTS[locale];
    for (const part of key.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
    const text = typeof node === 'string' ? node : key;
    return values ? text.replace(/\{(\w+)\}/g, (_, name: string) => String(values[name] ?? `{${name}}`)) : text;
  };
}

export function I18nProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const value: I18n = { locale, t: makeT(locale), l: (text) => text[locale] };
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('I18nProvider missing');
  return ctx;
}
