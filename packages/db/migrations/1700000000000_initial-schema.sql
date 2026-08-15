-- Up Migration
--
-- Everything Total Retest owns, in one schema.
--
-- The schema name is configurable (DB_SCHEMA, default "total-retest") and is
-- never written here: the migration runner sets search_path before this file
-- executes, so every unqualified name below lands in the configured schema and
-- nothing else in the user's database is touched.
--
-- No extensions are required. gen_random_uuid() is core since Postgres 13,
-- emails are uniqued with lower(), and flow embeddings are plain real[] —
-- cosine similarity over a few hundred vectors is faster in the application
-- than a round trip, and CREATE EXTENSION usually needs superuser, which a
-- bring-your-own-database user often does not have.

-- ── People and machine credentials ─────────────────────────────────────────

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  name          text,
  role          text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_key ON users (lower(email));

CREATE TABLE api_tokens (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  label        text NOT NULL,
  -- First characters of the plaintext, so two tokens are distinguishable in
  -- the UI. The plaintext itself is shown once and never stored.
  prefix       text NOT NULL,
  token_hash   text NOT NULL UNIQUE,
  last_used_at timestamptz,
  expires_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX api_tokens_user_id_idx ON api_tokens (user_id);

-- ── Websites and the recording whitelist ───────────────────────────────────

CREATE TABLE websites (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL,
  base_url    text NOT NULL,
  -- Public identifier the recorder sends. Not a secret: the whitelist is what
  -- authorises recording, not this.
  project_key text NOT NULL UNIQUE,
  settings    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Only origins listed here may store user flows. Enforced three ways: CORS
-- refuses to echo a non-listed origin, the ingest guard re-checks server-side,
-- and the recorder fails closed if its handshake says no.
CREATE TABLE allowed_origins (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id uuid NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  -- Normalised scheme://host[:port], lowercase, no trailing slash.
  origin     text NOT NULL,
  -- When true the leading label is a "*", matching exactly one subdomain.
  wildcard   boolean NOT NULL DEFAULT false,
  enabled    boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (website_id, origin)
);
CREATE INDEX allowed_origins_website_id_idx ON allowed_origins (website_id);

-- ── Recorded sessions ──────────────────────────────────────────────────────

CREATE TABLE sessions (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id        uuid NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  -- Generated in the browser so a retried start after a network blip resolves
  -- to the same row instead of creating a duplicate session.
  client_session_id uuid NOT NULL,
  label             text,
  status            text NOT NULL DEFAULT 'recording'
                      CHECK (status IN ('recording', 'complete', 'abandoned', 'discarded')),
  environment       jsonb NOT NULL,
  initial_state     jsonb NOT NULL DEFAULT '{}'::jsonb,
  custom_values     jsonb,
  step_count        integer NOT NULL DEFAULT 0,
  network_count     integer NOT NULL DEFAULT 0,
  rrweb_event_count integer NOT NULL DEFAULT 0,
  started_at        timestamptz NOT NULL DEFAULT now(),
  ended_at          timestamptz,
  end_reason        text,
  ingest_ip         inet,
  -- Set once AI triage (or a human) has decided what to do with this session.
  triaged_at        timestamptz,
  UNIQUE (website_id, client_session_id)
);
CREATE INDEX sessions_website_started_idx ON sessions (website_id, started_at DESC);
CREATE INDEX sessions_untriaged_idx ON sessions (website_id) WHERE triaged_at IS NULL;

-- The semantic step stream: what the runner replays.
-- (session_id, seq) as the primary key makes a retried ingest batch idempotent
-- for free — a duplicate insert simply conflicts and is skipped.
CREATE TABLE session_steps (
  session_id   uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  seq          integer NOT NULL,
  ts_offset_ms integer NOT NULL,
  type         text NOT NULL,
  target       jsonb,
  value        text,
  meta         jsonb NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (session_id, seq)
);

-- The rrweb DOM stream: human playback only, never read during replay.
-- Kept in its own table so loading a flow's steps never drags in megabytes of
-- DOM deltas. Events are gzipped JSON.
CREATE TABLE rrweb_chunks (
  session_id  uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  chunk_index integer NOT NULL,
  events      bytea NOT NULL,
  event_count integer NOT NULL,
  byte_length integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, chunk_index)
);

-- Request/response pairs replayed as stubs, which is what makes a replay
-- side-effect free.
CREATE TABLE network_records (
  session_id              uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  seq                     integer NOT NULL,
  ts_offset_ms            integer NOT NULL,
  method                  text NOT NULL,
  url                     text NOT NULL,
  -- Cache-busting params stripped, remaining params sorted.
  normalized_url          text NOT NULL,
  -- Origin + pathname only, for the loosest matching pass.
  path_key                text NOT NULL,
  -- Which occurrence of an otherwise identical request this is, so a polled
  -- endpoint replays its changing responses in the order they arrived.
  ordinal                 integer NOT NULL DEFAULT 0,
  status                  integer NOT NULL,
  status_text             text,
  request_headers         jsonb NOT NULL DEFAULT '{}'::jsonb,
  response_headers        jsonb NOT NULL DEFAULT '{}'::jsonb,
  request_body            bytea,
  request_body_truncated  boolean NOT NULL DEFAULT false,
  request_body_bytes      integer,
  response_body           bytea,
  response_body_truncated boolean NOT NULL DEFAULT false,
  response_body_bytes     integer,
  duration_ms             double precision,
  initiator_type          text,
  failed                  boolean NOT NULL DEFAULT false,
  PRIMARY KEY (session_id, seq)
);
CREATE INDEX network_records_lookup_idx ON network_records (session_id, method, normalized_url);

-- ── Flows ──────────────────────────────────────────────────────────────────

CREATE TABLE flows (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id         uuid NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  -- RESTRICT, not CASCADE: a session that a flow depends on must not vanish
  -- from under it, because the steps to replay live there.
  session_id         uuid NOT NULL REFERENCES sessions (id) ON DELETE RESTRICT,
  name               text NOT NULL,
  description        text,
  -- True while name and description are still exactly what the model wrote.
  ai_generated       boolean NOT NULL DEFAULT false,
  status             text NOT NULL DEFAULT 'active'
                       CHECK (status IN ('active', 'suggested', 'disabled', 'deprecated')),
  tags               text[] NOT NULL DEFAULT '{}',
  step_start         integer,
  step_end           integer,
  mask_selectors     text[] NOT NULL DEFAULT '{}',
  signature          text NOT NULL,
  signature_hash     text NOT NULL,
  -- Plain float array; cosine similarity is computed in the application.
  signature_embedding real[],
  -- Deprecation means "this feature is gone and the flow can never pass
  -- again", as opposed to `disabled`, which means "not right now".
  deprecated_at      timestamptz,
  deprecated_by      uuid REFERENCES users (id) ON DELETE SET NULL,
  deprecation_reason text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX flows_website_status_idx ON flows (website_id, status);
-- Two live flows may not share a signature: that is the exact-duplicate guard,
-- enforced by the database rather than trusted to the triage code. Deprecated
-- flows are excluded, so retiring one frees its signature for a fresh start.
CREATE UNIQUE INDEX flows_website_signature_key
  ON flows (website_id, signature_hash)
  WHERE status <> 'deprecated';

-- Every AI triage verdict, kept for audit. The model decides what gets tested,
-- so its reasoning has to be inspectable after the fact.
CREATE TABLE ai_decisions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id     uuid NOT NULL REFERENCES sessions (id) ON DELETE CASCADE,
  outcome        text NOT NULL,
  top_similarity double precision,
  candidates     jsonb NOT NULL DEFAULT '[]'::jsonb,
  model          text,
  prompt_version text,
  latency_ms     integer,
  raw_response   text,
  error          text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ai_decisions_session_idx ON ai_decisions (session_id);

-- ── Runs, results and screenshots ──────────────────────────────────────────

CREATE TABLE test_runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id    uuid NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  trigger       text NOT NULL CHECK (trigger IN ('manual', 'api', 'schedule', 'webhook')),
  target_url    text NOT NULL,
  commit_sha    text,
  status        text NOT NULL DEFAULT 'queued'
                  CHECK (status IN ('queued', 'running', 'completed', 'failed', 'cancelled')),
  total_flows   integer NOT NULL DEFAULT 0,
  passed        integer NOT NULL DEFAULT 0,
  failed        integer NOT NULL DEFAULT 0,
  errored       integer NOT NULL DEFAULT 0,
  new_baselines integer NOT NULL DEFAULT 0,
  -- Claimed by a runner via FOR UPDATE SKIP LOCKED. A stale lock (runner died)
  -- is reclaimable by age.
  locked_by     text,
  locked_at     timestamptz,
  created_by    uuid REFERENCES users (id) ON DELETE SET NULL,
  queued_at     timestamptz NOT NULL DEFAULT now(),
  started_at    timestamptz,
  finished_at   timestamptz,
  error         text
);
CREATE INDEX test_runs_website_queued_idx ON test_runs (website_id, queued_at DESC);
-- Covers the runner's claim query, which only ever looks at queued rows.
CREATE INDEX test_runs_queue_idx ON test_runs (queued_at) WHERE status = 'queued';

CREATE TABLE test_results (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id         uuid NOT NULL REFERENCES test_runs (id) ON DELETE CASCADE,
  flow_id        uuid NOT NULL REFERENCES flows (id) ON DELETE CASCADE,
  status         text NOT NULL
                   CHECK (status IN ('passed', 'failed', 'error', 'approved', 'new_baseline')),
  step_count     integer NOT NULL DEFAULT 0,
  failed_steps   integer NOT NULL DEFAULT 0,
  max_diff_ratio double precision,
  duration_ms    integer,
  error          text,
  -- Per-step detail: which locator strategy won, timings, diff ratios.
  step_outcomes  jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Calls the replayed page made that we had no recording for.
  network_misses jsonb NOT NULL DEFAULT '[]'::jsonb,
  reviewed_by    uuid REFERENCES users (id) ON DELETE SET NULL,
  reviewed_at    timestamptz,
  review_note    text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, flow_id)
);
CREATE INDEX test_results_flow_idx ON test_results (flow_id, created_at DESC);

