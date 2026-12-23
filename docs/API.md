# AEGIS-SAR REST API Reference

Base URL (local dev): `http://localhost:3000`. All request and response bodies are JSON unless the route returns a file artifact. Error responses are always of the shape `{"error": "<message>"}` with status 400 (bad request / invalid payload), 401 (missing/wrong admin token), 404 (unknown scenario slug, run, or preset), 413 (body over 1 MB), 429 (rate limited), or 500 (internal engine or persistence failure).

Field names and validation rules below mirror `src/lib/runs/transport.ts` (`parseScoreRequest`, `BadRequestError`) and `src/lib/runs/service.ts` exactly. Route handlers live in `src/app/api/**/route.ts`.

### Operational limits (enforced in `src/lib/api/guard.ts`)

- **Rate limit** — mutating endpoints (`POST /api/engine/score`, `POST /api/runs`, `POST /api/export/live`, `POST /api/presets`) allow 30 requests/min/IP (fixed window) and answer 429 with a `retry-after` header once exceeded.
- **Body size** — every JSON POST rejects bodies above 1 MB with 413 before parsing.
- **Admin guard** — destructive endpoints (`DELETE /api/runs/[id]`, `DELETE /api/presets/[id]`) require the `x-admin-token` header matching the server's `ADMIN_TOKEN` env var; when the variable is unset (dev / single-operator mode) deletion is open.
- **Observability** — `src/middleware.ts` writes one JSON log line per `/api` request and echoes `x-request-id` on every response.

---

## Conventions

### Request payload (`POST /api/engine/score`, `POST /api/runs`, `POST /api/export/live`)

| Field | Type | Default | Validation |
| --- | --- | --- | --- |
| `scenarioSlug` | string | *required* | Must be a non-empty registered slug (`ne-corridor-benchmark`, `sahyadri-hydro-pad`, `monsoon-delta-basin`). `scenario_slug` (snake_case) is accepted as an alias. |
| `cycle` | number | `3` | Integer clamped to 0–3 (T0–T3). Non-numeric values fall back to the default in the GET routes; the POST parser rejects non-finite values. |
| `gates` | object | all `true` | `g1`…`g5` booleans (strings `"true"`/`"false"` accepted). Unknown/missing keys fall back to `true`. |
| `thresholds.zStruct` | number | `2.8` | Range 1.0–6.0 (σ level of the double-bounce CPR surge). |
| `thresholds.zDiv` | number | `2.3` | Range 1.0–6.0 (σ level of the L−β·S divergence). |
| `thresholds.minAreaM2` | number | `600` | Range 100–20000 (minimum connected-component area, m²). |
| `stress.monsoonRain` | boolean | `false` | Inject a monsoon rain cell (+2.9 dB L / +3.2 dB S) on the current cycle. |
| `stress.deadStripe` | boolean | `false` | Inject an S-SAR transmit dead-range stripe (columns 98–102). |
| `save` | boolean | `false` | Persist the run (`POST /api/engine/score` only; `POST /api/runs` always persists). |
| `notes` | string | — | Free text, truncated to 2000 characters. |
| `artifact` | string | `"geojson"` | `POST /api/export/live` only: `spec` \| `geojson` \| `config`. |

Unknown fields are ignored. Out-of-range numbers return 400 with the offending field named in the message.

### Error shapes

```json
// 400
{ "error": "Field \"thresholds.zStruct\" out of range [1, 6]: 9" }
// 404 (unknown slug / run / preset id)
{ "error": "Unknown scenario slug: no-such-slug" }
{ "error": "Run not found." }
{ "error": "Preset not found." }
```

---

## `GET /api/health`

Service + engine heartbeat. Touches the database (`prisma.scenario.count()`) and reports latency.

```json
{
  "status": "ok",
  "service": "AEGIS-SAR Dual-Band FOPEN Tip-and-Cue Platform",
  "engineVersion": "3.0.0",
  "database": "connected",
  "latencyMs": 3,
  "time": "2026-12-22T10:41:12.000Z"
}
```

