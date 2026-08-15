import { useState, type ReactNode } from 'react';
import type { ResultStatus, RunStatus, FlowStatus } from '@total-retest/shared';

/** Status colours in one place, so a badge and a summary line cannot disagree. */
const STATUS_STYLES: Record<string, string> = {
  passed: 'bg-green-100 text-green-800 ring-green-600/20',
  approved: 'bg-green-100 text-green-800 ring-green-600/20',
  completed: 'bg-green-100 text-green-800 ring-green-600/20',
  active: 'bg-green-100 text-green-800 ring-green-600/20',
  failed: 'bg-red-100 text-red-800 ring-red-600/20',
  error: 'bg-red-100 text-red-800 ring-red-600/20',
  new_baseline: 'bg-blue-100 text-blue-800 ring-blue-600/20',
  running: 'bg-blue-100 text-blue-800 ring-blue-600/20',
  queued: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  recording: 'bg-blue-100 text-blue-800 ring-blue-600/20',
  complete: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  suggested: 'bg-amber-100 text-amber-800 ring-amber-600/20',
  disabled: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  deprecated: 'bg-amber-100 text-amber-900 ring-amber-700/30',
  discarded: 'bg-slate-100 text-slate-500 ring-slate-400/20',
  cancelled: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  abandoned: 'bg-amber-100 text-amber-800 ring-amber-600/20',
};

const STATUS_LABELS: Record<string, string> = {
  new_baseline: 'new baseline',
};

export function Badge({ status }: { status: ResultStatus | RunStatus | FlowStatus | string }) {
  const style = STATUS_STYLES[status] ?? 'bg-slate-100 text-slate-700 ring-slate-500/20';
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${style}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function Spinner({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
      <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" />
      {label}
    </div>
  );
}

export function ErrorBanner({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error);
  const details = (error as { details?: string[] })?.details;
  return (
    <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-800">
      <p className="font-medium">{message}</p>
      {details && details.length > 0 && (
        <ul className="mt-2 list-inside list-disc space-y-0.5 text-red-700">
          {details.map((detail) => (
            <li key={detail}>{detail}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed border-slate-300 p-10 text-center">
      <p className="text-sm font-medium text-slate-700">{title}</p>
      {hint && <p className="mx-auto mt-1 max-w-md text-sm text-slate-500">{hint}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {subtitle && <div className="mt-0.5 text-sm text-slate-500">{subtitle}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A diff ratio rendered the way a person reads it. */
export function DiffRatio({ value }: { value: number | null }) {
  if (value === null) return <span className="text-slate-400">—</span>;
  if (value === 0) return <span className="text-slate-500">identical</span>;
  const percent = value * 100;
  return (
    <span className={percent >= 0.1 ? 'font-medium text-fail' : 'text-slate-600'}>
      {percent < 0.01 ? '<0.01' : percent.toFixed(2)}% of pixels
    </span>
  );
}

/**
 * A destructive-action confirmation that requires typing the exact name back,
 * rather than just clicking a "yes" button — the failure mode this guards
 * against is a reflexive click on the wrong row, not indecision.
 */
export function ConfirmDeleteModal({
  title,
  body,
  confirmName,
  confirmLabel = 'Delete',
  pending,
  error,
  onConfirm,
  onCancel,
}: {
  title: string;
  body?: ReactNode;
  confirmName: string;
  confirmLabel?: string;
  pending?: boolean;
  error?: unknown;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const [typed, setTyped] = useState('');
  const matches = typed === confirmName;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-md rounded-lg bg-white p-5 shadow-xl"
        onClick={(event) => event.stopPropagation()}
      >
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {body && <div className="mt-2 text-sm text-slate-600">{body}</div>}

        {error !== undefined && (
          <div className="mt-3">
            <ErrorBanner error={error} />
          </div>
        )}

        <div className="mt-4">
          <label htmlFor="confirm-name" className="label">
            Type <span className="font-mono font-semibold text-slate-900">{confirmName}</span> to
            confirm
          </label>
          <input
            id="confirm-name"
            className="input"
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            autoFocus
            autoComplete="off"
          />
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-deprecate"
            disabled={!matches || pending}
            onClick={onConfirm}
          >
            {pending ? 'Deleting…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function relativeTime(iso: string | null): string {
  if (!iso) return '—';
  const seconds = Math.round((Date.now() - Date.parse(iso)) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  return `${Math.floor(seconds / 86400)}d ago`;
}
