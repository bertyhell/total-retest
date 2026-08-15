import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, type Flow, type SessionDetail } from '../api';
import { Badge, ErrorBanner, PageHeader, Spinner } from '../components/ui';

/**
 * A recorded session: what happened, and what it would replay as.
 *
 * Two views of the same recording, from the two parallel streams the recorder
 * produces. The timeline shows the *semantic* steps that drive replay; the
 * player shows the rrweb DOM stream, which exists only so a human can watch
 * what the user actually did. Neither is derived from the other — rrweb's node
 * ids cannot drive Playwright, and a list of clicks cannot be played back as
 * video.
 */
export function SessionDetailPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const [tab, setTab] = useState<'timeline' | 'player'>('timeline');
  const [flowName, setFlowName] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['session', sessionId],
    queryFn: () => api.get<SessionDetail>(`/api/sessions/${sessionId}`),
  });

  const promote = useMutation({
    mutationFn: () =>
      api.post<Flow>(`/api/websites/${data!.websiteId}/flows`, {
        sessionId,
        name: flowName || undefined,
      }),
    onSuccess: () => navigate(`/websites/${data!.websiteId}`),
  });

  if (isLoading) return <Spinner />;
  if (error) return <ErrorBanner error={error} />;
  if (!data) return null;

  // One ordered list, so a click and the request it triggered sit next to
  // each other — which is how you actually read a session.
  const timeline = [
    ...data.steps.map((step) => ({ kind: 'step' as const, at: step.tsOffsetMs, step })),
    ...data.network.map((call) => ({ kind: 'network' as const, at: call.tsOffsetMs, call })),
  ].sort((a, b) => a.at - b.at);

  return (
    <div>
      <PageHeader
        title={data.label ?? 'Recorded session'}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge status={data.status} />
            <span>·</span>
            <span className="font-mono text-xs">{data.environment?.url}</span>
            <span>·</span>
            <span>
              {data.environment?.viewportWidth}×{data.environment?.viewportHeight}
            </span>
            <span>·</span>
            <Link to={`/websites/${data.websiteId}`} className="underline hover:text-slate-700">
              back to website
            </Link>
          </span>
        }
        actions={
          !data.triaged && (
            <div className="flex items-center gap-2">
              <input
                className="input w-56"
                placeholder="Flow name (optional)"
                value={flowName}
                onChange={(event) => setFlowName(event.target.value)}
              />
              <button
                type="button"
                className="btn-primary"
                disabled={promote.isPending}
                onClick={() => promote.mutate()}
              >
                Promote to flow
              </button>
            </div>
          )
        }
      />

      {promote.error && (
        <div className="mb-4">
          <ErrorBanner error={promote.error} />
        </div>
      )}

      <div className="mb-4 inline-flex rounded-md border border-slate-300 bg-white p-0.5">
        {(['timeline', 'player'] as const).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded px-3 py-1 text-xs font-medium capitalize transition-colors ${
              tab === id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {id === 'player' ? 'Watch playback' : 'Timeline'}
          </button>
        ))}
      </div>

      {tab === 'timeline' ? (
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="th w-20">Time</th>
                <th className="th w-28">What</th>
                <th className="th">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {timeline.map((entry, index) => (
                <tr key={index} className={entry.kind === 'network' ? 'bg-slate-50/60' : ''}>
                  <td className="td font-mono text-xs text-slate-400">
                    {(entry.at / 1000).toFixed(1)}s
                  </td>
                  <td className="td">
                    {entry.kind === 'step' ? (
                      <span className="font-mono text-xs font-medium">{entry.step.type}</span>
                    ) : (
                      <span className="font-mono text-xs text-slate-500">
                        {entry.call.method}
                      </span>
                    )}
                  </td>
                  <td className="td">
                    {entry.kind === 'step' ? (
                      <StepDetail step={entry.step} />
                    ) : (
                      <span className="flex items-center gap-2 font-mono text-xs">
                        <span
                          className={
                            entry.call.failed || entry.call.status >= 400
                              ? 'text-fail'
                              : 'text-slate-400'
                          }
                        >
                          {entry.call.failed ? 'failed' : entry.call.status}
                        </span>
                        <span className="truncate text-slate-600">{entry.call.url}</span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <RrwebPlayer sessionId={sessionId!} />
      )}
    </div>
  );
}

function StepDetail({ step }: { step: SessionDetail['steps'][number] }) {
  const target = step.target as
    | { accessibleName?: string; text?: string; testId?: string; tagName?: string }
    | null;
  const label =
    target?.accessibleName ?? target?.text ?? target?.testId ?? target?.tagName ?? null;
  const masked = (step.meta as { masked?: boolean })?.masked === true;

  return (
    <span className="text-sm">
      {label && <span className="font-medium">{label}</span>}
      {step.value && (
        <span className="ml-2 font-mono text-xs text-slate-500">"{step.value}"</span>
      )}
      {masked && (
        <span
          className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] text-slate-600"
          title="This value was masked at record time and never left the browser. Replay types a placeholder; the response is stubbed from the recording, so the flow still works."
        >
          masked
        </span>
      )}
    </span>
  );
}

/**
 * rrweb playback.
 *
 * The player is imported lazily and its stream fetched only when this tab is
 * opened: the DOM stream is one to two orders of magnitude larger than
 * everything else about a session, and most visits never want it.
 */
function RrwebPlayer({ sessionId }: { sessionId: string }) {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');

  useEffect(() => {
    let disposed = false;

    void (async () => {
      try {
        const [{ default: Player }, payload] = await Promise.all([
          import('rrweb-player'),
          api.get<{ events: unknown[] }>(`/api/sessions/${sessionId}/rrweb`),
        ]);
        if (disposed || !container.current) return;

        // Playback needs a full snapshot plus at least one mutation to have
        // anything to show.
        if (payload.events.length < 2) {
          setStatus('empty');
          return;
        }

        container.current.innerHTML = '';
        new Player({
          target: container.current,
          props: {
            events: payload.events as never,
            width: container.current.clientWidth,
            height: Math.round(container.current.clientWidth * 0.62),
            autoPlay: false,
            showController: true,
          },
        });
        setStatus('ready');
      } catch {
        if (!disposed) setStatus('error');
      }
    })();

    return () => {
      disposed = true;
    };
  }, [sessionId]);

  return (
    <div className="card p-4">
      {status === 'loading' && <Spinner label="Loading playback…" />}
      {status === 'empty' && (
        <p className="p-4 text-sm text-slate-500">
          This session has no DOM recording to play back.
        </p>
      )}
      {status === 'error' && (
        <p className="p-4 text-sm text-fail">Could not load the playback stream.</p>
      )}
      <div ref={container} className={status === 'ready' ? '' : 'hidden'} />
    </div>
  );
}
