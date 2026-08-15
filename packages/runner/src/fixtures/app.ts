import { createServer, type Server } from 'node:http';

/**
 * A miniature application to replay against.
 *
 * Deliberately exercises the things that actually break replays: a form whose
 * submission depends on a backend response, a value that changes on every load
 * (so determinism can be observed working), and a variant that differs only
 * visually (so a diff can be observed failing).
 */

export interface FixtureOptions {
  /** Shifts the heading, to prove a visual change is detected. */
  variant?: 'baseline' | 'changed';
  /** Renders a live clock and a random id, to prove they are neutralised. */
  showNondeterminism?: boolean;
}

export function fixtureHtml(options: FixtureOptions = {}): string {
  const headingMargin = options.variant === 'changed' ? '48px' : '8px';
  const nondeterminism = options.showNondeterminism
    ? `<p id="clock"></p><p id="rand"></p>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Fixture app</title>
<style>
  body { font-family: -apple-system, system-ui, sans-serif; margin: 0; padding: 24px;
         background: #fff; color: #111; }
  h1 { margin: ${headingMargin} 0; font-size: 24px; }
  input, button { display: block; font-size: 16px; padding: 8px; margin: 8px 0; width: 260px; }
  #welcome { font-size: 18px; }
</style>
</head>
<body>
  <h1>Sign in</h1>
  <form id="login">
    <label for="email">Email address</label>
    <input id="email" name="email" type="email" placeholder="you@example.com">
    <label for="password">Password</label>
    <input id="password" name="password" type="password">
    <button type="submit" data-testid="login-submit">Sign in</button>
  </form>
  <div id="welcome"></div>
  ${nondeterminism}
<script>
  document.getElementById('login').addEventListener('submit', async (event) => {
    event.preventDefault();
    const response = await fetch('/api/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: document.getElementById('email').value }),
    });
    const data = await response.json();
    document.getElementById('welcome').textContent = 'Welcome, ' + data.name;
  });
  if (document.getElementById('clock')) {
    document.getElementById('clock').textContent = 'Now: ' + new Date().toISOString();
    document.getElementById('rand').textContent = 'Id: ' + Math.random().toFixed(9);
  }
</script>
</body>
</html>`;
}

/** Serve the fixture, plus a real /api/login that replay should never reach. */
export async function startFixtureServer(options: FixtureOptions = {}): Promise<{
  url: string;
  server: Server;
  /** Requests that got past the stubs — should stay empty during a replay. */
  liveApiCalls: string[];
}> {
  const liveApiCalls: string[] = [];

  const server = createServer((request, response) => {
    if (request.url?.startsWith('/api/')) {
      liveApiCalls.push(`${request.method} ${request.url}`);
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify({ name: 'LIVE BACKEND' }));
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    response.end(fixtureHtml(options));
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return { url: `http://127.0.0.1:${port}`, server, liveApiCalls };
}
