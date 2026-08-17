import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type BaselineHistoryEntry, type ResultDetail } from '../api';
import { useUrlState } from '../lib/urlState';
import { Badge, DiffRatio, ErrorBanner, PageHeader, Spinner } from '../components/ui';
import { DiffViewer } from '../components/DiffViewer';

/**
 * The screen where a failing test gets resolved.
 *
 * Three answers are possible, and which one is right is only knowable here,
 * looking at the diff:
 *   Approve   — the new rendering is correct; make it the baseline.
 *   Reject    — this is a real bug; record that and keep failing.
 *   Deprecate — the feature is gone; retire the flow so it stops asking.
 *
 * They are given equal weight on purpose. A tool that only offers "approve"
 * trains people to approve.
 */
export function ResultDetailPage() {
  const { resultId } = useParams<{ resultId: string }>();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  // In the URL because "here is who approved this and when" is a thing people
  // send each other; the query below stays lazy either way.
  const [historyParam, setHistoryParam] = useUrlState('history');
  const showHistory = historyParam === 'open';

  const { data, isLoading, error } = useQuery({
    queryKey: ['result', resultId],
    queryFn: () => api.get<ResultDetail>(`/api/results/${resultId}`),
  });

  const { data: history } = useQuery({
    queryKey: ['baselines', data?.flowId],
    queryFn: () => api.get<BaselineHistoryEntry[]>(`/api/flows/${data!.flowId}/baselines`),
    enabled: showHistory && Boolean(data?.flowId),
  });

  const invalidate = (): void => {
    void queryClient.invalidateQueries({ queryKey: ['result', resultId] });
    void queryClient.invalidateQueries({ queryKey: ['baselines'] });
    void queryClient.invalidateQueries({ queryKey: ['flows'] });
  };

  const approveAll = useMutation({
    mutationFn: () => api.post(`/api/results/${resultId}/approve`, { note: note || undefined }),
    onSuccess: invalidate,
  });
  const approveStep = useMutation({
    mutationFn: (stepIndex: number) =>
      api.post(`/api/results/${resultId}/steps/${stepIndex}/approve`, { note: note || undefined }),
    onSuccess: invalidate,
  });
  const reject = useMutation({
    mutationFn: () => api.post(`/api/results/${resultId}/reject`, { note: note || undefined }),
    onSuccess: invalidate,
  });
  const deprecate = useMutation({
    mutationFn: () => api.post(`/api/flows/${data!.flowId}/deprecate`, { reason: note || undefined }),
    onSuccess: invalidate,
  });

  if (isLoading) return <Spinner />;
  if (error) return <ErrorBanner error={error} />;
  if (!data) return null;

  const actionable = data.status === 'failed' || data.status === 'error';
  const busy =
    approveAll.isPending || approveStep.isPending || reject.isPending || deprecate.isPending;

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.flowName}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge status={data.status} />
            {data.flowStatus === 'deprecated' && <Badge status="deprecated" />}
            <span>·</span>
            <Link to={`/runs/${data.runId}`} className="underline hover:text-slate-700">
              back to run
            </Link>
            <span>·</span>
            <span className="font-mono text-xs">{data.targetUrl}</span>
          </span>
        }
        actions={
          <button
            type="button"
            className="btn-secondary"
            onClick={() => setHistoryParam(showHistory ? null : 'open')}
          >
            {showHistory ? 'Hide' : 'Show'} baseline history
          </button>
        }
      />

      {data.error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          <p className="font-medium">The replay could not finish</p>
          <p className="mt-1">{data.error}</p>
        </div>
      )}

      {data.reviewNote && (
        <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
          <span className="font-medium">Review note:</span> {data.reviewNote}
        </div>
      )}

      {data.networkMisses.length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-medium">
            {data.networkMisses.length} request{data.networkMisses.length === 1 ? '' : 's'} had no
            recorded response
          </p>
          <p className="mt-1 text-amber-800">
            The app is calling something the recording predates. Re-record this flow to capture it.
          </p>
          <ul className="mt-2 space-y-0.5 font-mono text-xs">
            {data.networkMisses.map((miss) => (
              <li key={`${miss.method} ${miss.url}`}>
                {miss.method} {miss.url} ×{miss.count} → {miss.handledAs}
              </li>
            ))}
          </ul>
        </div>
      )}

      {actionable && (
        <div className="card space-y-3 p-4">
          <div>
            <label htmlFor="note" className="label">
              Note (optional) — recorded against whichever action you take
            </label>
            <input
              id="note"
              className="input"
              placeholder="e.g. Heading moved as part of the new nav"
              value={note}
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-approve"
              disabled={busy}
              onClick={() => approveAll.mutate()}
              title="Every screenshot in this result becomes the new baseline"
            >
              Approve all steps
            </button>
            <button
              type="button"
              className="btn-reject"
              disabled={busy}
              onClick={() => reject.mutate()}
              title="Record that this is a genuine bug; the flow keeps failing"
            >
              Reject — this is a bug
            </button>
            <button
              type="button"
              className="btn-deprecate"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    `Deprecate "${data.flowName}"?\n\nIt will be excluded from every future run. ` +
                      'Its history and baselines are kept, but it can only come back as a new recording.',
                  )
                ) {
                  deprecate.mutate();
                }
              }}
              title="This journey no longer exists in the app"
            >
              Deprecate this flow
            </button>
          </div>
          {(approveAll.error || reject.error || deprecate.error || approveStep.error) && (
            <ErrorBanner
              error={approveAll.error ?? reject.error ?? deprecate.error ?? approveStep.error}
            />
          )}
        </div>
      )}

      {showHistory && (
        <div className="card overflow-hidden">
          <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">
            Baseline history
          </h2>
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">Step</th>
                <th className="th">State</th>
                <th className="th">Approved by</th>
                <th className="th">When</th>
                <th className="th">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(history ?? []).map((entry) => (
                <tr key={entry.id} className={entry.current ? '' : 'text-slate-400'}>
                  <td className="td">{entry.stepIndex}</td>
                  <td className="td">{entry.current ? <Badge status="active" /> : 'superseded'}</td>
                  <td className="td">{entry.approvedByEmail ?? 'system'}</td>
                  <td className="td">{new Date(entry.approvedAt).toLocaleString()}</td>
                  <td className="td">{entry.note ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="space-y-6">
        {data.steps.map((step) => (
          <section key={step.stepIndex} className="card overflow-hidden">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-semibold">Step {step.stepIndex}</h2>
                {step.failed ? <Badge status="failed" /> : <Badge status="passed" />}
                <span className="text-xs">
                  <DiffRatio value={step.diffRatio} />
                </span>
              </div>
              {actionable && step.failed && (
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  disabled={busy}
                  onClick={() => approveStep.mutate(step.stepIndex)}
                  title="Approve only this step; the rest of the result stays failing"
                >
                  Approve this step
                </button>
              )}
            </header>
            <div className="p-4">
              <DiffViewer step={step} />
            </div>
          </section>
        ))}
      </div>

      <section className="card overflow-hidden">
        <h2 className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">
          What the replay did
        </h2>
        <table className="w-full">
          <thead className="bg-slate-50">
            <tr>
              <th className="th">#</th>
              <th className="th">Action</th>
              <th className="th">Found by</th>
              <th className="th">Took</th>
              <th className="th">Result</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.stepOutcomes.map((outcome) => (
              <tr key={outcome.stepIndex}>
                <td className="td text-slate-400">{outcome.stepIndex}</td>
                <td className="td font-mono text-xs">{outcome.type}</td>
                <td className="td">
                  {outcome.resolvedBy ? (
                    <span
                      className={outcome.brittle ? 'text-warn' : 'text-slate-600'}
                      title={
                        outcome.brittle
                          ? 'Only a structural locator worked. Adding a data-testid here would ' +
                            'make this flow survive markup changes.'
                          : undefined
                      }
                    >
                      {outcome.resolvedBy}
                      {outcome.brittle && ' ⚠'}
                    </span>
                  ) : (
                    <span className="text-slate-400">—</span>
                  )}
                </td>
                <td className="td text-slate-500">{outcome.durationMs}ms</td>
                <td className="td">
                  {outcome.error ? (
                    <span className="text-fail">{outcome.error}</span>
                  ) : (
                    <DiffRatio value={outcome.diffRatio} />
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