CREATE TABLE screenshots (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  result_id   uuid NOT NULL REFERENCES test_results (id) ON DELETE CASCADE,
  step_index  integer NOT NULL,
  kind        text NOT NULL CHECK (kind IN ('actual', 'diff')),
  path        text NOT NULL,
  width       integer,
  height      integer,
  -- Content address. Identical renderings share a file on disk, so promoting a
  -- baseline is a reference update rather than a copy.
  sha256      text NOT NULL,
  diff_pixels integer,
  diff_ratio  double precision,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (result_id, step_index, kind)
);
CREATE INDEX screenshots_sha_idx ON screenshots (sha256);

-- What "mark this failing test as correct" writes.
--
-- Append-only: approving supersedes the previous row instead of overwriting
-- it, so you can always see when a baseline changed and who changed it.
CREATE TABLE baselines (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_id       uuid NOT NULL REFERENCES flows (id) ON DELETE CASCADE,
  step_index    integer NOT NULL,
  -- RESTRICT is what keeps retention pruning from deleting an image that a
  -- baseline still points at, however old its run.
  screenshot_id uuid NOT NULL REFERENCES screenshots (id) ON DELETE RESTRICT,
  run_id        uuid REFERENCES test_runs (id) ON DELETE SET NULL,
  approved_by   uuid REFERENCES users (id) ON DELETE SET NULL,
  approved_at   timestamptz NOT NULL DEFAULT now(),
  note          text,
  superseded_at timestamptz,
  superseded_by uuid REFERENCES baselines (id) ON DELETE SET NULL
);
-- Exactly one current baseline per (flow, step). History is everything else.
CREATE UNIQUE INDEX baselines_current_key
  ON baselines (flow_id, step_index)
  WHERE superseded_at IS NULL;
