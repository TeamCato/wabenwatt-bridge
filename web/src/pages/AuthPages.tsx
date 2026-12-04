import { useState, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { Locale } from '../../../src/shared.ts';
import { MadeByTeamCato } from '../components/MadeByTeamCato.tsx';
import { SetupProgress } from '../components/SetupProgress.tsx';
import { Alert, Button, Field, Input, Logo, Select } from '../components/ui.tsx';
import { I18nProvider, useI18n } from '../i18n/index.tsx';
import { api, queryClient } from '../lib/api.ts';
import { errorText } from '../lib/format.ts';

function Shell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-screen justify-center bg-paper px-4 py-8 text-ink md:py-14">
      <main className="flex w-full max-w-xl flex-col gap-6">
        <div className="flex items-center gap-2.5">
          <Logo />
          <span className="text-[15px] font-bold">{t('app.name')}</span>
        </div>
        {children}
        <footer className="mt-auto flex justify-center pt-6">
          <MadeByTeamCato />
        </footer>
      </main>
    </div>
  );
}

const MIN = 8;

// Setup step 1: welcome, password, language. Switching the language here
// re-renders the page in it before anything is saved.
export function FirstRunPage({ initialLocale }: { initialLocale: Locale }) {
  const [locale, setLocale] = useState(initialLocale);
  return (
    <I18nProvider locale={locale}>
      <FirstRunForm locale={locale} setLocale={setLocale} />
    </I18nProvider>
  );
}

function FirstRunForm({ locale, setLocale }: { locale: Locale; setLocale: (l: Locale) => void }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (password.length < MIN) return setError(t('setup.passwordShort'));
    if (password !== repeat) return setError(t('setup.passwordMismatch'));
    setBusy(true);
    try {
      await api.setPassword(password, locale);
      await queryClient.invalidateQueries({ queryKey: ['meta'] });
      navigate('/setup/devices');
    } catch (e) {
      setError(errorText(e, t));
      setBusy(false);
    }
  };

  return (
    <Shell>
      <SetupProgress current={0} />
      <header className="flex flex-col gap-1.5">
        <h1 className="m-0 text-2xl font-bold">{t('setup.welcomeTitle')}</h1>
        <p className="m-0 text-[15px] text-muted">{t('setup.welcomeText')}</p>
      </header>
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5">
        <Field id="lang" label={t('setup.language')}>
          <Select id="lang" value={locale} onChange={(e) => setLocale(e.target.value as Locale)}>
            <option value="de">Deutsch</option>
            <option value="en">English</option>
          </Select>
        </Field>
        <Field id="pw" label={t('setup.passwordLabel')} hint={t('setup.passwordHint')}>
          <Input id="pw" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <Field id="pw2" label={t('setup.passwordRepeat')}>
          <Input id="pw2" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" variant="dark" disabled={busy} className="self-end">
          {t('setup.start')}
        </Button>
      </form>
    </Shell>
  );
}

export function LoginPage() {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      await queryClient.invalidateQueries();
    } catch (e) {
      const code = (e as { code?: string }).code;
      setError(code === 'wrong_password' ? t('auth.wrong') : code === 'rate_limited' ? t('auth.tooMany') : errorText(e, t));
      setBusy(false);
    }
  };

  return (
    <Shell>
      <form onSubmit={submit} className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-5">
        <h1 className="m-0 text-xl font-bold">{t('auth.loginTitle')}</h1>
        <Field id="pw" label={t('auth.password')}>
          <Input id="pw" type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        {error && <Alert tone="error">{error}</Alert>}
        <Button type="submit" variant="primary" disabled={busy || password === ''} className="self-end">
          {t('auth.login')}
        </Button>
      </form>
    </Shell>
  );
}
