# MEMORY.md — AEGIS-SAR Platform

> Persistent project memory for the autonomous agent swarm. Read this first on
> every session resume. Last updated: 2026-12-24 (orchestrator v4, pytest
> 93/93, 12-zone sweep v4 live).

## 0. Current state (v6, 2026-12-25)

- Plane 2 rebuilt on native 10 m Sentinel-1 RTC over 11 AOI watchlist boxes;
  NISAR branch honestly blocked (no Earthdata creds) and documented.
- Product = 5 courtroom-verified findings, 14 recorded skeptic rejections,
  0 false alarms on 2 negative controls. Numbers: docs/V6_MISSION.md.
- Plane 3 = `console/` (Vite + React 19 + MapLibre globe + Three.js clip-space
  beacons + Evidence Gallery + Telemetry treemap). vitest 13/13, Playwright
  truth suite 7/7, production QA 12/12 views, 0 console errors.
- Deploy = `console/dist` → gh-pages (CDN vendors, ~62 KB relay-safe app).

## 1. Mission

Production-grade, deployable, collaborative fullstack platform port of the
AEGIS-SAR v2.6 single-file browser prototype: a dual-band (NISAR L-band +
ISRO S-band) foliage-penetration (FOPEN) tip-and-cue detection workstation
for **civilian dual-use benchmark scenarios** (highway cuts, hydro/telecom
pads under canopy, forest encroachment). Never publish sensitive military
installation coordinates.

User directive (verbatim intent): reject the Python-only MVP start; choose
the best production framework; full agentic swarm; no questions; do not
drift from the goal; GitHub token arrives after completion.

## 2. Framework decision (locked)

- **Next.js 16.5.3 (App Router, Turbopack) + TypeScript 5 + React 19** — one
  deployable unit serving the workstation UI and the REST API.
- **Prisma 6 + SQLite** (swap datasource to PostgreSQL/PostGIS for prod;
  schema is provider-portable). DB at `prisma/dev.db` (`DATABASE_URL=file:./dev.db`).
- **Vitest 5** (100 tests) + GitHub Actions CI + Docker multi-stage.
- The physics kernel (`src/lib/physics`) is **pure & isomorphic**: identical
  results in browser (zero-latency interactivity), Node server (authoritative
  persistence/exports), and vitest (parity suite).

## 3. Data contract (must never drift)

| Layer | Source | Product / CRID | HDF5 path |
| --- | --- | --- | --- |
| L backscatter HH/HV | NASA ASF | L2_GCOV Validated, **CRID P05036** | `/science/LSAR/GCOV/grids/frequencyA/{HHHH,HVHV,mask,numberOfLooks}` |
| L coherence 20 m | NASA ASF | L2_GUNW | `/science/LSAR/GUNW/grids/frequencyA/wrappedInterferogram/HH/coherenceMagnitude` (NOT the 80 m unwrapped layer) |
| S backscatter | ISRO Bhoonidhi | L2_S_GCOV Baseline v1.4.0, **CRID P00500** | `/science/SSAR/GCOV/grids/frequencyA/{HHHH,HVHV}` or Compact-Pol `{RHRH,RVRV,RHRV}` |

Ingest rules (non-negotiable): ① `JOINT_OBSERVATION = True` only; ② no CRID
mixing within a change pair (skip permanent instrument gap 2026-07-27 →
2026-08-10); ③ ascending/descending never mixed in subtraction (opposite
orbits are independent confirmation votes only); ④ mask S-SAR transmit
dead-range stripes (zero/NaN intensity).

The **current build synthesizes these layers deterministically** for
benchmark/validation. The live-ingest backend is fully specified in the
exported `AGENT_SPEC.md` (ingest/asf_client.py, bhoonidhi_client.py,
core/physics.py, core/gates.py, FastAPI server, adversarial tests).

## 4. Physics pipeline (verified vs prototype bit-for-bit)

Grid 160×120 @ 20 m (3.2×2.4 km), cycles T0..T3 (2026-11-06 → 2026-12-12,
12-day repeat). Per evaluation (T0 → current):

