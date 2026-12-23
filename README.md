# AEGIS-SAR · Dual-Band (L+S) FOPEN Tip-and-Cue Platform

![Next.js 16](https://img.shields.io/badge/Next.js-16.5.3-black)
![TypeScript 5](https://img.shields.io/badge/TypeScript-5-3178C6)
![Prisma 6](https://img.shields.io/badge/Prisma-6-2D3748)
![Vitest](https://img.shields.io/badge/tests-Vitest-6E9F18)
![License: MIT](https://img.shields.io/badge/License-MIT-yellow)

AEGIS-SAR is the production platform port of the AEGIS-SAR v2.6 single-file browser prototype: an operational dual-band foliage-penetration (FOPEN) tip-and-cue detection workstation combining **NISAR L-band** and **ISRO S-band** synthetic-aperture radar for civilian dual-use benchmark scenarios. It couples a deterministic physics kernel with persisted detection runs, adversarial stress tests, and AI Agent Handoff Pack exports, so every alert is reproducible bit-for-bit across the browser, the server, and the test suite.

- **Deterministic physics** — a pure-TypeScript dual-band SAR kernel (mulberry32 PRNG, procedural scene generator, 5 confounder gates, MAD Z-scoring, dynamic β fit, connected-components clustering). Identical inputs always produce identical alerts. The kernel is certified bit-exact against the v2.6 prototype engine (1,802 cross-checked array values; zero numeric deviation).
- **Persisted runs** — every evaluation can be stored (Prisma + SQLite by default), replayed, and re-exported; a run's stored configuration always re-executes to the same result, verified field-by-field server-side.
- **Adversarial stress tests** — injectable monsoon rain cells and S-band dead-range stripes prove the confounder gates actually suppress false cues.
- **Shareable permalinks** — the full evaluation state (scenario, cycle, layer, gates, thresholds, stress) lives in the URL; Run History's **Load** button restores a saved run's exact configuration in the workstation.
- **AI Agent Handoff Pack** — one evaluation exports `AGENT_SPEC.md`, RFC-7946 GeoJSON, and `pipeline_config.json`: a complete, machine-executable build brief for a downstream live-ingest backend.
- **[Evidence Archive (GitHub Pages)](https://namandhakad712.github.io/Aegis-SAR/)** — the live record of REAL detection case files: a tactical WebGL gallery (InSAR-fringe shader hero, three.js terrain with all real candidates at true coordinates, full case-file dossiers with evidence maps, robust statistics, and ingestion-rule verdicts). 100% generated from real NISAR HDF5 pixels and the live CMR catalog — zero synthetic values, missing fields render as "—".
- **Honest real-data pipeline** — `scripts/realdata/`: verified granule downloads (size + HDF5-magic checks, never trusting exit codes), parametrized pair processing with the platform's exact physics, Gate-3 dual-period persistence re-lock across independent revisit pairs, and a manifest builder that feeds the Evidence Archive. Bhoonidhi S-band is DNS-geo-gated from non-India egress and is reported as `reachable:false` — never faked.

## Architecture

```
src/lib/physics/     Isomorphic pure kernel: PRNG + procedural scene synthesis
                    + 5-gate detection engine + scenario registry (no I/O)
src/lib/export/     AI Agent Handoff Pack: AGENT_SPEC.md, RFC-7946 GeoJSON,
                    pipeline_config.json builders
src/lib/runs/       Run service + transport DTOs: parseScoreRequest,
                    executeRun, persistRun, listRuns, replay
src/lib/api/        Shared API hardening: per-IP rate limiting, ADMIN_TOKEN guard,
                    body-size caps, id validation
src/lib/permalink.ts  Shareable workstation permalinks (full evaluation state
                    in the URL)
src/app/api/        11 REST route files / 16 endpoints (health, scenarios,
                    score, runs, CSV export, run exports, replay, presets)
src/app/            Tactical 3-column workstation UI + Run History + error
                    boundaries (complete)
src/middleware.ts   JSON request logging with x-request-id on /api/*
prisma/             SQLite schema (dev.db) + idempotent scenario seed
```

| Layer | Responsibility |
| --- | --- |
| `src/lib/physics` | Pure, dependency-free physics: `buildScene()` synthesizes 4 cycles of dual-band grids per scenario; `runDetectionEngine()` evaluates gates 1–5 and emits a ranked alert queue. Runs identically in browser, Node, and vitest. |
| `src/lib/export` | Converts a run into the three handoff artifacts. `ENGINE_VERSION = 3.0.0`. |
| `src/lib/runs` | The authoritative server path: `parseScoreRequest → executeRun → (persistRun) → DTO`. Scenes are memoized per slug. |
| `src/app/api` | Thin JSON wrappers over the run service (see [docs/API.md](docs/API.md)). |
| `prisma` + SQLite | Models: `Scenario`, `DetectionRun`, `AlertRecord`, `GatePreset`. Swap to PostgreSQL/PostGIS for production by changing the datasource provider. |

## Physics pipeline (concise)

Each evaluation differences the current cycle against the T0 baseline through five confounder gates:

1. **Gate 1 — geometry & dead-range**: mask radar layover (slope > 30°), water, and S-SAR transmit dead-range stripes.
2. **Gate 2 — regional detrend + β fit**: subtract a ~2 km integral-image annulus background (radius 22 px ≈ 880 m window) from every delta layer, then fit a robust OLS **β(L,S)** moisture slope (clamped to [0.45, 1.25]) on undisturbed pixels; `D_div = dL_HH − β·dS_total` isolates true sub-canopy divergence from weather.
3. **MAD Z-scoring**: robust Z-scores of `Z_struct = Z(dCPR) + 0.5·Z(dL_HH)`, `Z_div`, and `Z_coh` (MAD → σ via 1.4826), then pixel classification into sub-canopy vs clearing candidates.
4. **Gate 3 — temporal persistence**: require 2-cycle persistence, or accept a coherence drop → re-lock transition.
5. **Gate 5 — morphology**: BFS connected components with a minimum area (default 600 m²); elongated low-fill clusters become corridor cuts.

Alerts are classified as `SUB_CANOPY_STRUCTURE`, `CANOPY_CLEARING_PAD`, or `LINEAR_CORRIDOR_CUT`, each tagged with a phase state of `HARDENED_RELOCK`, `ACTIVE_EARTHWORK`, or `PERSISTENT_ANOMALY`. Full derivation with formulas and file anchors: [docs/PHYSICS.md](docs/PHYSICS.md).

## Data contract

| Source | Product | Constraints | Layers used |
| --- | --- | --- | --- |
| NASA ASF DAAC | `L2_GCOV` | CRID **P05036**, `JOINT_OBSERVATION` only | L-band HH/HV linear γ₀ — `/science/LSAR/GCOV/grids/frequencyA/HHHH`, `.../HVHV`, `.../mask`, `.../numberOfLooks` |
| NASA ASF DAAC | `L2_GUNW` | CRID **P05036**, `JOINT_OBSERVATION` only | 20 m coherence — `/science/LSAR/GUNW/grids/frequencyA/wrappedInterferogram/HH/coherenceMagnitude` (not the 80 m unwrapped layer), `.../mask` |
| ISRO Bhoonidhi | `L2_S_GCOV` | Baseline **v1.4.0**, CRID **P00500** | Dual-pol (HH/HV) **or** Compact-Pol (RHRH/RVRV/RHRV) reduced to Stokes g₀ and Raney m-χ volume power P_v = g₀·(1−m) |

**The current build synthesizes these layers deterministically** from procedural scenario definitions for benchmark and validation work; no network ingestion happens. The live-ingest backend that consumes the real ASF/Bhoonidhi archives is fully specified in the exported `AGENT_SPEC.md` (see `POST /api/export/live`).

## Quickstart

Prerequisites: **Node.js 22+** (CI runs on 22; the toolchain is validated on 24). npm comes with it.

```bash
npm install
cp .env.example .env
npm run db:push && npm run db:seed
npm run dev
```

Open <http://localhost:3000>. Smoke-check the API:

```bash
curl localhost:3000/api/health
curl "localhost:3000/api/engine/score?slug=ne-corridor-benchmark&cycle=3"
```

The first curl reports service/engine heartbeat plus database status; the second runs the full physics evaluation of the `ne-corridor-benchmark` scenario at cycle 3 (T3, 2026-12-12) with default gates and thresholds and returns the ranked alert queue as JSON.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the Next.js dev server (Turbopack) at <http://localhost:3000> |
| `npm run build` | Production build |
| `npm start` | Serve the production build |
| `npm test` | Run the vitest suite once (100 tests) |
| `npm run test:watch` | Vitest in watch mode |
| `npm run smoke` | Fidelity smoke test vs the v2.6 prototype (`tsx scripts/smoke.ts`) |
| `npm run db:push` | Apply `prisma/schema.prisma` to the database (`prisma db push`) |
| `npm run db:seed` | Seed/sync the 3 benchmark scenarios (idempotent upserts) |
| `npm run db:generate` | Regenerate the Prisma client |

## REST API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Service + engine + database heartbeat |
| GET | `/api/scenarios` | Benchmark scenario registry |
| POST | `/api/engine/score` | Authoritative physics evaluation (optionally `save: true`) |
| GET | `/api/engine/score?slug=…&cycle=N` | Same evaluation with defaults, via query |
| GET | `/api/runs?scenario=…&cycle=…&sort=…&order=…&from=…&to=…&limit=N` | List saved runs (filters + sort) |
| POST | `/api/runs` | Evaluate + persist in one call (201; rate-limited) |
| GET | `/api/runs/[id]` | Fetch one saved run |
| DELETE | `/api/runs/[id]` | Delete a saved run (requires `x-admin-token` when `ADMIN_TOKEN` is set) |
| POST | `/api/runs/[id]/replay` | Re-execute a saved run's stored configuration (server-verified determinism) |
| GET | `/api/runs/[id]/export/[artifact]` | Saved-run handoff artifact (`spec` \| `geojson` \| `config`) |
| GET | `/api/runs/export` | Full run history as CSV (same filters as the list endpoint) |
| POST | `/api/export/live` | Live (unpersisted) handoff artifact (`artifact` field selects) |
| GET | `/api/export/live?slug=…&artifact=…` | Same via query params |
| GET | `/api/presets` | Saved gate/threshold tuning presets |
| POST | `/api/presets` | Upsert a preset `{ name, gates, thresholds }` |
| DELETE | `/api/presets/[id]` | Delete a preset |

Request/response examples for every route: [docs/API.md](docs/API.md).

Mutating endpoints are rate-limited to 30 requests/min/IP (HTTP 429 with `Retry-After`) and reject bodies over 1 MB (413). Every `/api` response carries an `x-request-id` header echoed from the middleware log line.

## Testing

```bash
npx vitest run        # 100 tests across 5 files
npx tsx scripts/smoke.ts
```

- **vitest (100 tests, 5 files)** — `tests/engine.test.ts` (determinism, per-scenario detection fidelity, the full gate adversarial matrix: G1 dead-stripe, G2 monsoon detrend, G3 transient-burst persistence, G4 road-activity, G5 area filter), `tests/scene.test.ts` (scene generator physics), `tests/prng.test.ts` (mulberry32 bit-exactness), `tests/export.test.ts` (RFC-7946 GeoJSON validity, handoff pack contents), `tests/transport.test.ts` (request validation and DTO mapping).
- **smoke** — runs all three scenarios end-to-end and prints detection summaries, adversarial gate toggles (monsoon on/off, dead-stripe on/off, G3 off exposing the transient trap), and a determinism re-run check, guarding parity with the v2.6 prototype.

## Legal guardrails (read before deploying)

- AEGIS-SAR is a **strictly civilian dual-use benchmark platform**. Its scenarios model mountain highway cuts, hydro/telecom pads under canopy, and forest encroachment monitoring — civilian infrastructure and environmental-management proxies.
- **Never publish sensitive installation coordinates.** Do not hardcode, log, or export the coordinates of sensitive (including military) installations as scenario data. Benchmark AOIs in this repository are synthetic.
- **Export control.** Dual-band SAR detection logic may be subject to local export-control regulations depending on jurisdiction and end use. Operators are responsible for ensuring compliance before redistribution or operational deployment.

## Deployment

**Docker (recommended)** — see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full walkthrough:

```bash
docker compose up --build   # builds, pushes schema, seeds, serves on :3000
```

The SQLite database persists in the `aegis-db` named volume (mounted at `/app/data`); the entrypoint creates it there on first boot.

**Vercel** — works, but note: **SQLite does not persist on Vercel** (the serverless filesystem is ephemeral). Switch the Prisma datasource provider to `postgres`, point `DATABASE_URL` at a managed Postgres, and run `prisma db push` (then seed) against it. All engine code is provider-agnostic; only the schema provider and the URL change. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#vercel-postgres).

## License

[MIT](LICENSE) — Copyright (c) 2026 AEGIS-SAR Contributors.
