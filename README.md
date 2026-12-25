# AEGIS-SAR v6 — Courtroom-Verified 10 m Detection Console

**LIVE:** https://namandhakad712.github.io/Aegis-SAR/

> **v6 mission (2026-12-25):** 11 AOIs, 913 km² scanned at native 10 m,
> 2 negative controls with **0 false alarms**, **5 courtroom-verified
> findings** (prosecutor-vs-skeptic vision court on real pixels), three-view
> console (3D globe / Evidence Gallery / Swarm Telemetry treemap). The 200 m
> mudflat/dune era is archived on `archive/v5-legacy-200m`. Full mission
> record: [docs/V6_MISSION.md](docs/V6_MISSION.md).

---

# AEGIS-SAR — FOPEN Border SAR Tip-and-Cue

**Live product:** https://namandhakad712.github.io/Aegis-SAR/ (military-4
OPS console + landing)
**Old v4 archive (water-basin dossiers, retired):** branch `legacy-archive`

AEGIS-SAR detects **military-activity change** from real NASA-ISRO NISAR
L-band GCOV products (ASF distribution) over Indian border corridors, with a
zero-fabrication evidence doctrine: every number in every product comes from
real HDF5 pixels or the live CMR catalog, or renders as an honest empty state.

## What the platform actually is

| Plane | Contents |
|---|---|
| **Real-data staged pipeline** | `scripts/realdata/` — CMR hunt → pair picking → staged full-frame processing (4.4–7 GiB granules staged one at a time into 200 m block grids) → pair physics (annulus detrend + MAD-Z + ΔZstruct clustering) → Gate-6 geofence → deterministic Gate-7 military-4 classifier → render stack → OPS manifest |
| **OPS console (deployed product)** | `gallery/` — static, dependency-light (Leaflet + vanilla JS; three.js lazy) map-centric analyst workstation: 12 border sectors, case dossiers, per-finding before/after crops, HH/HV/composite/ΔZ views, 3D radar relief, honest provenance |
| **Next.js workstation + Python engine (repo app)** | `src/`, `py-aegis/` — the v3 interactive workstation (scenario engine, runs service, export) and the RFI/fusion research modules; CI-tested, not the deployed product |

## Verified capability (everything below is reproducible from this repo)

| Capability | Proof |
|---|---|
| Staged full-frame pair engine on REAL granules | `data/real/staged/*.npz` (6 staged epochs, committed) → `python3 scripts/realdata/pair_from_staged.py --t0 … --t1 …` (offline, no re-download) |
| Military-4 taxonomy, zero water/vegetation/riverine findings | `scripts/realdata/classify.py` (Gate-7 v2.0.0) — `--selfcheck` green on all 3 cases; `docs/CLASSIFICATION.md` |
| Flagship round: 3 border-corridor cases, 239 military findings | `data/real/cases/*_stats.json` + live OPS console — rann_kutch (143 SURFACE_DISTURBANCE, 376/509 in-country, median 9.8 km from boundary), thar (42), ladakh (12 NEW_HARD_SCATTERER + 42) |
| Gate-6 geofence: geoBoundaries IND ADM0, per-cluster verdict | `scripts/realdata/render_stack.py::geofence_audit` + `data/real/audit/` (sha256-provenance boundary) |
| Operator vision audit (model QA, never a re-grade) | `data/real/cases/*_vision_audit.json` — 24/24 top findings audited, 7 CHANGE_CONFIRMED / 17 NO_VISIBLE_CHANGE, disclaimers embedded |
| 12-zone live-CMR border inventory (1,868 granules) | `data/real/border_sweep_v4/` + `gallery/data/sweep_layers.js` (sweep v4, self-checked) |
| Honest confounder labeling | thar/ladakh windows are labeled OUT-OF-COUNTRY RIVERINE/REGIONAL CONFOUNDER (0/791, 0/1049 in-country) — never presented as border findings |
| App test suite | `npm test` (vitest), `npm run smoke`; CI: `.github/workflows/ci.yml` |

## Military-4 taxonomy (operator directive)

Findings are limited to **NEW_HARD_SCATTERER · STRUCTURE_OR_FOUNDATION ·
SURFACE_DISTURBANCE_EXCAVATION · TRACK_OR_BERM_FORMATION**. Water,
vegetation, riverine and regime signatures are computed (real physics) but
demoted to `classification.context` — they can never appear as findings. A
military FINDING must pass its class gate, outrank every gated context class
(ties demote), clear the 0.35 depth floor and the weak-magnitude gate. Full
doctrine, thresholds and per-case reads: `docs/CLASSIFICATION.md`.

## Operating the pipeline

```bash
# 1) task/pair selection (live CMR) — already materialized:
#    data/real/pick/{thar_jaisalmer,ladakh_leh,rann_kutch}_plan.json
# 2) staged round (downloads 4.4-7 GiB granules one at a time, stages to npz):
bash scripts/realdata/run_staged_round.sh          # thar → ladakh → rann
# 3) pair engine per case (offline once staged):
python3 scripts/realdata/pair_from_staged.py \
  --t0 data/real/staged/rann_kutch_c035.npz --t1 data/real/staged/rann_kutch_c037.npz \
  --case-id rann_kutch_c035_c037 --zone rann_kutch
# 4) OPS manifest + gallery assets:
python3 scripts/realdata/build_ops_manifest.py
# 5) deploy gallery/ to gh-pages:
bash scripts/realdata/deploy_ghpages.sh
```

New granule acquisition needs an Earthdata token (operator-issued); the
committed staged grids allow the entire pair/classify/render/deploy chain to
run offline.

## Doctrine and scars

- `AGENTS.md` — orchestrator contract (swarm roles, S0–S9 pipeline, red lines)
- `LEARNINGS.md` — every scar that produced a rule in this repo
- `docs/CLASSIFICATION.md` — the military-4 taxonomy, thresholds, case reads
- `docs/PHYSICS.md`, `docs/API.md`, `docs/DEPLOYMENT.md` — engine contracts

Operating domain: **open, civilian satellite data only.** Surveillance
targeting of active military facilities is forbidden (OPSEC dual-profile).
