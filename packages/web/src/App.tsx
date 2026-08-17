import { useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, getToken, setToken, type User } from './api';
import { Spinner } from './components/ui';
import { LoginPage } from './pages/Login';
import { WebsitesPage } from './pages/Websites';
import { WebsiteDetailPage } from './pages/WebsiteDetail';
import { SessionDetailPage } from './pages/SessionDetail';
import { RunDetailPage } from './pages/RunDetail';
import { ResultDetailPage } from './pages/ResultDetail';

export function App() {
  const [token, setTokenState] = useState<string | null>(getToken());
  const location = useLocation();

  // The api client clears the token on any 401, so poll it to notice an
  // expiry that happened during a background query rather than leaving the
  // user on a page where nothing loads.
  useEffect(() => {
    const timer = setInterval(() => setTokenState(getToken()), 1000);
    return () => clearInterval(timer);
  }, []);

  const { data: user, isLoading } = useQuery({
    queryKey: ['me', token],
    queryFn: () => api.get<User>('/api/auth/me'),
    enabled: Boolean(token),
  });

  if (!token) {
    return <LoginPage onAuthenticated={(next) => setTokenState(next)} />;
  }
  if (isLoading) return <Spinner label="Signing in…" />;

  const signOut = (): void => {
    setToken(null);
    setTokenState(null);
  };

  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-6 py-3">
          <Link to="/websites" className="flex items-center gap-2 font-semibold text-slate-900">
            <span className="grid h-7 w-7 place-items-center rounded bg-slate-900 text-xs text-white">
              TR
            </span>
            Total Retest
          </Link>
          <div className="flex items-center gap-4 text-sm">
            <span className="text-slate-500">{user?.email}</span>
            <button type="button" onClick={signOut} className="btn-secondary">
              Sign out
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-6 py-8" key={location.pathname}>
        {/*
          Every screen and every tab within one is addressable, so any of them
          can be linked, bookmarked or reopened. Detail screens accept their
          bare path too and redirect to the default tab, which keeps the
          address bar canonical — whatever is on screen is what a copied URL
          reopens.
        */}
        <Routes>
          <Route path="/" element={<Navigate to="/websites" replace />} />
          <Route path="/websites" element={<WebsitesPage />} />
          <Route path="/websites/:websiteId" element={<WebsiteDetailPage />} />
          <Route path="/websites/:websiteId/:tab" element={<WebsiteDetailPage />} />
          <Route path="/sessions/:sessionId" element={<SessionDetailPage />} />
          <Route path="/sessions/:sessionId/:tab" element={<SessionDetailPage />} />
          <Route path="/runs/:runId" element={<RunDetailPage />} />
          <Route path="/results/:resultId" element={<ResultDetailPage />} />
          <Route path="*" element={<Navigate to="/websites" replace />} />
        </Routes>
      </main>
    </div>
  );
}
