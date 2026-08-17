import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { api, type Flow, type SessionDetail } from '../api';
import { Badge, ErrorBanner, PageHeader, Spinner } from '../components/ui';

type Tab = 'timeline' | 'player';

const DEFAULT_TAB: Tab = 'timeline';

const TABS: { id: Tab; label: string }[] = [
  { id: 'timeline', label: 'Timeline' },
  { id: 'player', label: 'Watch playback' },
];

function isTab(value: string | undefined): value is Tab {
  return TABS.some((entry) => entry.id === value);
}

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
  const { sessionId, tab: tabParam } = useParams<{ sessionId: string; tab?: string }>();
  const navigate = useNavigate();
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
    onSuccess: () => navigate(`/websites/${data!.websiteId}/flows`),
  });

  if (!isTab(tabParam)) {
    return <Navigate to={`/sessions/${sessionId}/${DEFAULT_TAB}`} replace />;
  }
  const tab: Tab = tabParam;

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

      <nav className="mb-4 inline-flex rounded-md border border-slate-300 bg-white p-0.5">
        {TABS.map((entry) => (
          <Link
            key={entry.id}
            to={`/sessions/${sessionId}/${entry.id}`}
            className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
              tab === entry.id ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {entry.label}
          </Link>
        ))}
      </nav>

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
        <RrwebPlayer
          sessionId={sessionId!}
          viewportWidth={data.environment?.viewportWidth}
          viewportHeight={data.environment?.viewportHeight}
        />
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

/** rrweb's EventType.Custom. */
const CUSTOM_EVENT_TYPE = 5;

/** Must match FONT_FACE_EVENT_TAG in packages/recorder/src/fonts.ts. */
const FONT_FACE_EVENT_TAG = 'total-retest:font-face';

/**
 * The `@font-face` rules the recorder captured as data: URIs.
 *
 * The rules inlined into the recording point back at the site's own origin, and
 * fonts — unlike images — are a CORS request, so the browser refuses to load
 * them into a replay running here. These self-contained copies are handed to
 * the replayer as extra stylesheet rules; the broken originals stay in the
 * document but fail to load, and font matching falls through to these.
 */
function fontFaceRules(events: unknown[]): string[] {
  const rules: string[] = [];
  for (const event of events) {
    const { type, data } = (event ?? {}) as {
      type?: number;
      data?: { tag?: string; payload?: { css?: unknown } };
    };
    if (type !== CUSTOM_EVENT_TYPE || data?.tag !== FONT_FACE_EVENT_TAG) continue;
    if (typeof data.payload?.css === 'string') rules.push(data.payload.css);
  }
  return rules;
}

/**
 * rrweb playback.
 *
 * The player is imported lazily and its stream fetched only when this tab is
 * opened: the DOM stream is one to two orders of magnitude larger than
 * everything else about a session, and most visits never want it.
 */
function RrwebPlayer({
  sessionId,
  viewportWidth,
  viewportHeight,
}: {
  sessionId: string;
  viewportWidth: number | undefined;
  viewportHeight: number | undefined;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty' | 'error'>('loading');

  useEffect(() => {
    let disposed = false;
    // rrweb-player extends Svelte's component base, but `svelte` isn't a
    // dependency here, so the inherited `$destroy` is absent from its types.
    let player: { $destroy: () => void } | null = null;

    void (async () => {
      try {
        const [{ default: Player }, , payload] = await Promise.all([
          import('rrweb-player'),
          // The player's own stylesheet ships separately; without it the
          // controller renders as a stack of unstyled labels. Imported here
          // rather than at the top so it stays in the lazy chunk.
          import('rrweb-player/dist/style.css'),
          api.get<{ events: unknown[] }>(`/api/sessions/${sessionId}/rrweb`),
        ]);
        if (disposed || !container.current) return;

        // Playback needs a full snapshot plus at least one mutation to have
        // anything to show.
        if (payload.events.length < 2) {
          setStatus('empty');
          return;
        }

        // The player sizes itself once, from numbers we pass in — it cannot read
        // a CSS-driven box. So the container must be laid out (not display:none)
        // at this point or the replay iframe is built 0×0 and nothing shows.
        const width = container.current.clientWidth;
        // Match the recorded viewport's aspect ratio, so the replay fills the
        // box instead of being letterboxed inside a guessed one.
        const aspect =
          viewportWidth && viewportHeight ? viewportHeight / viewportWidth : 0.62;

        container.current.innerHTML = '';
        player = new Player({
          target: container.current,
          props: {
            events: payload.events as never,
            width,
            height: Math.round(width * aspect),
            autoPlay: false,
            showController: true,
            // Re-applied by the replayer on every snapshot rebuild, so seeking
            // does not lose the fonts again.
            insertStyleRules: fontFaceRules(payload.events),
          },
        }) as unknown as { $destroy: () => void };
        setStatus('ready');
      } catch {
        if (!disposed) setStatus('error');
      }
    })();

    return () => {
      disposed = true;
      // Without this the replay keeps ticking in a detached iframe after you
      // switch back to the timeline.
      player?.$destroy();
    };
  }, [sessionId, viewportWidth, viewportHeight]);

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
      {/*
        The player's root floats, so without a block formatting context here the
        card collapses to its own padding and the replay hangs out below it.
      */}
      <div ref={container} className="flow-root" />
    </div>
  );
}
