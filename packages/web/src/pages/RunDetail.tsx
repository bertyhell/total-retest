import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, type ResultSummary, type RunSummary } from '../api';
import { Badge, DiffRatio, ErrorBanner, PageHeader, Spinner, relativeTime } from '../components/ui';

export function RunDetailPage() {
  const { runId } = useParams<{ runId: string }>();

  const { data: run, error } = useQuery({
    queryKey: ['run', runId],
    queryFn: () => api.get<RunSummary & { websiteId: string }>(`/api/runs/${runId}`),
    // Poll while the run is in flight so the page fills in as flows finish,
    // then stop — a completed run never changes.
    refetchInterval: (query) =>
      query.state.data?.status === 'queued' || query.state.data?.status === 'running' ? 2000 : false,
  });

  const { data: results, isLoading } = useQuery({
    queryKey: ['results', runId],
    queryFn: () => api.get<ResultSummary[]>(`/api/runs/${runId}/results`),
    refetchInterval: run?.status === 'queued' || run?.status === 'running' ? 2000 : false,
  });

  if (error) return <ErrorBanner error={error} />;
  if (!run) return <Spinner />;

  return (
    <div>
      <PageHeader
        title="Run"
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <Badge status={run.status} />
            <span>·</span>
            <span className="font-mono text-xs">{run.targetUrl}</span>
            {run.commitSha && (
              <>
                <span>·</span>
                <span className="font-mono text-xs">{run.commitSha.slice(0, 8)}</span>
              </>
            )}
            <span>·</span>
            <span>{relativeTime(run.queuedAt)}</span>
            <span>·</span>
            <Link to={`/websites/${run.websiteId}`} className="underline hover:text-slate-700">
              back to website
            </Link>
          </span>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Stat label="Passed" value={run.passed} tone="text-pass" />
        <Stat label="Failed" value={run.failed} tone="text-fail" />
        <Stat label="Errored" value={run.errored} tone="text-fail" />
        <Stat label="New baselines" value={run.newBaselines} tone="text-info" />
      </div>

      {isLoading ? (
        <Spinner />
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full">
            <thead className="bg-slate-50">
              <tr>
                <th className="th">Flow</th>
                <th className="th">Status</th>
                <th className="th">Largest diff</th>
                <th className="th">Steps</th>
                <th className="th">Duration</th>
                <th className="th" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {(results ?? []).map((result) => (
                <tr key={result.id} className="hover:bg-slate-50">
                  <td className="td font-medium">
                    {result.flowName}
                    {result.flowStatus === 'deprecated' && (
                      <span className="ml-2">
                        <Badge status="deprecated" />
                      </span>
                    )}
                  </td>
                  <td className="td">
                    <Badge status={result.status} />
                  </td>
                  <td className="td">
                    <DiffRatio value={result.maxDiffRatio} />
                  </td>
                  <td className="td text-slate-500">
                    {result.failedSteps > 0
                      ? `${result.failedSteps} of ${result.stepCount} failed`
                      : result.stepCount}
                  </td>
                  <td className="td text-slate-500">
                    {result.durationMs ? `${(result.durationMs / 1000).toFixed(1)}s` : '—'}
                  </td>
                  <td className="td text-right">
                    <Link to={`/results/${result.id}`} className="btn-secondary text-xs">
                      {result.status === 'failed' || result.status === 'error' ? 'Review' : 'View'}
                    </Link>
                  </td>
                </tr>
              ))}
              {results?.length === 0 && (
                <tr>
                  <td className="td text-slate-500" colSpan={6}>
                    {run.status === 'queued'
                      ? 'Waiting for a runner to pick this up…'
                      : 'No results.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone: string }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 text-2xl font-semibold ${value > 0 ? tone : 'text-slate-300'}`}>{value}</p>
    </div>
  );
}
