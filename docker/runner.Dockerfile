# The replay runner.
#
# Built on Playwright's own image so the Chromium build and its system
# libraries match the Playwright version exactly. That matters more here than
# in most projects: every screenshot is compared against one taken by another
# copy of this image, so a font or rendering difference between them would show
# up as a diff in every flow at once.
#
# Keep this tag in lockstep with the `playwright` dependency in
# packages/runner/package.json.
FROM mcr.microsoft.com/playwright:v1.62.1-noble AS build
WORKDIR /app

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
COPY packages/runner packages/runner

RUN npm run build -w @total-retest/shared \
 && npm run build -w @total-retest/db \
 && npm run build -w @total-retest/runner

# ── runtime ────────────────────────────────────────────────────────────────
FROM mcr.microsoft.com/playwright:v1.62.1-noble AS runtime
WORKDIR /app
ENV NODE_ENV=production

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/runner/package.json packages/runner/
RUN npm ci --omit=dev --ignore-scripts --workspace @total-retest/runner \
      --workspace @total-retest/shared --workspace @total-retest/db \
 && npm cache clean --force

COPY --from=build /app/packages/shared/dist packages/shared/dist
COPY --from=build /app/packages/db/dist packages/db/dist
COPY --from=build /app/packages/runner/dist packages/runner/dist

VOLUME ["/data/screenshots"]

# `pwuser` ships with the Playwright image and owns the browser caches.
USER pwuser

CMD ["node", "packages/runner/dist/main.js"]
