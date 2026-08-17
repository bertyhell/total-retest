import { useState, type FormEvent } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AllowedOrigin, Flow, NotificationChannel } from '@total-retest/shared';
import { api, type RunSummary, type SessionSummary, type WebsiteView } from '../api';
import {
  Badge,
  ConfirmDeleteModal,
  EmptyState,
  ErrorBanner,
  PageHeader,
  Spinner,
  relativeTime,
} from '../components/ui';

type Tab = 'flows' | 'runs' | 'sessions' | 'whitelist' | 'notifications' | 'settings';

const DEFAULT_TAB: Tab = 'flows';

const TABS: { id: Tab; label: string }[] = [
  { id: 'flows', label: 'Flows' },
  { id: 'runs', label: 'Runs' },
  { id: 'sessions', label: 'Sessions' },
  { id: 'whitelist', label: 'Whitelist' },
  { id: 'notifications', label: 'Notifications' },
  { id: 'settings', label: 'Settings' },
];

function isTab(value: string | undefined): value is Tab {
  return TABS.some((entry) => entry.id === value);
}

export function WebsiteDetailPage() {
  const { websiteId, tab: tabParam } = useParams<{ websiteId: string; tab?: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data: website, error } = useQuery({
    queryKey: ['website', websiteId],
    queryFn: () => api.get<WebsiteView>(`/api/websites/${websiteId}`),
  });

  const startRun = useMutation({
    mutationFn: () => api.post<RunSummary>('/api/runs', { websiteId }),
    onSuccess: () => {
      navigate(`/websites/${websiteId}/runs`);
      void queryClient.invalidateQueries({ queryKey: ['runs', websiteId] });
    },
  });

  // The tab lives in the path, so name it there even when the visitor arrived
  // at the bare website URL. Correcting this before waiting on the fetch means
  // a mistyped tab never renders as the default under the wrong address.
  if (!isTab(tabParam)) {
    return <Navigate to={`/websites/${websiteId}/${DEFAULT_TAB}`} replace />;
  }
  const tab: Tab = tabParam;

  if (error) return <ErrorBanner error={error} />;
  if (!website) return <Spinner />;

  return (
    <div>
      <PageHeader
        title={website.name}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-xs">{website.baseUrl}</span>
            <span>·</span>
            <span className="font-mono text-xs text-slate-400">{website.projectKey}</span>
          </span>
        }
        actions={
          <button
            type="button"
            className="btn-primary"
            onClick={() => startRun.mutate()}
            disabled={startRun.isPending}
          >
            {startRun.isPending ? 'Queueing…' : 'Run tests'}
          </button>
        }
      />

      {startRun.error && (
        <div className="mb-4">
          <ErrorBanner error={startRun.error} />
        </div>
      )}

      <nav className="mb-6 flex gap-1 border-b border-slate-200">
        {TABS.map((entry) => (
          <Link
            key={entry.id}
            to={`/websites/${websiteId}/${entry.id}`}
            className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium transition-colors ${
              tab === entry.id
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-700'
            }`}
          >
            {entry.label}
          </Link>
        ))}
      </nav>

      {tab === 'flows' && <FlowsTab websiteId={websiteId!} />}
      {tab === 'runs' && <RunsTab websiteId={websiteId!} />}
      {tab === 'sessions' && <SessionsTab websiteId={websiteId!} />}
      {tab === 'whitelist' && <WhitelistTab website={website} />}
      {tab === 'notifications' && <NotificationsTab websiteId={websiteId!} />}
      {tab === 'settings' && <SettingsTab website={website} />}
    </div>
  );
}

function FlowsTab({ websiteId }: { websiteId: string }) {
  const queryClient = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ['flows', websiteId],
    queryFn: () => api.get<Flow[]>(`/api/websites/${websiteId}/flows`),
  });

  const setEnabled = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.patch(`/api/flows/${id}/enabled`, { enabled }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['flows', websiteId] }),
  });
  const accept = useMutation({
    mutationFn: (id: string) => api.patch(`/api/flows/${id}/enabled`, { enabled: true }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['flows', websiteId] }),
  });
  const deprecate = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      api.post(`/api/flows/${id}/deprecate`, { reason }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['flows', websiteId] }),
  });

  if (isLoading) return <Spinner />;
  if (!data || data.length === 0) {
    return (
      <EmptyState
        title="No flows yet"
        hint="Record a session on this site, then promote it from the Sessions tab. With an AI endpoint configured, novel sessions are proposed here automatically."
      />
    );
  }

  const suggested = data.filter((flow) => flow.status === 'suggested');
  const live = data.filter((flow) => flow.status === 'active' || flow.status === 'disabled');
  const retired = data.filter((flow) => flow.status === 'deprecated');

  return (
    <div className="space-y-8">
      {suggested.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">
            Suggested by AI triage
            <span className="ml-2 font-normal text-slate-500">
              — journeys that look new. Accept to start testing them.
            </span>
          </h2>
          <div className="card divide-y divide-slate-100">
            {suggested.map((flow) => (
              <div key={flow.id} className="flex items-start justify-between gap-4 p-4">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{flow.name}</p>
                  {flow.description && (
                    <p className="mt-0.5 text-sm text-slate-600">{flow.description}</p>
                  )}
                  <p className="mt-1 truncate font-mono text-xs text-slate-400">{flow.signature}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    className="btn-approve text-xs"
                    onClick={() => accept.mutate(flow.id)}
                  >
                    Accept
                  </button>
                  <button
                    type="button"
                    className="btn-secondary text-xs"
                    onClick={() =>
                      deprecate.mutate({ id: flow.id, reason: 'Rejected from the suggestion queue' })
                    }
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Flows</h2>
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">Name</th>
                <th className="th">Status</th>
                <th className="th">Journey</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {live.map((flow) => (
                <tr key={flow.id}>
                  <td className="td font-medium">
                    {flow.name}
                    {flow.aiGenerated && (
                      <span
                        className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] text-blue-700"
                        title="Name and description written by the model; editing clears this."
                      >
                        AI
                      </span>
                    )}
                  </td>
                  <td className="td">
                    <Badge status={flow.status} />
                  </td>
                  <td className="td max-w-md truncate font-mono text-xs text-slate-500">
                    {flow.signature}
                  </td>
                  <td className="td text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        className="btn-secondary text-xs"
                        onClick={() =>
                          setEnabled.mutate({ id: flow.id, enabled: flow.status !== 'active' })
                        }
                      >
                        {flow.status === 'active' ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="btn-deprecate text-xs"
                        title="This journey no longer exists in the app"
                        onClick={() => {
                          const reason = window.prompt(
                            `Deprecate "${flow.name}"?\n\nWhy is it gone? (optional)`,
                          );
                          if (reason !== null) deprecate.mutate({ id: flow.id, reason });
                        }}
                      >
                        Deprecate
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {retired.length > 0 && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-500">
            Deprecated
            <span className="ml-2 font-normal">
              — kept for history, excluded from every run.
            </span>
          </h2>
          <div className="card divide-y divide-slate-100">
            {retired.map((flow) => (
              <div key={flow.id} className="flex items-center justify-between gap-4 p-3 text-sm">
                <span className="text-slate-500 line-through">{flow.name}</span>
                <span className="text-xs text-slate-400">
                  {flow.deprecationReason || 'no reason given'} · {relativeTime(flow.deprecatedAt)}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function RunsTab({ websiteId }: { websiteId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['runs', websiteId],
    queryFn: () => api.get<RunSummary[]>(`/api/websites/${websiteId}/runs`),
    refetchInterval: (query) =>
      query.state.data?.some((run) => run.status === 'queued' || run.status === 'running')
        ? 2000
        : false,
  });

  if (isLoading) return <Spinner />;
  if (!data || data.length === 0) {
    return <EmptyState title="No runs yet" hint="Use “Run tests” to queue one." />;
  }

  return (
    <div className="card overflow-hidden">
      <table className="w-full">
        <thead className="bg-slate-50">
          <tr>
            <th className="th">When</th>
            <th className="th">Status</th>
            <th className="th">Results</th>
            <th className="th">Trigger</th>
            <th className="th" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.map((run) => (
            <tr key={run.id} className="hover:bg-slate-50">
              <td className="td">{relativeTime(run.queuedAt)}</td>
              <td className="td">
                <Badge status={run.status} />
              </td>
              <td className="td text-sm">
                <span className="text-pass">{run.passed} passed</span>
                {run.failed > 0 && <span className="ml-2 text-fail">{run.failed} failed</span>}
                {run.errored > 0 && <span className="ml-2 text-fail">{run.errored} errored</span>}
                {run.newBaselines > 0 && (
                  <span className="ml-2 text-info">{run.newBaselines} new</span>
                )}
              </td>
              <td className="td text-slate-500">{run.trigger}</td>
              <td className="td text-right">
                <Link to={`/runs/${run.id}`} className="btn-secondary text-xs">
                  Open
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SessionsTab({ websiteId }: { websiteId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['sessions', websiteId],
    queryFn: () => api.get<SessionSummary[]>(`/api/websites/${websiteId}/sessions`),
  });

  if (isLoading) return <Spinner />;
  if (!data || data.length === 0) {
    return (
      <EmptyState
        title="No sessions recorded"
        hint="Add the recorder snippet to your site and whitelist its origin, then click around."
      />
    );
  }

  return (
    <div className="card overflow-hidden">
      <table className="w-full">
        <thead className="bg-slate-50">
          <tr>
            <th className="th">Started</th>
            <th className="th">Status</th>
            <th className="th">Entry point</th>
            <th className="th">Captured</th>
            <th className="th" />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.map((session) => (
            <tr key={session.id} className="hover:bg-slate-50">
              <td className="td">{relativeTime(session.startedAt)}</td>
              <td className="td">
                <Badge status={session.status} />
                {session.triaged && (
                  <span className="ml-2 text-xs text-slate-400">promoted</span>
                )}
              </td>
              <td className="td max-w-xs truncate font-mono text-xs">{session.url ?? '—'}</td>
              <td className="td text-xs text-slate-500">
                {session.stepCount} steps · {session.networkCount} requests ·{' '}
                {session.rrwebEventCount} DOM events
              </td>
              <td className="td text-right">
                <Link to={`/sessions/${session.id}`} className="btn-secondary text-xs">
                  Inspect
                </Link>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The recording whitelist.
 *
 * Only origins listed here can store user flows. The "Test" button runs the
 * real server-side check rather than re-implementing the comparison in the
 * browser, so what it shows cannot drift from what ingest actually does.
 */
function WhitelistTab({ website }: { website: WebsiteView }) {
  const queryClient = useQueryClient();
  const [origin, setOrigin] = useState('');
  const [testResult, setTestResult] = useState<{ normalized: string | null; allowed: boolean } | null>(
    null,
  );
  const [snippetCopied, setSnippetCopied] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['origins', website.id],
    queryFn: () => api.get<AllowedOrigin[]>(`/api/websites/${website.id}/origins`),
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['origins', website.id] });
  };

  const add = useMutation({
    mutationFn: () => api.post(`/api/websites/${website.id}/origins`, { origin }),
    onSuccess: () => {
      setOrigin('');
      invalidate();
    },
  });
  const toggle = useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      api.patch(`/api/websites/${website.id}/origins/${id}`, { enabled }),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/api/websites/${website.id}/origins/${id}`),
    onSuccess: invalidate,
  });
  const test = useMutation({
    mutationFn: (value: string) =>
      api.post<{ normalized: string | null; allowed: boolean }>(
        `/api/websites/${website.id}/origins/test`,
        { origin: value },
      ),
    onSuccess: setTestResult,
  });

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    add.mutate();
  };

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        <p className="font-medium">Only whitelisted origins can record.</p>
        <p className="mt-1 text-slate-600">
          Enforced three ways: the browser is refused a CORS header, the server re-checks every
          ingest request, and the recorder disables itself if its handshake comes back negative.
          Wildcards match exactly one subdomain — <code>https://*.example.com</code> covers{' '}
          <code>app.example.com</code> but not <code>a.b.example.com</code>.
        </p>
      </div>

      <form onSubmit={submit} className="card space-y-3 p-4">
        {add.error && <ErrorBanner error={add.error} />}
        <label htmlFor="origin" className="label">
          Add an origin
        </label>
        <div className="flex gap-2">
          <input
            id="origin"
            className="input"
            placeholder="http://localhost:5173 or https://*.example.com"
            value={origin}
            onChange={(event) => {
              setOrigin(event.target.value);
              setTestResult(null);
            }}
            required
          />
          <button type="submit" className="btn-primary" disabled={add.isPending}>
            Add
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={!origin || test.isPending}
            onClick={() => test.mutate(origin)}
          >
            Test
          </button>
        </div>
        {testResult && (
          <p className={`text-sm ${testResult.allowed ? 'text-pass' : 'text-fail'}`}>
            {testResult.allowed
              ? `Allowed — normalises to ${testResult.normalized}`
              : testResult.normalized
                ? `Not allowed. It normalises to ${testResult.normalized}, which is not on the list.`
                : 'That is not a usable origin.'}
          </p>
        )}
      </form>

      {isLoading ? (
        <Spinner />
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">Origin</th>
                <th className="th">Kind</th>
                <th className="th">State</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data ?? []).map((entry) => (
                <tr key={entry.id}>
                  <td className="td font-mono text-xs">{entry.origin}</td>
                  <td className="td text-slate-500">{entry.wildcard ? 'wildcard' : 'exact'}</td>
                  <td className="td">
                    {entry.enabled ? <Badge status="active" /> : <Badge status="disabled" />}
                  </td>
                  <td className="td text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        className="btn-secondary text-xs"
                        onClick={() => toggle.mutate({ id: entry.id, enabled: !entry.enabled })}
                      >
                        {entry.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary text-xs"
                        onClick={() => remove.mutate(entry.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {data?.length === 0 && (
                <tr>
                  <td className="td text-slate-500" colSpan={4}>
                    Nothing whitelisted — no site can record against this project yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <div className="card p-4">
        <h3 className="text-sm font-semibold">Recorder snippet</h3>
        <p className="mt-1 text-sm text-slate-600">
          Load it synchronously and as early as possible — it must patch <code>fetch</code> before
          your app does anything with it.
        </p>
        <div className="relative mt-3">
          <pre className="overflow-x-auto rounded bg-slate-900 p-3 pr-20 text-xs text-slate-100">
            {`<script src="${window.location.origin}/recorder.js"\n        data-project-key="${website.projectKey}"></script>`}
          </pre>
          <button
            type="button"
            className="btn-secondary absolute right-2 top-2 text-xs"
            onClick={() => {
              const snippet = `<script src="${window.location.origin}/recorder.js"\n        data-project-key="${website.projectKey}"></script>`;
              void navigator.clipboard.writeText(snippet).then(() => {
                setSnippetCopied(true);
                setTimeout(() => setSnippetCopied(false), 2000);
              });
            }}
          >
            {snippetCopied ? 'Copied!' : 'Copy'}
          </button>
        </div>
      </div>
    </div>
  );
}

function NotificationsTab({ websiteId }: { websiteId: string }) {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['channels', websiteId],
    queryFn: () => api.get<NotificationChannel[]>(`/api/websites/${websiteId}/notification-channels`),
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['channels', websiteId] });
  };

  const create = useMutation({
    mutationFn: () =>
      api.post(`/api/websites/${websiteId}/notification-channels`, {
        websiteId,
        name,
        url,
        events: ['run_failed'],
      }),
    onSuccess: () => {
      setName('');
      setUrl('');
      invalidate();
    },
  });
  const sendTest = useMutation({
    mutationFn: (id: string) => api.post(`/api/notification-channels/${id}/test`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/api/notification-channels/${id}`),
    onSuccess: invalidate,
  });

  return (
    <div className="space-y-6">
      <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
        <p className="font-medium">Delivery goes through Apprise.</p>
        <p className="mt-1 text-slate-600">
          One URL per channel decides where it goes:{' '}
          <code>slack://TokenA/TokenB/TokenC</code>,{' '}
          <code>mailto://user:pass@smtp.example.com?to=team@example.com</code>, or{' '}
          <code>json://example.com/hooks/retest</code> for a plain webhook.{' '}
          <a
            className="underline"
            href="https://github.com/caronc/apprise/wiki"
            target="_blank"
            rel="noreferrer"
          >
            All supported services
          </a>
          . The URL is encrypted at rest and only ever shown redacted.
        </p>
      </div>

      <form
        className="card space-y-3 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate();
        }}
      >
        {create.error && <ErrorBanner error={create.error} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="channel-name" className="label">
              Name
            </label>
            <input
              id="channel-name"
              className="input"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="#frontend-alerts"
              required
            />
          </div>
          <div>
            <label htmlFor="channel-url" className="label">
              Apprise URL
            </label>
            <input
              id="channel-url"
              className="input font-mono text-xs"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="slack://TokenA/TokenB/TokenC"
              required
            />
          </div>
        </div>
        <button type="submit" className="btn-primary" disabled={create.isPending}>
          Add channel
        </button>
      </form>

      {isLoading ? (
        <Spinner />
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">Name</th>
                <th className="th">Destination</th>
                <th className="th">Fires on</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(data ?? []).map((channel) => (
                <tr key={channel.id}>
                  <td className="td font-medium">{channel.name}</td>
                  <td className="td font-mono text-xs text-slate-500">{channel.urlPreview}</td>
                  <td className="td text-xs text-slate-500">{channel.events.join(', ')}</td>
                  <td className="td text-right">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        className="btn-secondary text-xs"
                        disabled={sendTest.isPending}
                        onClick={() => sendTest.mutate(channel.id)}
                      >
                        {sendTest.isPending ? 'Sending…' : 'Send test'}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary text-xs"
                        onClick={() => remove.mutate(channel.id)}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {data?.length === 0 && (
                <tr>
                  <td className="td text-slate-500" colSpan={4}>
                    No channels — failing runs will not notify anyone.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {sendTest.error && <ErrorBanner error={sendTest.error} />}
      {sendTest.isSuccess && (
        <p className="text-sm text-pass">Test notification sent — check the destination.</p>
      )}
    </div>
  );
}

function SettingsTab({ website }: { website: WebsiteView }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const remove = useMutation({
    mutationFn: () => api.delete(`/api/websites/${website.id}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['websites'] });
      navigate('/websites');
    },
  });

  return (
    <div className="space-y-6">
      <section className="card border-red-200 p-5">
        <h2 className="text-sm font-semibold text-red-800">Danger zone</h2>
        <p className="mt-1 text-sm text-slate-600">
          Deleting this website permanently removes it along with its flows, runs, sessions and
          whitelist. This cannot be undone.
        </p>
        <button
          type="button"
          className="btn-deprecate mt-4"
          onClick={() => setShowDeleteConfirm(true)}
        >
          Delete website
        </button>
      </section>

      {showDeleteConfirm && (
        <ConfirmDeleteModal
          title={`Delete "${website.name}"?`}
          body={
            <p>
              This permanently deletes the website along with its flows, runs, sessions and
              whitelist. This cannot be undone.
            </p>
          }
          confirmName={website.name}
          pending={remove.isPending}
          error={remove.error ?? undefined}
          onConfirm={() => remove.mutate()}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}
    </div>
  );
}