`database` is `"unavailable"` (with `status` `"degraded"` and HTTP **503**) when the DB cannot be reached — container healthchecks and load balancers observe real availability.

---

## `GET /api/scenarios`

Benchmark scenario registry. Returns the array from `src/lib/physics/scenarios.ts`.

```json
{
  "scenarios": [
    {
      "slug": "ne-corridor-benchmark",
      "name": "NE Corridor Benchmark",
      "description": "Neutral Eastern Himalayan forestry benchmark: …",
      "aoiName": "NE-CORRIDOR-BENCHMARK",
      "track": "042",
      "frame": "088",
      "originLat": 27.424,
      "originLon": 93.798
    }
  ]
}
```

---

## `POST /api/engine/score`

Authoritative server-side physics evaluation. Same kernel the browser runs; the server result is the canonical one for persistence and exports.

### Request (full body with gates, thresholds, stress)

```json
{
  "scenarioSlug": "ne-corridor-benchmark",
  "cycle": 3,
  "gates": { "g1": true, "g2": true, "g3": true, "g4": true, "g5": true },
  "thresholds": { "zStruct": 2.8, "zDiv": 2.3, "minAreaM2": 600 },
  "stress": { "monsoonRain": true, "deadStripe": false },
  "save": true,
  "notes": "T3 relock check with monsoon cell injected"
}
```

### Response — `RunDetailDTO` (200)

Example generated from the exact request above against the deterministic kernel (v3.0.0) — all values below are reproducible bit-for-bit:

```json
{
  "scenarioSlug": "ne-corridor-benchmark",
  "scenarioName": "NE Corridor Benchmark",
  "cycle": 3,
  "gates": { "g1": true, "g2": true, "g3": true, "g4": true, "g5": true },
  "thresholds": { "zStruct": 2.8, "zDiv": 2.3, "minAreaM2": 600 },
  "stress": { "monsoonRain": true, "deadStripe": false },
  "beta": 0.45,
  "cueEfficiency": 98.79,
  "alertCount": 4,
  "elapsedMs": 88,
  "rejectedPx": 2530,
  "alerts": [
    {
      "id": "CUE-01",
      "alertClass": "SUB_CANOPY_STRUCTURE",
      "phaseState": "HARDENED_RELOCK",
      "confidence": 98,
      "areaM2": 16800,
      "pixelCount": 42,
      "bbox": { "minX": 58, "minY": 34, "maxX": 64, "maxY": 39 },
      "centroid": { "px": 61, "py": 36.5, "lat": 27.417442328422567, "lon": 93.8103469108215 },
      "metrics": {
        "meanZStruct": 19.284029415675572,
        "meanZDiv": 13.532633145650228,
        "meanCoh": 0.8183796987647102,
        "meanDLhh": 6.184618677411761,
        "meanDSvol": 0.1218651274130458
      },
      "profile": [
        { "lhh": -9.177184277647806, "svol": -9.181749530271492, "coh": 0.7817424195153373 },
        { "lhh": -6.590054240657327, "svol": -9.21812758055722, "coh": 0.32265181839466095 },
        { "lhh": -3.2544370747257974, "svol": -8.941057261669688, "coh": 0.38052813424950555 },
        { "lhh": -2.824392265485445, "svol": -9.008289574961688, "coh": 0.8195624507608867 }
      ],
      "pixels": [5498, 5659, 5820, 5981, 6142, "…"]
    },
    { "id": "CUE-02", "alertClass": "SUB_CANOPY_STRUCTURE", "confidence": 98, "areaM2": 1200, "…": "…" },
    { "id": "CUE-03", "alertClass": "LINEAR_CORRIDOR_CUT", "confidence": 97, "areaM2": 39200, "…": "…" },
    { "id": "CUE-04", "alertClass": "CANOPY_CLEARING_PAD", "confidence": 97, "areaM2": 35600, "…": "…" }
  ],
  "notes": "T3 relock check with monsoon cell injected",
  "savedRunId": "cmxz10yo…",
  "createdAt": "2026-12-22T18:14:04.391Z"
}
```

