import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router';
import { Layout } from './components/Layout.tsx';
import { I18nProvider } from './i18n/index.tsx';
import { api, queryClient, useStatus } from './lib/api.ts';
import { AddDevicePage } from './pages/AddDevicePage.tsx';
import { DevicePage } from './pages/DevicePage.tsx';
import { DevicesPage } from './pages/DevicesPage.tsx';
import { FirstRunPage, LoginPage } from './pages/AuthPages.tsx';
import { LogPage } from './pages/LogPage.tsx';
import { OverviewPage } from './pages/OverviewPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { SetupPage } from './pages/SetupPage.tsx';
import { NewSourcePage, SourcePage, SourcesPage } from './pages/SourcesPages.tsx';
import './index.css';

function Authed() {
  const status = useStatus();
  const location = useLocation();
  if (!status.data) return null;
  const { data } = status;
  // The assistants (first run, add a device) take the whole screen.
  const inAssistant = ['/setup', '/add'].some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`));
  return (
    <I18nProvider locale={data.language}>
      {inAssistant ? (
        <Routes>
          <Route path="/setup/:step" element={<SetupPage status={data} />} />
          <Route path="/add" element={<AddDevicePage status={data} />} />
          <Route path="/add/:id/:step" element={<AddDevicePage status={data} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      ) : (
        <Layout version={data.version}>
          <Routes>
            <Route path="/" element={<OverviewPage status={data} />} />
            <Route path="/devices" element={<DevicesPage status={data} />} />
            <Route path="/devices/:id" element={<DevicePage status={data} />} />
            <Route path="/sources" element={<SourcesPage status={data} />} />
            <Route path="/sources/new/:driver" element={<NewSourcePage />} />
            <Route path="/sources/:id" element={<SourcePage status={data} />} />
            <Route path="/log" element={<LogPage status={data} />} />
            <Route path="/settings" element={<SettingsPage status={data} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Layout>
      )}
    </I18nProvider>
  );
}

function App() {
  const meta = useQuery({ queryKey: ['meta'], queryFn: api.meta });
  useEffect(() => {
    const onUnauthorized = () => void queryClient.invalidateQueries({ queryKey: ['meta'] });
    window.addEventListener('wbb:unauthorized', onUnauthorized);
    return () => window.removeEventListener('wbb:unauthorized', onUnauthorized);
  }, []);
  if (!meta.data) return null;
  const locale = meta.data.language;
  if (!meta.data.passwordSet) return <FirstRunPage initialLocale={locale} />;
  if (!meta.data.authenticated) return <I18nProvider locale={locale}><LoginPage /></I18nProvider>;
  return <Authed />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
