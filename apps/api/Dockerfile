# syntax=docker/dockerfile:1
# Root context: npm workspaces share the root lockfile.
FROM node:22-bookworm-slim AS build
# Toolchain for native modules (better-sqlite3) when no prebuilt binary matches.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /repo
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --workspace apps/api --include-workspace-root
COPY apps/api apps/api
RUN npm run build --workspace @freepark/api \
  && npm prune --omit=dev --workspace apps/api --include-workspace-root

FROM node:22-bookworm-slim AS runtime
# One image, two processes: `api` (default command) and `worker` (start:worker). Both share /data.
ENV NODE_ENV=production DATA_DIR=/data
WORKDIR /repo
RUN mkdir -p /data && chown node:node /data
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY --from=build /repo/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./apps/api/dist
USER node
EXPOSE 4000
VOLUME ["/data"]
# The API health check; the worker overrides it with dist/worker-health.js (heartbeat age).
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/server.js"]
