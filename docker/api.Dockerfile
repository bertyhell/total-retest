# The API, plus the recorder bundles it serves.
#
# The recorder is built here rather than in its own image because the API is
# what serves /recorder.js — shipping them separately would let the snippet and
# the ingest endpoints it talks to drift apart between deploys.

FROM node:22-bookworm-slim AS build
WORKDIR /app

# Manifests first, so `npm ci` is cached until a dependency actually changes.
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/recorder/package.json packages/recorder/
COPY packages/api/package.json packages/api/
COPY packages/web/package.json packages/web/
COPY packages/runner/package.json packages/runner/
RUN npm ci --ignore-scripts

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/db packages/db
COPY packages/recorder packages/recorder
COPY packages/api packages/api

RUN npm run build -w @total-retest/shared \
 && npm run build -w @total-retest/db \
 && npm run build -w @total-retest/recorder \
 && npx vite build --mode network-recorder --config packages/recorder/vite.config.ts \
 && npm run build -w @total-retest/api

# ── runtime ────────────────────────────────────────────────────────────────
FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/api/package.json packages/api/
RUN npm ci --omit=dev --ignore-scripts --workspace @total-retest/api \
      --workspace @total-retest/shared --workspace @total-retest/db \
 && npm cache clean --force

COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/packages/db/dist packages/db/dist
COPY --from=build /app/packages/db/migrations packages/db/migrations
COPY --from=build /app/packages/api/dist packages/api/dist
COPY --from=build /app/packages/recorder/dist packages/recorder/dist

# Where SnippetController looks for the built bundles.
ENV RECORDER_DIST_DIR=/app/packages/recorder/dist

# Screenshots are read here to serve them; the runner writes them.
VOLUME ["/data/screenshots"]

# Don't run as root. The bind-mounted screenshot directory must be writable by
# this uid — compose creates it, and the README says so for other setups.
USER node

EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "packages/api/dist/main.js"]