1. Optional stress injections: monsoon cell (+2.9 dB L / +3.2 dB S Gaussian,
   ρ −0.14, center (118,76) radii 34/28) and S-SAR dead stripe (x ∈ [98,102]).
2. **Gate 1** geometry: slope > 30°, water, dead stripe → invalid.
3. **Gate 2** integral-image annulus detrend (radius 22 px ≈ 880 m half-window
   ≈ 2 km) + robust OLS β fit on undisturbed pixels (|dS|<4.5, |dL|<4.5),
   clamped [0.45, 1.25]; D_div = dL_HH − β·dS_total.
4. MAD Z (1.4826): Z_struct = Z(dCPR)+0.5·Z(dL_HH), Z_div, Z_coh.
5. Classification: sub-canopy (Z_struct>2.8 & Z_div>2.3 & |dS_vol|<1.8);
   clearing (dL_hv<−1.9 & dS_vol<−1.9 & (Z_coh>1.8 or dL_hv<−3.2)).
6. **Gate 4** OSM road/cropland exclusion (in classification loop).
7. **Gate 3** two-cycle persistence (prev class OR prev Z_coh>1.8 OR Z_struct>1.6).
8. **Gate 5** BFS 8-connectivity, min area 600 m²; corridor if bbox
   diag ≥ 180 m & fill < 0.42.
9. Phase state: HARDENED_RELOCK (ρ≥0.62 & prev ρ<0.48), ACTIVE_EARTHWORK
   (ρ<0.48), else PERSISTENT_ANOMALY. Confidence 58–99. Cue efficiency =
   (1 − alertPx/19200)×100.

Alert classes: SUB_CANOPY_STRUCTURE / CANOPY_CLEARING_PAD / LINEAR_CORRIDOR_CUT.

## 5. Verified ground truth (smoke + vitest anchors)

- `ne-corridor-benchmark` T3 defaults: β=0.45, 5 cues, cue eff 98.78%,
  CUE-01 sub-canopy 16,800 m² HARDENED_RELOCK conf 98 at (61.0, 36.5).
  Identical to the original prototype output (bit-exact fidelity confirmed).
  NOTE: this tuple belongs to ne-corridor-benchmark (the prototype replica
  AOI). `sahyadri-hydro-pad` is a kernel-only scenario (no prototype ground
  truth): T3 defaults → 7 cues @ 98.19%, β=0.45, including two 2-px
  road-fringe speckle cues — expected behavior, not a regression.
- **Kernel certification (independent re-verification): PASS** — verbatim
  prototype engine executed in Node vs the TS kernel: 1,802/1,802 physics
  checks bit-identical across 12 configurations (T1/T2/T3 × stress combos),
  incl. the exact 3-px Gate-3 leak cluster [8826, 8986, 8985] with
  meanZStruct 14.809316953023275 on both sides. Do NOT modify the kernel
  without re-running the parity harness.
- Gate 3 kills the transient trap's 42-px false compound (g3=false) down to a
  ≤3-px residual at (25.7, 55.7) — that residual exists in the PROTOTYPE too;
  it is ground truth, not a regression.
- Gate 4 removes the 22-px road-maintenance cluster; 4 corridor pixels at the
  band's western edge legitimately survive (real target clipping boundary).
- Gate 1: 11 stripe-zone px leak with g1=false, 0 with g1=true.
- Gate 2 monsoon: g2=true keeps alerts ≈ baseline; g2=false lets rain noise in.
- All 3 scenarios detect their planted targets; determinism holds (byte-identical rasters on re-run).

## 6. Repo map

