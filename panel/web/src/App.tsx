import { useCallback, useEffect, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { get, onUnauthorized, post, setCsrf } from './lib/api';
import { Layout } from './components/Layout';
import { LogoMark, Spinner } from './components/ui';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import UsersPage from './pages/Users';
import SessionsPage from './pages/Sessions';
import DevicesPage from './pages/Devices';
import ServersPage from './pages/Servers';
import AuditPage from './pages/Audit';
import SettingsPage from './pages/Settings';
import WebsitePage from './pages/Website';

export interface Me {
  username: string;
  csrf: string;
  totpEnabled: boolean;
}

export default function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      const m = await get<Me>('/auth/me');
      setCsrf(m.csrf);
      setMe(m);
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    void load();
    const off = onUnauthorized(() => setMe(null));
    return () => {
      off();
    };
  }, [load]);

  const logout = async () => {
    await post('/auth/logout').catch(() => undefined);
    setMe(null);
  };

  if (me === undefined) {
    return (
      <div className="grid h-full place-items-center">
        <div className="flex flex-col items-center gap-4">
          <LogoMark className="h-14 w-14 animate-pulse" />
          <Spinner />
        </div>
      </div>
    );
  }

  if (!me) {
    return (
      <Login
        onLogin={(m) => {
          setCsrf(m.csrf);
          setMe(m);
        }}
      />
    );
  }

  return (
    <Layout user={me.username} onLogout={logout}>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/users" element={<UsersPage />} />
        <Route path="/sessions" element={<SessionsPage />} />
        <Route path="/devices" element={<DevicesPage />} />
        <Route path="/servers" element={<ServersPage />} />
        <Route path="/website" element={<WebsitePage />} />
        <Route path="/audit" element={<AuditPage />} />
        <Route path="/settings" element={<SettingsPage me={me} onChange={load} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
