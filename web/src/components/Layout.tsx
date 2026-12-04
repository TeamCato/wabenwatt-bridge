import { Activity, Cable, LayoutGrid, ScrollText, Settings } from 'lucide-react';
import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { useI18n } from '../i18n/index.tsx';
import { api, queryClient } from '../lib/api.ts';
import { MadeByTeamCato } from './MadeByTeamCato.tsx';
import { Logo } from './ui.tsx';

const ITEMS = [
  { to: '/', key: 'overview', Icon: LayoutGrid, end: true },
  { to: '/devices', key: 'devices', Icon: Activity, end: false },
  { to: '/sources', key: 'sources', Icon: Cable, end: false },
  { to: '/log', key: 'log', Icon: ScrollText, end: false },
  { to: '/settings', key: 'settings', Icon: Settings, end: false },
] as const;

export function Layout({ version, children }: { version: string; children: ReactNode }) {
  const { t } = useI18n();
  const logout = async () => {
    await api.logout();
    queryClient.clear();
    window.location.href = '/';
  };
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm no-underline ${isActive ? 'bg-green-soft font-semibold text-ink' : 'text-muted hover:bg-gray-soft'}`;
  return (
    <div className="flex min-h-screen bg-paper text-ink">
      <nav aria-label={t('nav.main')} className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col gap-1 overflow-y-auto border-r border-line px-4 py-6 md:flex">
        <div className="flex items-center gap-2.5 px-2 pb-5">
          <Logo size={36} />
          <div className="flex flex-col">
            <span className="text-[15px] font-bold">wabenwatt</span>
            <span className="text-xs text-muted">bridge {version}</span>
          </div>
        </div>
        {ITEMS.map(({ to, key, Icon, end }) => (
          <NavLink key={to} to={to} end={end} className={link}>
            <Icon size={18} aria-hidden="true" />
            {t(`nav.${key}`)}
          </NavLink>
        ))}
        <button type="button" onClick={logout} className="mt-auto min-h-11 rounded-xl px-3 text-left text-sm text-muted hover:bg-gray-soft">
          {t('nav.logout')}
        </button>
        <MadeByTeamCato className="px-3 pt-2" />
      </nav>
      <main className="mx-auto flex w-full min-w-0 max-w-6xl flex-col gap-6 px-4 pb-24 pt-6 md:px-10 md:pb-10 md:pt-8">
        {children}
        <footer className="mt-auto flex justify-center pt-4 md:hidden">
          <MadeByTeamCato />
        </footer>
      </main>
      <nav aria-label={t('nav.main')} className="fixed inset-x-0 bottom-0 grid grid-cols-5 border-t border-line bg-card md:hidden">
        {ITEMS.map(({ to, key, Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) => `flex min-h-14 flex-col items-center justify-center gap-0.5 text-[11px] no-underline ${isActive ? 'font-semibold text-ink' : 'text-muted'}`}
          >
            <Icon size={18} aria-hidden="true" />
            {t(`nav.${key}`)}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