```
src/lib/physics/     prng.ts, scene.ts, engine.ts, scenarios.ts, types.ts (isomorphic kernel — CERTIFIED bit-exact, do not edit casually)
src/lib/export/     agentSpec.ts, geojson.ts, pipelineConfig.ts (Handoff Pack)
src/lib/runs/       transport.ts (DTOs + parseScoreRequest + asInt), service.ts (authoritative executor:
                     transactional persistRun, filterable listRuns, replaySavedRun with server-side
                     field-by-field verification, buildSavedRunArtifacts)
src/lib/api/        guard.ts (rate limit 30/min/IP, ADMIN_TOKEN guard, body-size cap, id validation)
src/lib/permalink.ts  shareable workstation URL state (s,c,l,g,z,st params)
src/app/api/        health, scenarios, engine/score, runs (+[id], [id]/replay, [id]/export/[artifact],
                     export CSV), export/live, presets (+[id])   — 11 route files / 16 endpoints
src/middleware.ts   JSON request log + x-request-id on /api/*
src/app/            page.tsx (workstation), runs/page.tsx (history), error.tsx + global-error.tsx,
                     icon.svg, robots.ts, sitemap.ts
src/components/     workstation/{SarCanvas,WorkstationClient,ProfileSparkline,HandoffModal,Toast,
                    ErrorBoundary}, runs/RunsClient
prisma/             schema.prisma (Scenario, DetectionRun, AlertRecord, GatePreset), seed.ts
tests/              100 vitest tests (prng, scene, engine, export, transport)
docs/               API.md, PHYSICS.md, DEPLOYMENT.md
Dockerfile + docker-entrypoint.sh + docker-compose.yml, .npmrc, .github/workflows/ci.yml
scripts/make_og.py  Open Graph share card generator (writes public/og.png)
scripts/dbcount.ts  ad-hoc DB row-count probe
scripts/smoke.ts    fidelity smoke vs prototype reference values
public/og.png       Open Graph share card (1200×630; regenerate via scripts/make_og.py)
```

## 7. Commands

`npm run dev` (port 3000) · `npm run build` · `npm start` ·
`npm run db:push && npm run db:seed` · `npm test` · `npm run smoke` ·
Docker: `docker compose up --build` (entrypoint pushes schema + seeds,
persists DB at volume /app/data).

## 8. Environment notes (sandbox-specific gotchas)

- Next 16 + `cacheComponents: true`: **route segment configs `runtime` and
  `dynamic = 'force-dynamic'` are build errors** — DB-backed GETs opt out of
  static prerender with `await connection()` from `next/server` instead.
  Build workers cannot open the SQLite file at all (relative-path resolution
  vs worker CWD), so DB routes MUST be dynamic.
- Prerender guard: the engine calls `Date.now()` and exports call `new Date()`;
  the workstation renders its engine output only after mount (`mounted` state),
  and HandoffModal builds artifacts in `useEffect`. Keep this pattern for any
  new client component touching the kernel.
- npm needs `--legacy-peer-deps` (pinned @types/node 20); CI sets
  `npm_config_legacy_peer_deps: true` and the repo-root `.npmrc` pins it too.
- vitest 5 requires `vite` installed explicitly (devDep added).
- `.env` → `DATABASE_URL=file:./dev.db` (relative, portable). dev.db is
  gitignored; push+seed recreate it anywhere.
- **Shell-environment trap**: a stale exported `DATABASE_URL` in the host
  shell OVERRIDES `.env` under `next start` (process env wins). `src/lib/db.ts`
  normalizes relative SQLite paths to absolute (project-root anchored), but
  when starting the server locally use `env -u DATABASE_URL npm start` if the
  sandbox exports one.
- React 19 registers `wheel` as passive at the root — SarCanvas attaches a
  native non-passive listener; never re-add `onWheel` + `preventDefault`.

## 9. Remaining work (next session)

1. Live-ingest backend (the AGENT_SPEC.md deliverables: asf_client,
   bhoonidhi_client, core/physics.py, FastAPI) — currently synthesized scenes only.
2. Postgres/PostGIS provider swap before first large-team deploy; consider
   standalone Docker output for a leaner image.
3. Kernel hardening backlog (ONLY with a fresh parity certification): tighten
   the Gate-3 drop-or-elevated escape hatch, gate confidence by cluster size,
   add explicit invalid-flagging for degenerate robust statistics (see
   docs/PHYSICS.md §backlog). Bit-exact parity currently forbids silent edits.
4. Multi-user auth (User model + per-user runs) and run-compare view.

## 10. Verification state at last save (2026-12-22, swarm-hardened)

- `npx tsc --noEmit` clean · `npx vitest run` 100/100 · `npx next build` green
  (zero build-time DB errors; all DB routes ƒ Dynamic)
