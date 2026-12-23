#!/bin/sh
# AEGIS-SAR container entrypoint.
#
# 1. Defaults DATABASE_URL to a path inside /app/data so the SQLite database
#    survives container replacement when /app/data is a mounted volume.
# 2. Applies the Prisma schema (idempotent `prisma db push`).
# 3. Seeds the benchmark scenario registry (idempotent upserts by slug).
# 4. Execs `npm start` (next start) as PID 1.
set -e

# Default the database into the persistent volume directory. An explicit
# DATABASE_URL from the host environment (e.g. a Postgres URL) wins.
if [ -z "$DATABASE_URL" ]; then
  mkdir -p /app/data
  export DATABASE_URL="file:/app/data/aegis.db"
fi

echo "[entrypoint] DATABASE_URL=$DATABASE_URL"

# Create/sync tables without regenerating the client (it was generated at
# build time; this only migrates the database itself).
npx prisma db push --skip-generate

# Idempotent seed: upserts the three benchmark scenarios by slug.
# NOTE: tsx is a devDependency. This image keeps devDependencies installed
# (node_modules is copied wholesale from the builder stage) precisely so
# runtime seeding works under NODE_ENV=production. A leaner image would
# pre-compile prisma/seed.ts to plain JS during the builder stage and drop
# the devDependencies from the runtime layer.
npx tsx prisma/seed.ts

echo "[entrypoint] starting AEGIS-SAR on port ${PORT:-3000}"
exec npm start
