# Wander: one container that serves the built web app and the API on $PORT.
# Built by Cloud Build from a staged copy of the repo (deploy.sh puts this file
# at the root of that copy and the hosting scripts under .hosting/).
# No secrets exist at build time: provider keys come from Secret Manager at runtime.

# Base image pinned by digest (node:24-bookworm-slim), so a rebuild cannot pull a changed image; bump it on purpose.

FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS build
WORKDIR /app
ENV CI=1 npm_config_fund=false npm_config_audit=false npm_config_update_notifier=false
COPY . .
RUN npm ci
# Same-origin API: every client call goes to /api/* on this container.
# Vite inlines the whole import.meta.env object, so only these public values are set here.
ENV VITE_API_URL=/api VITE_PLANNING_API=/api VITE_API_BASE=/api
RUN npm run build -w @wander/web
# Fail the build if anything key-like reached the bundle.
RUN node .hosting/scan-bundle.mjs apps/web/dist
RUN node .hosting/precompress.mjs apps/web/dist
RUN npm prune --omit=dev

FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530 AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    WANDER_ROOT=/app \
    WEB_DIST=/app/apps/web/dist \
    COMMUNITY_STORE_PATH=/tmp/community-routes.json \
    PROFILE_STORE_PATH=/tmp/profiles.json \
    WANDER_DB_DIR=/tmp/wander-pg
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/api ./apps/api
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/.hosting/server.mjs ./.hosting/server.mjs
USER node
EXPOSE 8080
CMD ["node", ".hosting/server.mjs"]