- Kernel re-certified PASS vs prototype (1,802 bit-exact checks)
- Runtime QA (production `next start`): health 200/503-by-DB, scenarios,
  score (GET+POST), runs CRUD, replay verified:true, saved-run GeoJSON now
  carries all 5 features (P0 fix), CSV export, spec/config exports, admin
  guard 401/200 paths, rate limit 429 on the 31st write within a minute, 400
  on null body and fractional cycle, cycle=2.5 GET truncates to 2
- Browser QA (agent-browser, 1600×1000): workstation renders full tactical
  grid with correct KPIs (98.78% / 5 / 0.45 / 2,523 px), alert overlays +
  tags, permalink URL sync verified live, aria-pressed/labels present,
  zero console errors; /runs table with filters/sort/CSV/Load verified
- Swarm review (5 agents) fixed: P0 empty-features export, Docker seed crash
  (src COPY), non-passive wheel zoom, modal focus trap, DB-path normalizer,
  transactional persistRun, HandoffModal fallback-β gating, AGENT_SPEC cycle
  threading, cue-efficiency 2-dp formatting, probe (dB) labels

## 11. REAL-mission integration (2026-12-23, live-verified)

The platform's data contract was validated against the REAL operational feed
(no synthetic substitutes):

- **CMR/ASF live**: `NISAR_L2_GCOV_V1` = `C3622241360-ASF`, `NISAR_L2_GUNW_V1`
  = `C3622247503-ASF`. Real hit counts over India bbox at first contact:
  GCOV 88,201 / GUNW 50,422 granules. CRID in real filenames: **P05036** —
  matches contract. Real naming: `{cycle}_{frame}_{pass}_{segment}_{freqpol}_{polMode}_{utc}_{CRID}_{N}_{F|P}_{J}_{ver}`.
- **Real revisit = 12 d.** Frame 141 A (track 033) segment 004 & 009 exist in
  cycles 033/034/035/036 (2026-10-21 → 11-26); 033→035 = **24 d, inside the
  dual-period rule**. Real pairing = same (frame, segment, pass, polMode),
  CRID-partitioned, Δt ∈ [24,36] d — implemented in `src/lib/integrations/pairing.ts`.
- **Real HDF5 (downloaded 1,077,936,128 B, cycle 033 seg 009)**: contract paths
  verified exactly — `/science/LSAR/GCOV/grids/frequencyA/{HHHH,HVHV,mask,numberOfLooks}`
  (grid 33552×34200, spacing 10 m, EPSG 32646) + `frequencyB` second grid.
  identification block: `radarBand=L`, `isJointObservation=True` (rule ①),
  DOI 10.5067/NIL2GCOV-V1, JPL, spec 1.6.0, `isFullFrame=False` partial strips
  → rule ④ mask matters on real data. Bounding polygon = 93.79–96.24 E,
  15.21–16.10 N = **Indo-Myanmar border highlands (Nagaland/Chin Hills)**.
- **Download auth flow**: data URL → 303 → URS; `curl -sL -H "Authorization:
  Bearer $JWT"` works; ALWAYS verify file size vs server content-length
  (a 27-byte "HTTP Basic: Access denied." body is the failure tell).
- **Bhoonidhi**: DNS SERVFAIL outside India (Google + Cloudflare DoH) →
  adapter reports `reachable:false, reason:DNS_SERVFAIL_GEO_RESTRICTED`,
  `credentialsConfigured:true`. No S-band data until India-egress.
- **New backend**: `src/lib/integrations/{granuleName,cmr,bhoonidhi,pairing}.ts`,
  `src/app/api/discovery/{status,granules,pairs}/route.ts`, Prisma
  `RealGranule`/`RealPair` (SQLite db push done). Tests: `tests/discovery.test.ts`
  on REAL fixture (frame 141 catalog subset) — 13 tests, suite 113/113.
- **New UI**: `REAL DATA` tab in WorkstationClient (`DiscoveryPanel.tsx`) —
  mission link status, AOI border sectors, live CMR search, real revisit
  pairs. Honest states only; Bhoonidhi card shows the DNS reason verbatim.
