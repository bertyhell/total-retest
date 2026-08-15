# Total Retest

Self-hosted record-and-replay regression testing for web apps.

Drop a script tag into your app. Click around. Total Retest turns what you did
into a Playwright test that replays against every future build and tells you
what changed — without you writing a test, maintaining a fixture, or waiting
for a flaky selector to break.

```
 your app + recorder.js ──▶  sessions ──▶  flows ──▶  runs ──▶  screenshot diffs
                                    │                              │
                              AI triage picks               approve · reject
                              the novel ones                   · deprecate
```

## How it works

The load-bearing idea: **replay drives your real application, not a recording
of its DOM.** So the recorder never needs to capture a DOM movie in order to
produce a test. It needs three things:

1. **Enough to find each element again.** Every interaction is captured with a
   redundant set of handles — test id, element id, ARIA role and accessible
   name, placeholder, CSS path, an nth-child chain, and coordinates. At replay
   time the runner tries them in that order and records which one won, so a
   flow surviving only on nth-child paths gets flagged as brittle.
2. **The network.** Every request and response is recorded and replayed as a
   stub. That is what makes runs side-effect free: no test accounts, no seeded
   fixtures, and no failure because a list gained a row since Tuesday. A login
   "succeeds" during replay because its recorded response says so — which is
   also why passwords are never captured.
3. **The starting state.** localStorage, sessionStorage and cookies, restored
   before the app boots.

**Screenshots are taken at replay time, never at record time.** Both the
baseline and the current image come from the same browser in the same
container, so a difference between them can only be a difference in your
application.

