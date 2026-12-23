# AEGIS-SAR production image.
#
# Multi-stage build:
#   deps    — install dependencies from the lockfile
#   builder — generate the Prisma client and build the Next.js app
#   runner  — full /app (node_modules + .next + prisma) with a custom
#             entrypoint that pushes the schema, seeds, and starts the server
#
# NOTE: next.config.ts does not enable output: 'standalone', so the runner
# stage copies the complete /app tree (including node_modules) instead of the
# minimal standalone server output.

# ----------------------------- Stage 1: deps ------------------------------
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# The tree has a real peer conflict (vitest 5 peers @types/node ^22||>=24 while
# the project pins @types/node 20); legacy-peer-deps is the documented
# toolchain-wide setting (CI exports the same flag).
ENV npm_config_legacy_peer_deps=true
RUN npm ci

# --------------------------- Stage 2: builder ----------------------------
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# The build itself only needs DATABASE_URL to satisfy Prisma Client
# initialization inside route modules; no database file is touched because
# all routes are dynamic. The runtime entrypoint overrides this with the
# real (volume-backed) DATABASE_URL.
ARG DATABASE_URL=file:./dev.db
ENV DATABASE_URL=$DATABASE_URL
ENV NEXT_TELEMETRY_DISABLED=1
RUN npx prisma generate && npx next build

# ---------------------------- Stage 3: runner -----------------------------
FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
# Default for clarity only; docker-entrypoint.sh re-defaults it to
# file:/app/data/aegis.db when unset, so the DB lands in the mounted volume.
ENV DATABASE_URL=file:/app/data/aegis.db

# Non-root runtime user (built into the official node images).
USER node

# Full application tree: built output, dependencies (including devDeps — see
# the note in docker-entrypoint.sh: the seed step runs tsx at runtime),
# prisma schema/seed, the UI source (seed.ts imports src/lib/physics), and
# the entrypoint.
COPY --from=builder --chown=node:node /app/node_modules ./node_modules
COPY --from=builder --chown=node:node /app/.next ./.next
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=builder --chown=node:node /app/package.json /app/package-lock.json ./.npmrc ./
COPY --from=builder --chown=node:node /app/prisma ./prisma
COPY --from=builder --chown=node:node /app/src ./src
COPY --from=builder --chown=node:node /app/next.config.ts ./
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh

RUN mkdir -p /app/data && chown node:node /app/data
RUN chmod +x ./docker-entrypoint.sh

EXPOSE 3000

# Alpine has no curl — use busybox wget for the healthcheck.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:3000/api/health || exit 1

ENTRYPOINT ["./docker-entrypoint.sh"]