- **Real physics demo**: `scripts/real_physics_demo.py` (repo copy in
  `scripts/real_physics_demo.py`) runs the TS-engine physics (dB → 2-4 km
  annulus detrend → MAD Z → ΔZ_struct = dZ_CPR + 0.5·dZ_HH → ≥600 m² clusters)
  on the REAL seg-009 pair; outputs PNG maps + honest stats JSON.
- Credentials live ONLY in gitignored files (`/secrets/`, `.env`). Never commit.

## 12. Session 2026-12-23 afternoon — deploy hardening state

- **Vercel**: deploy 17:04 failed (TS2339/TS2694 RealGranule/RealPair) — Vercel
  restore-cached `node_modules` carried a Prisma client generated from the
  pre-model schema; fixed by `"build": "prisma generate && next build"` +
  postinstall (d7557e9). Local gate on identical tree: tsc OK, 113/113,
  smoke deterministic, build green.
- **CI never ran before this session**: every historical run died at
  `actions/checkout` on this SHA-256 repository (want-by-SHA unsupported,
  v5 fetch-by-refname still mismatches algorithms). Fixed by replacing the
  action with plain `git clone --depth 1` (6d82230) — clone auto-detects
  object-format. First full CI execution is the one after that commit.
- **Evidence Archive live**: https://namandhakad712.github.io/Aegis-SAR/
  (gh-pages orphan branch, tactical gallery: WebGL GLSL fringe hero, three.js
  terrain with all 454 real candidates at true lat/lon, case-file dossiers
  with evidence maps + rule verdicts; manifest-driven, zero fake data;
  QA: zero console errors desktop+mobile).
- **URS outage ~13:15–14:20 UTC then JWT server-side invalidation**: the
  operator Earthdata JWT now returns `401 invalid_token` from
  `urs.earthdata.nasa.gov/api/users/me` (worked earlier same day; key rotation
  during outage recovery suspected). Downloads of seg-009 cycles 034/036 are
  queued behind `scripts/realdata/urs_retry_loop.sh` (10-min token probe +
  auto-fetch). The 27-byte "HTTP Basic: Access denied." denial was caught by
  size+magic verification — nothing fake entered the pipeline.
- **Real-data pipeline scripts committed** under `scripts/realdata/`:
  `fetch_granule.py` (HEAD+size+HDF5-magic verified download), `process_pair.py`
  (parametrized pair processor, identical physics to the verified demo),
  `persistence_relock.py` (Gate-3 dual-period join across two independent
  pairs), `build_gallery_manifest.py` (real-artifacts-only gallery data),
  `urs_retry_loop.sh`. Full details in LEARNINGS.md entries 18–28.
- **Session 2026-12-24 (orchestrator v4)**: COMMIT-FIRST recovery drill
  proven (bundle → clone → askpass push `0b0b8e1..401e2a2`, verified by
  ls-remote). AGENTS.md upgraded to the v4 orchestrator-boss contract (9
  swarm role cards, sequential S0–S9 gated pipeline, crash-recovery
  runbook). Swarm results: border sweep v4 across 12 zones — 1,868 granules
  (972 GCOV + 896 GUNW), 252 ready revisit-pair combos, 1,173 ready pairs,
  3 real NISAR browse PNGs (magic + sha256 provenance). Gate-6 geofence
  audit live: geoBoundaries IND ADM0 (sha256-recorded), seg009 CONFIRMED
  OUT_OF_COUNTRY ~724 km, zero label mismatches in the current manifest;
  INDIA_MYANMAR_EAST zone center 25.8 km inside Myanmar → annotate as
  cross-border tasking extent. pytest 93/93 RESOLVED via 4 production fixes
  (BLOCKER_REPORT.md ends RESOLVED). Credential precision: the
  EARTHDATA_JWT is accepted by CMR authenticated search (Bearer, HTTP 200)
  but `urs.earthdata.nasa.gov/api/users/me` returns 401 — gate on CMR
  directly; data-plane downloads remain unverified (GB-scale products).
  CI green on the last 3 commits.
