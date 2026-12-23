# py-aegis — AEGIS-SAR v3.0 Python physics + autonomous pipeline

Python side of the platform, governed by `docs/AEGIS_SAR_V3_INTEGRATION_SPEC.md`
(the binding engineering contract). NumPy/SciPy kernels stay decoupled from
FastAPI I/O. Physics is deterministic — no `Math.random`, no fake telemetry.

## Layout (spec §1)
- `rfi/` Channel 1: schema-safe RFI extraction + bearing triangulation (GDOP)
- `core/` v2.6 FOPEN physics + 5 confounder gates (ported contracts)
- `fusion/` Channel 3: Bayesian RF-to-20m-Pad coupler
- `autonomous/` Loop B: orbit scheduler, drift watchdog, feedback store
- `api/` FastAPI server (`/v3/*` routes, strict Pydantic RFC-7946 GeoJSON)
- `tests/` pytest verification gates (spec §4.1 — 3-retry self-heal, no weakened thresholds)

Run the full gate: `python -m pytest aegis-sar/py-aegis/tests -q`