- `alerts[]` — `AlertDTO` per alert: `id`, `alertClass` (`SUB_CANOPY_STRUCTURE` | `CANOPY_CLEARING_PAD` | `LINEAR_CORRIDOR_CUT`), `phaseState` (`HARDENED_RELOCK` | `ACTIVE_EARTHWORK` | `PERSISTENT_ANOMALY`), `confidence` (58–99), `areaM2`, `pixelCount`, `bbox` (pixel coords), `centroid` (pixel + WGS84), `metrics`, `profile` (one point per cycle T0–T3), `pixels` (flat grid-major indices for canvas overlays).
- `beta` — fitted moisture slope, clamped [0.45, 1.25] (see [PHYSICS.md](PHYSICS.md)).
- `cueEfficiency` — percentage `(1 − alertPx/N_PIX)×100`, to 2 decimals.
- `rejectedPx` — pixels rejected/masked by all active gates (Gate 1 + 3 + 4 + 5 accounting).
- `savedRunId`/`createdAt` — present only when the run was persisted (`save: true` or `POST /api/runs`); when loading a saved run, `pixelCount`-style grid details are 0/empty because only the alert summary is persisted (see the `GET /api/runs/[id]` note below).

### `GET /api/engine/score?slug=…&cycle=N`

Convenience evaluation with hardcoded default gates/thresholds and stress off — used by smoke tests and curl demos. Defaults: `slug=ne-corridor-benchmark`, `cycle=3`. Returns the same `RunDetailDTO` (without `savedRunId`). 404 on unknown slug.

---

## `GET /api/runs` · `POST /api/runs`

**GET** lists saved runs with optional filtering and sorting (all validated server-side):

| Query | Meaning |
| --- | --- |
| `scenario=<slug>` | Only runs of one benchmark scenario. |
| `cycle=0..3` | Integer T0–T3 filter. |
| `sort=createdAt\|beta\|alertCount\|cueEfficiency` | Sort key (default `createdAt`). |
| `order=asc\|desc` | Sort direction (default `desc`). |
| `from=<ISO>`, `to=<ISO>` | `createdAt` range filter. |
| `limit=N` | 1–200 (default 50). |

Response: `{"runs": [RunDetailDTO, …]}` — each entry carries its persisted `savedRunId`, `createdAt`, and `notes`.

**POST** evaluates and persists in one call (identical body to `POST /api/engine/score`; `save` is implied and `notes` is stored with the run). Returns the same `RunDetailDTO` with **status 201**. Rate-limited (30/min/IP); the run row and its alert records commit in one transaction.

```json
{
  "scenarioSlug": "sahyadri-hydro-pad",
  "cycle": 3,
  "gates": { "g1": true, "g2": true, "g3": true, "g4": true, "g5": true },
  "thresholds": { "zStruct": 3.0, "zDiv": 2.5, "minAreaM2": 900 },
  "stress": { "monsoonRain": false, "deadStripe": false },
  "notes": "tightened thresholds for G2 repeatability run"
}
```

Response (201): the `RunDetailDTO` including `savedRunId` and `createdAt`.

---

## `GET /api/runs/[id]` · `DELETE /api/runs/[id]`

**GET** returns one saved run as `{"run": RunDetailDTO}`. 404 `{"error":"Run not found."}` when the id does not exist. Note: for saved runs, per-alert grid details are not persisted — `pixelCount` is 0, `bbox` is zeroed, `pixels`/`profile` are empty arrays — while `metrics`, `centroid` (lat/lon), `confidence`, `areaM2`, `phaseState`, and the run summary are complete.

**DELETE** removes the run and its alert records (cascade). Returns `{"deleted": true, "id": "<id>"}`, or 404. **Guarded**: when the server sets `ADMIN_TOKEN`, requests must carry the matching `x-admin-token` header or they receive 401.