CREATE INDEX baselines_flow_idx ON baselines (flow_id, step_index, approved_at DESC);

-- ── Notifications ──────────────────────────────────────────────────────────

-- Delivery is Apprise's job. We store routing and an audit trail; the URL is
-- an Apprise URL and usually contains a credential, so it is encrypted at rest
-- and only ever shown as a redacted preview.
CREATE TABLE notification_channels (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  website_id    uuid NOT NULL REFERENCES websites (id) ON DELETE CASCADE,
  name          text NOT NULL,
  kind          text NOT NULL,
  url_encrypted text NOT NULL,
  url_preview   text NOT NULL,
  events        text[] NOT NULL DEFAULT '{run_failed}',
  min_failures  integer NOT NULL DEFAULT 1 CHECK (min_failures > 0),
  enabled       boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notification_channels_website_idx ON notification_channels (website_id);

CREATE TABLE notification_deliveries (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel_id uuid NOT NULL REFERENCES notification_channels (id) ON DELETE CASCADE,
  run_id     uuid REFERENCES test_runs (id) ON DELETE CASCADE,
  event      text NOT NULL,
  status     text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  attempts   integer NOT NULL DEFAULT 0,
  error      text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at    timestamptz
);
CREATE INDEX notification_deliveries_channel_idx ON notification_deliveries (channel_id, created_at DESC);

-- Down Migration

DROP TABLE IF EXISTS notification_deliveries;
DROP TABLE IF EXISTS notification_channels;
DROP TABLE IF EXISTS baselines;
DROP TABLE IF EXISTS screenshots;
DROP TABLE IF EXISTS test_results;
DROP TABLE IF EXISTS test_runs;
DROP TABLE IF EXISTS ai_decisions;
DROP TABLE IF EXISTS flows;
DROP TABLE IF EXISTS network_records;
DROP TABLE IF EXISTS rrweb_chunks;
DROP TABLE IF EXISTS session_steps;
DROP TABLE IF EXISTS sessions;
DROP TABLE IF EXISTS allowed_origins;
DROP TABLE IF EXISTS websites;
DROP TABLE IF EXISTS api_tokens;
DROP TABLE IF EXISTS users;
