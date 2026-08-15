/**
 * The API client.
 *
 * A thin wrapper rather than a generated client: the surface is small, and the
 * types come from @total-retest/shared, which the API validates against — so
 * both ends already agree without a code generation step in between.
 */
import type {
  AllowedOrigin,
  Flow,
  NotificationChannel,
  ResultStatus,
  RunStatus,
  RunTrigger,
  StepOutcome,
  User,
  WebsiteSettings,
} from '@total-retest/shared';

const TOKEN_KEY = 'total-retest:token';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: string[],
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const response = await fetch(path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  // A 401 means two quite different things, and they must not be conflated.
  //
  // If we sent a token and it was refused, the session expired or was revoked:
  // clear it so the app returns to the login screen instead of leaving every
  // query silently failing.
  //
  // If we sent no token, this *is* the login attempt — the credentials were
  // wrong. Overwriting the server's "Invalid email or password" with a message
  // about an expired session would tell the user to do the exact thing they
  // just did.
  if (response.status === 401 && token) {
    setToken(null);
    throw new ApiError(401, 'Your session has expired — please log in again');
  }

  if (!response.ok) {
    const payload = (await response.json().catch(() => ({}))) as {
      message?: string;
      errors?: string[];
    };
    throw new ApiError(
      response.status,
      payload.message ?? `Request failed with status ${response.status}`,
      payload.errors,
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
};

/** Direct URL for an image, so <img> can load it with the browser's cache. */
export function screenshotUrl(id: string): string {
  return `/api/screenshots/${id}`;
}

// ── Response shapes the API returns that are not already in shared ─────────

export interface WebsiteView {
  id: string;
  name: string;
  baseUrl: string;
  projectKey: string;
  settings: WebsiteSettings;
  createdAt: string;
  updatedAt: string;
}

export interface SessionSummary {
  id: string;
  label: string | null;
  status: string;
  url: string | null;
  stepCount: number;
  networkCount: number;
  rrwebEventCount: number;
  startedAt: string;
  endedAt: string | null;
  triaged: boolean;
}

export interface SessionDetail {
  id: string;
  websiteId: string;
  label: string | null;
  status: string;
  environment: { url: string; viewportWidth: number; viewportHeight: number; userAgent: string };
  startedAt: string;
  endedAt: string | null;
  triaged: boolean;
  steps: {
    seq: number;
    tsOffsetMs: number;
    type: string;
    target: Record<string, unknown> | null;
    value: string | null;
    meta: Record<string, unknown>;
  }[];
  network: {
    seq: number;
    tsOffsetMs: number;
    method: string;
    url: string;
    status: number;
    durationMs: number | null;
    failed: boolean;
  }[];
}

export interface RunSummary {
  id: string;
  trigger: RunTrigger;
  targetUrl: string;
  commitSha: string | null;
  status: RunStatus;
  totalFlows: number;
  passed: number;
  failed: number;
  errored: number;
  newBaselines: number;
  queuedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface ResultSummary {
  id: string;
  flowId: string;
  flowName: string;
  flowStatus: string;
  status: ResultStatus;
  stepCount: number;
  failedSteps: number;
  maxDiffRatio: number | null;
  durationMs: number | null;
  error: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export interface ResultStepView {
  stepIndex: number;
  actualScreenshotId: string | null;
  diffScreenshotId: string | null;
  baselineScreenshotId: string | null;
  diffRatio: number | null;
  diffPixels: number | null;
  failed: boolean;
}

export interface ResultDetail extends ResultSummary {
  runId: string;
  websiteId: string;
  stepOutcomes: StepOutcome[];
  networkMisses: { method: string; url: string; count: number; handledAs: string }[];
  targetUrl: string;
  reviewNote: string | null;
  createdAt: string;
  steps: ResultStepView[];
}

export interface BaselineHistoryEntry {
  id: string;
  stepIndex: number;
  screenshotId: string;
  runId: string | null;
  approvedAt: string;
  approvedByEmail: string | null;
  note: string | null;
  supersededAt: string | null;
  current: boolean;
}

export type { AllowedOrigin, Flow, NotificationChannel, User };