## `POST /api/runs/[id]/replay`

Re-executes the saved run's exact stored configuration against the deterministic kernel — a reproducibility guard verified **server-side, field-by-field**: `beta`, `cueEfficiency`, `alertCount`, `rejectedPx`, and every alert's id/class/phase/confidence/area are compared against the persisted record (`elapsedMs` is wall-clock and excluded). Returns:

```json
{
  "run": { "…": "RunDetailDTO with live grid-fidelity alert data" },
  "verified": true,
  "mismatches": []
}
```

`verified` fails closed — any divergence (or an unavailable verdict) is reported in `mismatches`, never masked. 404 when the run is not found.

---

## `GET /api/runs/[id]/export/[artifact]`

Serves the persisted run's handoff artifact, re-evaluated through the canonical kernel so exports always match the run record.

| `artifact` | Response body | `Content-Type` | `Content-Disposition` |
| --- | --- | --- | --- |
| `spec` | `AGENT_SPEC.md` — downstream agent build brief | `text/markdown; charset=utf-8` | `attachment; filename="AGENT_SPEC_<id>.md"` |
| `geojson` | RFC-7946 `FeatureCollection` of alert polygons | `application/geo+json` | `attachment; filename="tip_and_cue_<id>.geojson"` |
| `config` | `pipeline_config.json` — machine-readable engine/data contract | `application/json` | `attachment; filename="pipeline_config_<id>.json"` |

Errors: 404 `{"error":"Run not found."}`; 400 `{"error":"Unknown artifact. Use spec | geojson | config."}` for any other artifact string.

---

## `GET /api/runs/export`

Full run history as CSV (`text/csv`, `Content-Disposition: attachment; filename="aegis_runs_<date>.csv"`). Accepts the same `scenario`, `cycle`, `from`, `to` filters as the list endpoint. Stable column order:

`run_id, created_at, scenario_slug, scenario_name, cycle, gates_g1…gates_g5, z_struct_min, z_div_min, min_area_m2, monsoon_injected, dead_stripe_injected, beta, cue_efficiency_pct, alert_count, rejected_px, engine_ms, notes`

Cells containing commas, quotes, or newlines are RFC-4180 quoted. Limited to the most recent 200 runs per query.

---

## `POST /api/export/live`

Builds a handoff artifact from a **live (unpersisted)** evaluation — nothing is written to the database. Body mirrors `POST /api/engine/score`, plus an `artifact` field (`spec` | `geojson` | `config`, default `geojson`).

### Request

```json
{
  "scenarioSlug": "ne-corridor-benchmark",
  "cycle": 3,
  "gates": { "g1": true, "g2": true, "g3": true, "g4": true, "g5": true },
  "thresholds": { "zStruct": 2.8, "zDiv": 2.3, "minAreaM2": 600 },
  "stress": { "monsoonRain": true, "deadStripe": false },
  "artifact": "geojson"
}
```

### Response headers by artifact

```
artifact=spec     -> Content-Type: text/markdown; charset=utf-8
artifact=geojson  -> Content-Type: application/geo+json
artifact=config   -> Content-Type: application/json
```

(The live route does not set `Content-Disposition` — browsers and scripts stream it directly; the saved-run export route above adds the attachment headers.)

`artifact=geojson` body (excerpt — full schema in `src/lib/export/geojson.ts`):

