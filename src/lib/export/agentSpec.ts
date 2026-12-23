/**
 * Master AI Agent build specification export (AGENT_SPEC.md).
 * A self-contained production build prompt encoding the exact ingestion
 * contract, physics formulas, 5 confounder gates, and unit-test
 * obligations for a downstream coding agent building the live
 * ASF + Bhoonidhi backend.
 */

import type { EngineParams, ScenarioConfig } from '@/lib/physics/types';

import { ENGINE_VERSION } from './pipelineConfig';

export function buildMasterAgentSpec(
  params: EngineParams,
  cfg: ScenarioConfig,
  opts?: { activeCycleDate?: string }
): string {
  const { thresholds } = params;
  const activeDate = opts?.activeCycleDate ?? '2026-12-12';

  return `# AI AGENT PRODUCTION BUILD SPEC: AEGIS-SAR (Dual-Band L+S FOPEN Tip-and-Cue Engine)

## 1. Mission & Legal Scope
Build a production Python backend + REST API implementing the physics verified in the AEGIS-SAR platform (engine v${ENGINE_VERSION}, benchmark AOI: ${cfg.aoiName}).
- **Data Sources**: Official public NASA ASF DAAC (L-band) + ISRO Bhoonidhi API (S-band).
- **Legal Guardrail**: Benchmark and validate strictly on civilian dual-use proxies (mountain highway cuts, hydro/telecom pads under canopy, forest encroachment). Do NOT hardcode or publish sensitive military installation coordinates.

## 2. Exact HDF5 Data Ingestion Contract
1. **NASA ASF (\`asf_search\`)**:
   - Query Validated \`L2_GCOV\` and \`L2_GUNW\` strictly with \`CRID = P05036\` and \`JOINT_OBSERVATION = True\`.
   - Never mix Ascending and Descending passes in subtraction; stack strictly by \`(Track, Frame, OrbitDirection)\`.
   - Extract 20m coherence from \`/science/LSAR/GUNW/grids/frequencyA/wrappedInterferogram/HH/coherenceMagnitude\` (NOT the 80m unwrapped layer) and decode the 3-digit \`WRS\` mask (\`W==0, R>0, S>0, mask!=255\`).
2. **ISRO Bhoonidhi API**:
   - Pull same-pass \`L2_S_GCOV\` (\`Baseline v1.4.0, CRID P00500\`).
   - Support both Dual-Pol (\`HHHH, HVHV\`) and Compact-Pol (\`RHRH, RVRV, RHRV\`). For Compact-Pol, compute the Stokes vector (g0..g3) and Raney m-chi upper-canopy volume power: P_v,S = g0 * (1 - m).
   - Mask out S-SAR SweepSAR azimuth transmit dead-range stripes (zero/NaN intensity).

## 3. Core Physics Formulas (Implement in \`core/physics.py\`)
- **Regional Rain Detrend (Gate 2)**: Subtract a 2 km rolling median/annulus background from dL_HH, dL_HV, dCPR_L, dS_total, dS_vol, and d(rho_20m).
- **Dynamic Beta Fit**: Regress detrended dL_HH on dS_total over undisturbed background pixels (clamped [0.45, 1.25]) to compute sub-canopy divergence: D_div = dL_HH - beta * dS_total.
- **MAD Z-Scoring**: Compute robust Z_struct = Z(dCPR_L) + 0.5 * Z(dL_HH), Z_div, and Z_coh.
- **Active Tuned Thresholds (from this platform run)**:
  - \`z_struct_min = ${thresholds.zStruct}\`
  - \`z_div_min = ${thresholds.zDiv}\`
  - \`min_area_m2 = ${thresholds.minAreaM2}\`

## 4. Mandatory 5 Confounder Gates (Implement in \`core/gates.py\`)
1. **Gate 1 (Geometry & Dead-Range)**: Drop DEM slope > 30 deg, incidence outside [20, 55] deg, \`numberOfLooks < 4\`, water, and S-SAR dead-range stripes.
2. **Gate 2 (Weather Detrend)**: 2 km annulus subtraction; reject frame if > 25% exceeds 2.5 sigma.
3. **Gate 3 (2-Cycle Persistence)**: Require cluster persistence across >= 2 consecutive 12-day cycles (24-36 days) OR Coherence Drop (rho < 0.48) -> Hardened Re-Lock (rho >= 0.62) transition.
4. **Gate 4 (OSM & Land-Use Mask)**: Exclude buffered OSM highways/rivers (40 m) and ESA WorldCover cropland (class 40).
5. **Gate 5 (Morphology & Cross-Orbit Vote)**: Connected-component area >= ${thresholds.minAreaM2} m^2; classify elongated low-fill clusters as \`LINEAR_CORRIDOR_CUT\`, compact high-Z_struct intact-canopy clusters as \`SUB_CANOPY_STRUCTURE\`, and dual-band canopy drops as \`CANOPY_CLEARING_PAD\`.

## 5. Required Repository Deliverables
- \`ingest/asf_client.py\` & \`ingest/bhoonidhi_client.py\` (automated same-pass matching + 20m UTM rasterio co-registration)
- \`core/physics.py\`, \`core/gates.py\`, \`core/cluster_export.py\` (outputs RFC-7946 GeoJSON matching the platform schema)
- \`api/server.py\` (FastAPI serving live GeoJSON alerts + COG tiles)
- \`tests/test_adversarial.py\` (unit tests proving +3 dB monsoon rainstorm, S-SAR dead-range stripe, and 1-cycle transient burst yield 0 false alerts)

## 6. Reference Platform Endpoints (this platform, live contract to mirror)
- \`GET  /api/health\` — service + engine heartbeat
- \`GET  /api/scenarios\` — benchmark scenario registry
- \`POST /api/engine/score\` — server-side physics evaluation (same kernel, JSON in/out)
- \`GET  /api/runs\` / \`POST /api/runs\` / \`GET /api/runs/{id}\` — persisted detection runs
- \`GET  /api/runs/{id}/export/{spec|geojson|config}\` — saved-run handoff artifacts
- \`POST /api/export/live\` — live (unpersisted) handoff artifacts

Reference active cycle for this export: ${activeDate} (AOI ${cfg.aoiName}, Track ${cfg.track}, Frame ${cfg.frame}).
`;
}
