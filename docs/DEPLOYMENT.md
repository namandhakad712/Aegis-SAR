# AEGIS-SAR Deployment Guide

The application is a standard Next.js 16 server (`next build` / `next start`) with a Prisma-backed database. Two supported paths: **Docker/Compose** (self-hosted, SQLite volume or Postgres) and **Vercel + managed Postgres**. The physics kernel is pure/isomorphic TypeScript with no dependency on the database engine — only the Prisma datasource provider and `DATABASE_URL` differ between deployments.

---

## 1. Docker / docker-compose (recommended)

### Files

| File | Role |
| --- | --- |
| `Dockerfile` | Three-stage build: `deps` (npm ci on node:22-alpine) → `builder` (prisma generate + next build, `NEXT_TELEMETRY_DISABLED=1`) → `runner` (node:22-alpine, non-root `node` user, full `/app` tree). |
| `docker-entrypoint.sh` | Defaults `DATABASE_URL` to `file:/app/data/aegis.db`, runs `npx prisma db push --skip-generate`, seeds via `npx tsx prisma/seed.ts` (idempotent upserts), then `exec npm start`. |
| `docker-compose.yml` | Service `aegis-sar`, port `3000:3000`, named volume `aegis-db` mounted at `/app/data`, `restart: unless-stopped`. |
| `.dockerignore` | Keeps `node_modules`, `.next`, `.git`, `prisma/dev.db`, logs, and env files out of the build context. |

Note on `next.config.ts`: the project does **not** enable `output: 'standalone'`, so the runner stage copies the complete `/app` tree (including `node_modules`) rather than a minimal standalone server. The seed step also runs `tsx` (a devDependency) at runtime, so devDependencies are intentionally kept in the runtime layer; a leaner image would pre-compile `prisma/seed.ts` to JS in the builder stage and prune devDependencies — noted in the entrypoint and Dockerfile comments.

### Build & run

```bash
docker compose up --build -d
```

First boot: the entrypoint creates `/app/data/aegis.db` inside the named volume, pushes the Prisma schema, seeds the three benchmark scenarios, and starts `next start` on port 3000.

Verify:

```bash
curl http://localhost:3000/api/health
# {"status":"ok", ..., "database":"connected", ...}
```

The image also defines a Docker `HEALTHCHECK` (30 s interval, `wget -qO- http://localhost:3000/api/health || exit 1` — Alpine has no curl).

### Volume persistence

The SQLite file lives in the `aegis-db` named volume (`/app/data`). Data survives container recreation and image upgrades: `docker compose down` keeps the volume; `docker compose down -v` deletes it (all saved runs and presets — back up first). To back up:

```bash
docker compose exec aegis-sar npx prisma db execute \
  --stdin < schema-dump.sql   # or simply copy the file:
docker run --rm -v aegis-sar_aegis-db:/data -v "$PWD":/backup alpine \
  cp /data/aegis.db /backup/aegis-$(date +%F).db
```

### Upgrades

```bash
git pull
docker compose up --build -d      # entrypoint re-pushes schema + re-seeds (both idempotent)
```

Because `prisma db push` and the slug-keyed seed upserts are idempotent, redeploying onto an existing volume is safe: existing runs/presets are preserved and scenario registry rows are refreshed in place.

### Running against Postgres in Docker

Set `DATABASE_URL` in the compose `environment` block (an explicit value overrides the entrypoint's SQLite default) and switch the schema provider first — see §2. The application, engine, and API surface are unchanged.

---

## 2. Vercel / managed PostgreSQL walkthrough

**Important:** SQLite does not persist on Vercel — the serverless filesystem is ephemeral, so a `file:` database resets on every deployment and is not shared between instances. You must switch to a managed database. The Prisma schema is portable, so this is a two-line change:

1. **Change the datasource provider** in `prisma/schema.prisma`:

   ```prisma
   datasource db {
     provider = "postgresql"     // was "sqlite"
     url      = env("DATABASE_URL")
   }

   generator client {
     provider = "prisma-client-js"
   }
   ```

   The models (`Scenario`, `DetectionRun`, `AlertRecord`, `GatePreset`) use only portable scalar/column types; no migration of field definitions is needed. (For geospatial queries on alert centroids later, a PostGIS extension can be added, but nothing in the current codebase requires it.)

2. **Provision a managed Postgres** (Vercel Postgres, Neon, Supabase, RDS, …) and copy its connection string.

3. **Create the schema and seed from your machine** (or a one-off job) against the managed DB:

   ```bash
   DATABASE_URL="postgresql://user:password@host:5432/aegis_sar?schema=public" \
     npx prisma db push

   DATABASE_URL="postgresql://user:password@host:5432/aegis_sar?schema=public" \
     npm run db:seed
   ```

   The seed is idempotent (upsert by slug), so it is safe to re-run after any schema push.

4. **Configure the Vercel project:**
   - Add the environment variable `DATABASE_URL` with the Postgres connection string (all environments).
   - Build command stays the default (`next build`); the build only needs `DATABASE_URL` for Prisma Client initialization — all API routes are dynamic, so no database file is touched at build time.
   - Deploy. `POST /api/runs`, presets, and saved-run exports now persist to Postgres.

5. **Verify:** `GET /api/health` should report `"database": "connected"`.

All engine code is provider-agnostic: the physics kernel never touches Prisma, and the run service only uses portable Prisma Client calls. Swapping SQLite → Postgres changes nothing else.

### Optional environment variables

| Variable | Effect |
| --- | --- |
| `ADMIN_TOKEN` | When set, destructive endpoints (`DELETE /api/runs/[id]`, `DELETE /api/presets/[id]`) require the `x-admin-token` header with this exact value (401 otherwise). Leave unset in dev / single-operator mode. |
| `NEXT_PUBLIC_SITE_URL` | Public base URL used for metadata, Open Graph tags, `robots.txt`, and `sitemap.xml` (defaults to `http://localhost:3000`). Set it to the deployed origin. |
| `DATABASE_URL` (Docker) | The entrypoint defaults it to `file:/app/data/aegis.db` (volume-backed); override only when switching providers. |

All mutating endpoints are additionally rate-limited (30 req/min/IP, HTTP 429) and reject bodies over 1 MB (413) — see [API.md](API.md) for the full contract.

---

## 3. Where the engine can run

The physics kernel (`src/lib/physics/**`) and the handoff-pack builders (`src/lib/export/**`) are **pure and isomorphic**: no DOM, no Node APIs, no database, no framework imports. Consequences for deployment:

- **Edge or Node, unchanged.** The same module instance powers the browser workstation (zero-latency local re-scoring), the Node API routes (the authoritative executor), and vitest. A future deployment could move evaluation into an edge runtime without modifying engine code.
- **Horizontal scaling is safe.** Scenes are synthesized deterministically from the scenario registry (memoized per slug in the run service), so any number of stateless server instances produce identical alerts from the same request — no shared cache required. Only the database is shared state.