Because you also asked for it, the recorder additionally captures an
[rrweb](https://github.com/rrweb-io/rrweb) DOM stream, so you can *watch* a
recorded session in the dashboard. That stream is for humans only — rrweb
identifies nodes by internal numeric id, which cannot drive Playwright — so the
two streams live side by side and neither is derived from the other.

## Quick start

```bash
cp .env.example .env
# Set JWT_SECRET, ENCRYPTION_KEY and ADMIN_PASSWORD. Generate the first two with:
#   openssl rand -hex 32
docker compose up --build
```

Then:

```bash
npm run seed      # registers Total Retest as its own first website
npm run dogfood   # drives the dashboard so it records itself
```

Open <http://localhost:4040> and sign in with your `ADMIN_EMAIL` /
`ADMIN_PASSWORD`. Under **Total Retest (itself) → Sessions** you will find real
recordings of the dashboard, made through the real recorder and the real ingest
path. Promote one to a flow and hit **Run tests**.

### Adding it to your own site

1. Add a website in the dashboard.
2. Whitelist the origin you develop on (**Whitelist** tab). Nothing can record
   until you do.
3. Copy the snippet shown there into your app's `<head>`:

```html
<script src="https://retest.example.com/recorder.js"
        data-project-key="trp_..."></script>
```

**Load it synchronously and first** — no `async`, no `defer`, above every other
script. The recorder has to patch `fetch` and `XMLHttpRequest` before your app
takes a reference to them, or the requests made during startup — usually the
ones that matter most — are never captured.

If you need to decide *whether* to record based on who the user is, use the
two-stage variant, which buffers from page load and commits later:

```html
<script src="https://retest.example.com/network-recorder.js"></script>
<script>
  loadUser().then((user) => {
    if (user.isInternal) {
      TotalRetestNetworkRecorder.tryLoadAndStartRecorder({ projectKey: 'trp_...' });
    } else {
      TotalRetestNetworkRecorder.stopIntercepting();
    }
  });
</script>
```

## Reviewing a failure

A diff is a question, not a verdict. The result screen offers three answers,
with equal weight — a tool that only offers "approve" trains people to approve:

| Action | Meaning | Effect |
|---|---|---|
| **Approve** | The new rendering is correct | This run's screenshots become the baseline. Approve one step or all of them. |
| **Reject** | This is a real bug | Status stays failing; your note records that somebody looked. |
| **Deprecate flow** | This journey no longer exists | The flow is excluded from every future run, but kept with its history. |

Approving never overwrites: the previous baseline is stamped `superseded_at`
and kept, so **Show baseline history** can tell you when a baseline changed and
who changed it.

`deprecated` is deliberately distinct from `disabled`. Disabling says "not
right now"; deprecating says "this can never pass again, and that is correct".
A deprecated flow cannot be silently re-enabled — bringing the journey back
means recording it afresh.

## Privacy

- Password inputs, anything under `[data-tr-mask]`, and anything matching your
  configured mask selectors are recorded **structurally only**: the element is
  still locatable, but its value and text never leave the browser. Replay types
  a placeholder, and the flow still works because the response is stubbed.
- Credential headers (`authorization`, `cookie`, …) and sensitive JSON keys
  (`password`, `token`, `ssn`, …) are redacted in the browser, before upload.
- Notification URLs are encrypted at rest with AES-256-GCM and only ever shown
  redacted.

## The whitelist

Only origins you have whitelisted can store flows. Three independent layers
enforce it, so a mistake in one is not a breach:

1. **CORS** refuses to echo `Access-Control-Allow-Origin` for an unlisted
   origin, so a browser cannot read our responses.
2. **The ingest guard** re-checks server-side, because CORS is enforced by the
   browser and `curl` does not have one.
3. **The recorder** disables itself if its handshake comes back negative.

Wildcards match exactly one label: `https://*.example.com` covers
`app.example.com` but not `a.b.example.com`.

## Bring your own Postgres

Total Retest owns exactly one schema and never qualifies a table name — every
connection sets `search_path` instead. Point it at your database:

```bash
# .env
DATABASE_URL=postgres://user:pass@your-host:5432/your-db
DB_SCHEMA=total-retest
```

```bash
docker compose -f docker-compose.yml -f docker-compose.byo-db.yml up
```

The schema is created by the first migration, along with its own migration
tracking table. Your user needs `CREATE` on the database and rights inside that
schema — **not** superuser: Total Retest installs no extensions. Uninstalling is
one statement:

```sql
DROP SCHEMA "total-retest" CASCADE;
```

## AI flow triage (optional)

With `AI_BASE_URL` set, newly recorded sessions are checked against the flows
you already have, and genuinely new journeys are proposed with a written name
and description.

The expensive step is deliberately last:

1. **Identical signature hash** → duplicate. Free, and catches most of them.
2. **Cosine similarity > `AI_SIM_HIGH`** → duplicate. ~100ms.
3. **Cosine similarity < `AI_SIM_LOW`** → novel. ~100ms.
4. **Anything in between** → ask the chat model.

Most sessions never reach step 4. A flow "signature" is a canonical rendering
of the journey with concrete values stripped
(`nav /login → type[email] → click[sign in]`), so two people logging in with
different accounts produce the same signature by construction.

Any OpenAI-compatible endpoint works:

```bash
# In-container Ollama. Portable, but see the note below.
docker compose --profile ai-local up
AI_BASE_URL=http://ollama:11434/v1

# On macOS, prefer a host-native Ollama or LM Studio:
AI_BASE_URL=http://host.docker.internal:11434/v1
```

**On macOS, run the model on the host.** Docker Desktop has no Metal
passthrough, so a model inside a container is CPU-only whatever the engine.
vLLM reaches roughly 3× Ollama's throughput, but only under concurrent load —
this is a low-rate background queue, so that advantage never materialises, and
vLLM needs an NVIDIA GPU besides.

Defaults are `gemma4:12b-it-qat` (~8GB; QAT 4-bit is the best quality per GB in
its class) and `embeddinggemma:300m`. `qwen3.6:35b-a3b` is a good alternative
if you have the RAM — it is a mixture-of-experts with ~3B active parameters, so
it is far faster than its size suggests on CPU.

**Guardrails.** The AI never deletes anything, and auto-promotion is off by
default: suggested flows wait in a review queue for a human to accept. Every
verdict is logged to `ai_decisions` with its scores, model and prompt version.
Flow signatures contain page text from the site being recorded, so they are
passed to the model inside an explicit data fence with instructions not to
follow them, and the output is constrained to a strict schema — a hostile
string can produce a bad description, never an action.

## Notifications (optional)

Delivery goes through [Apprise](https://github.com/caronc/apprise), so Total
Retest ships no notification transports of its own and you get ~120 services
for free.

```bash
docker compose --profile apprise up
```

Add a channel with an Apprise URL — `slack://TokenA/TokenB/TokenC`,
`mailto://user:pass@smtp.example.com?to=team@example.com`,
`json://example.com/hooks/retest` — and hit **Send test**, which round-trips
through Apprise so a typo'd token surfaces while you are looking at the screen.

## Development

```bash
docker compose up -d postgres
npm install
npm run db:migrate
npm run dev:api      # :3000
npm run dev:web      # :5173
npm run dev:runner
```

Queries live in `packages/db/src/queries/*.sql` and are compiled to typed
functions by [TypeSQL](https://github.com/wsporto/typesql), which infers types
by describing each statement against a live database:

```bash
npm run db:migrate && npm run db:codegen
```

Generated files are committed, so Docker builds and CI never need a database.

### Layout

| Package | What it is |
|---|---|
| `packages/shared` | zod schemas for everything on the wire or in `jsonb`. TypeSQL types columns; this types the rest. |
| `packages/db` | Migrations, the `search_path` pool, and every SQL statement. |
| `packages/recorder` | The browser bundle (~35KB gzipped). |
| `packages/api` | NestJS: ingest, flows, runs, baselines, notifications, AI triage. |
| `packages/web` | React dashboard and the diff viewer. |
| `packages/runner` | The Playwright replay engine. |

### Testing

```bash
npm test                                    # unit tests everywhere
docker compose up -d postgres
npm run db:migrate
TEST_DATABASE_URL=postgres://totalretest:totalretest@localhost:5433/totalretest \
  npm test -w @total-retest/db              # database integration tests
npm test -w @total-retest/runner            # real replays against a fixture app
```

## Known limitations

- **Determinism is a shim, not a patched browser.** A true deterministic
  scheduler would need a custom Chromium build; instead we inject a virtual
  clock, a seeded PRNG, and CSS that kills animations and the caret. That
  covers clocks, randomness, animation timing and font loading — the
  overwhelming majority of real flakiness — but a genuine scheduler race can
  still produce a diff.
- **TypeSQL's PostgreSQL support is experimental.** Four defects were worked
  around: nullable array parameters, `ON CONFLICT DO NOTHING`, data-modifying
  CTEs, and — most significantly — every `RETURNING` statement being typed as
  returning exactly one row when it can match none. That last one is handled
  centrally by `maybeOne()` in `packages/db/src/maybe-one.ts`; the others are
  hand-written in `packages/db/src/manual/`, each with a comment saying why.
- **Flow selection is similarity-based**, not coverage-based. A system that
  tracked which code paths each session actually executed could pick the
  subset maximising distinct paths covered; we compare journeys instead.
- **Screenshots are viewport-sized**, not full-page.
