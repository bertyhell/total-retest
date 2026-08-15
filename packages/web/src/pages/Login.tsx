import { useState, type FormEvent } from 'react';
import { api, setToken, type User } from '../api';
import { ErrorBanner } from '../components/ui';

export function LoginPage({ onAuthenticated }: { onAuthenticated: (token: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent): Promise<void> => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await api.post<{ token: string; user: User }>('/api/auth/login', {
        email,
        password,
      });
      setToken(response.token);
      onAuthenticated(response.token);
    } catch (caught) {
      setError(caught);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center px-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded bg-slate-900 text-sm font-semibold text-white">
            TR
          </span>
          <div>
            <h1 className="font-semibold text-slate-900">Total Retest</h1>
            <p className="text-xs text-slate-500">Record, replay, compare</p>
          </div>
        </div>

        <form onSubmit={submit} className="card space-y-4 p-6">
          {error !== null && <ErrorBanner error={error} />}
          <div>
            <label htmlFor="email" className="label">
              Email
            </label>
            <input
              id="email"
              type="email"
              className="input"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
              autoFocus
              // Password managers key off this; without it the browser
              // sometimes refuses to offer a saved credential.
              autoComplete="username"
            />
          </div>
          <div>
            <label htmlFor="password" className="label">
              Password
            </label>
            <input
              id="password"
              type="password"
              className="input"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
              autoComplete="current-password"
            />
          </div>
          <button type="submit" className="btn-primary w-full justify-center" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="mt-4 text-center text-xs text-slate-500">
          First boot? Use the ADMIN_EMAIL and ADMIN_PASSWORD from your .env
        </p>
      </div>
    </div>
  );
}
