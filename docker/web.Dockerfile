# The dashboard: a static bundle behind nginx, which also proxies /api.
#
# Proxying rather than pointing the browser straight at the API means the whole
# app is one origin. That keeps the session cookie the diff viewer's <img> tags
# rely on simple, and means no CORS configuration is needed for the dashboard
# itself — CORS is then purely about which customer sites may record.

FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/db/package.json packages/db/
COPY packages/recorder/package.json packages/recorder/
COPY packages/api/package.json packages/api/
COPY packages/web/package.json packages/web/
COPY packages/runner/package.json packages/runner/
RUN npm ci --ignore-scripts

# ── dev ──────────────────────────────────────────────────────────────────
# Vite's own dev server, for hot reload under docker-compose.dev.yml.
# docker-compose.dev.yml bind-mounts the real source over this; the COPY below
# just seeds node_modules so the image also runs standalone.
FROM build AS dev
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/web packages/web
EXPOSE 4040
CMD ["npm", "run", "dev", "-w", "@total-retest/web", "--", "--host", "0.0.0.0"]

COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/web packages/web

# Baked in at build time, because Vite inlines them. Dogfooding is on by
# default in the bundled compose stack: the dashboard records itself.
ARG VITE_TR_RECORDER_URL=""
ARG VITE_TR_PROJECT_KEY=""
ENV VITE_TR_RECORDER_URL=$VITE_TR_RECORDER_URL
ENV VITE_TR_PROJECT_KEY=$VITE_TR_PROJECT_KEY

RUN npm run build -w @total-retest/shared \
 && npm run build -w @total-retest/web

# ── runtime ────────────────────────────────────────────────────────────────
FROM nginx:1.27-alpine AS runtime
COPY --from=build /app/packages/web/dist /usr/share/nginx/html
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80
HEALTHCHECK --interval=15s --timeout=5s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1/ || exit 1
