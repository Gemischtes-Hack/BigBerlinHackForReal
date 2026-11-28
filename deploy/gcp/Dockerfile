# Wander: one container that serves the built web app and the API on $PORT.
# Built by Cloud Build from a staged copy of the repo (deploy.sh puts this file
# at the root of that copy and the hosting scripts under .hosting/).
# No secrets exist at build time: provider keys come from Secret Manager at runtime.

ARG NODE_IMAGE=node:24-bookworm-slim

FROM ${NODE_IMAGE} AS build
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

FROM ${NODE_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8080 \
    WANDER_ROOT=/app \
    WEB_DIST=/app/apps/web/dist \
    COMMUNITY_STORE_PATH=/tmp/community-routes.json \
    PROFILE_STORE_PATH=/tmp/profiles.json \
    USER_STORE_PATH=/tmp/users.json
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages ./packages
COPY --from=build /app/apps/api ./apps/api
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/.hosting/server.mjs ./.hosting/server.mjs
USER node
EXPOSE 8080
CMD ["node", ".hosting/server.mjs"]
