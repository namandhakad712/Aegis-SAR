# AEGIS-SAR v5 — Sovereign Agentic OS for L-Band SAR Intelligence

**Live workstation:** https://namandhakad712.github.io/Aegis-SAR/
**Old v4 tree (archived):** branch `legacy-archive`

AEGIS-SAR v5 is a three-plane sovereign system for detecting and validating
man-made change from real NISAR L-band SAR, built for non-technical commanders
and adversarially audited by design:

```text
PLANE 1  Harness-native sovereign swarm (AGENTS.md + state/ + role cards)
PLANE 2  Deterministic physics engine (engine/ — Python 3.12, zero ML, zero LLM)
PLANE 3  Commander-grade 3D tactical UI (web/ — Vite + React 19 + MapLibre 3D)
```

## What is verified green right now

| Capability | Proof |
|---|---|
| Deterministic 10-20 m windowed SAR physics (DHDH/QPDH mode-aware, annulus detrend + MAD Z with scale floor, interior-masked clustering, Gates 0-7, geofence vs golden geoBoundaries ADM0, GUNW coherence + fail-closed persistence doctrine) | `python3 -m engine.cli selftest` → 13/13 ALL GREEN; `python3 -m pytest engine/tests -q` → 12 passed, 2 credential-blocked skips |
| Per-cluster Gate 3 doctrine: a two-epoch pair without GUNW abstains EVERYTHING; re-lock evidence is granted per cluster, never run-level | selftest `pipeline_no_gunw` (0 alerts, fail-closed) + `pipeline_with_gunw` (exactly 1 HARDENED_PAD) |
| 3D tactical workstation: full-bleed MapLibre 3D terrain globe, Three.js confidence beacons, GSAP fly-to, sector pills, 4D timeline dock, 3-tab case drawer (plain-English brief / before-after swipe / physics audit), honest AWAITING INTEL state | `cd web && npm run build && npm test` → build + vitest 13/13; browser QA 1440/1280/375 px, zero console errors, zero overflow |
| Anti-cheat machinery: SHA-256 receipt oracle, golden-test hash lock, secret firewall, zero-synthetic-in-prod manifest audit | `python3 scripts/verify_receipt.py --task T1-ENGINE` (re-runs tests independently) — all receipts PASS |
| 10-role swarm charters compiled to Claude Code + Codex harness cards (zero drift) | `python3 swarm/compile_harnesses.py --check` |
| CI + deploy: build, unit contract tests, force-push dist to gh-pages | `.github/workflows/deploy-site.yml` |
| Orbital tasking: Gate-0 CMR hunt with GUNW-first pairing | `state/scout/scout_hunt.json` — 27 GUNW-validated runnable pairs over public benchmark AOIs, zero bytes wasted |

## Current honest status: AWAITING INTEL

The live console intentionally renders **zero synthetic intelligence**
(Constitution Law 2). Real NISAR granule runs are staged and ready
(`scripts/ops_data_run.py`) but **blocked on B-001** — the Earthdata JWT was
destroyed by a sandbox wipe mid-campaign and must be re-issued by the operator.
See `state/BLOCKERS.md` for the exact two-command resume path.

The public benchmark watchlist (civilian dual-use construction proxies + three
negative-control confounder zones) lives in `config/aois/public_benchmarks.geojson`.
Surveillance targeting of active military facilities is forbidden in this
repository (Law 5, OPSEC dual-profile).

## Operating the system

```bash
# boot any vision-capable agent harness (Claude Code / Codex CLI) at repo root:
#   it reads AGENTS.md + state/STATE.json, picks ONE ticket, and runs.

# autonomous loop:
./scripts/ralph_loop.sh --harness claude --mode sprint --max-iters 25

# completion oracle (the only "done" that counts):
python3 scripts/verify_receipt.py --task <ticket_id>
```

Full doctrine: `AGENTS.md` — the sovereign constitution.
Ops detail: `docs/OPS_RUNBOOK.md`. Scars: `LEARNINGS.md`.