```json
{
  "type": "FeatureCollection",
  "name": "AEGIS_SAR_FOPEN_TIP_AND_CUE",
  "metadata": {
    "generated_utc": "2026-12-22T10:41:12.000Z",
    "reference_cycle": "2026-11-06",
    "active_cycle": "2026-12-12",
    "l_band_source": "NASA ASF DAAC L2_GCOV & L2_GUNW (CRID P05036)",
    "s_band_source": "ISRO Bhoonidhi L2_S_GCOV (Baseline v1.4.0, CRID P00500)",
    "joint_observation_only": true,
    "fitted_beta_slope": 0.45,
    "cue_efficiency_pct": 98.79,
    "scenario": "ne-corridor-benchmark",
    "aoi": "NE-CORRIDOR-BENCHMARK"
  },
  "features": [
    {
      "type": "Feature",
      "properties": {
        "cue_id": "CUE-01",
        "classification": "SUB_CANOPY_STRUCTURE",
        "phase_state": "HARDENED_RELOCK",
        "confidence_pct": 98,
        "area_m2": 16800,
        "mean_z_struct": 19.28,
        "mean_z_div": 13.53,
        "mean_coherence_20m": 0.818,
        "delta_l_hh_db": 6.18,
        "delta_s_vol_db": 0.12,
        "recommended_cue_sensor": "Sub-meter X-Band SAR (Capella/Umbra/ICEYE) or High-Res Optical (Cartosat-3)"
      },
      "geometry": {
        "type": "Polygon",
        "coordinates": [[[93.808916, 27.422625], …]]
      }
    }
  ]
}
```

### `GET /api/export/live?slug=…&cycle=N&artifact=…`

Same artifacts via query parameters, using default gates/thresholds (`artifact` defaults to `geojson`, `slug` to `ne-corridor-benchmark`, `cycle` to 3). 400 for an unknown artifact; 404 for an unknown slug.

---

## `GET /api/presets` · `POST /api/presets` · `DELETE /api/presets/[id]`

Saved named gate/threshold combinations for collaborative tuning.

**GET** — `{"presets": [...]}` sorted by name:

```json
{
  "presets": [
    {
      "id": "clxxx…",
      "name": "monsoon-robust",
      "notes": "tight zStruct for high-rain frames",
      "gates": { "g1": true, "g2": true, "g3": true, "g4": true, "g5": true },
      "thresholds": { "zStruct": 3.2, "zDiv": 2.6, "minAreaM2": 800 },
      "createdAt": "2026-12-22T09:12:00.000Z",
      "updatedAt": "2026-12-22T09:12:00.000Z"
    }
  ]
}
```

**POST** — upsert by `name` (2–60 characters; shorter/longer names return 400 `{"error":"Preset name must be 2-60 characters."}`). Body:

```json
{
  "name": "monsoon-robust",
  "notes": "tight zStruct for high-rain frames",
  "gates": { "g2": true, "g5": true },
  "thresholds": { "zStruct": 3.2, "zDiv": 2.6, "minAreaM2": 800 }
}
```

Missing gate keys default to `true`; thresholds are clamped to the same ranges as the score endpoint (`zStruct`/`zDiv` 1–6, `minAreaM2` 100–20000). Returns 201 with `{"preset": {…}}`. `notes` is truncated to 1000 characters.

**DELETE** — removes a preset: `{"deleted": true, "id": "<id>"}`, or 404. Guarded by `ADMIN_TOKEN` exactly like run deletion.

---

## Status-code summary

| Status | When |
| --- | --- |
| 200 | Successful GET/POST evaluation, export, replay, delete |
| 201 | `POST /api/runs` (persisted run), `POST /api/presets` (created/upserted preset) |
| 400 | Invalid JSON body, null/non-object body, missing/invalid `scenarioSlug` or preset `name`, out-of-range threshold, non-boolean gate, fractional `cycle`, unknown export `artifact`, bad query filters |
| 401 | Destructive endpoint without (or with wrong) `x-admin-token` while `ADMIN_TOKEN` is set |
| 404 | Unknown scenario slug, run id, or preset id |
| 409 | Concurrent same-name preset upsert collision (unique name) |
| 413 | Request body over 1 MB |
| 429 | Rate limit exceeded (30 mutating requests/min/IP; `retry-after` header) |
| 500 | Internal engine error, persistence failure, replay failure (all as `{"error": "…"}`) |
| 503 | `/api/health` when the database is unreachable |
