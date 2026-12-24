# CLASSIFICATION.md — AEGIS-SAR candidate classification doctrine

> Deterministic, zero-fabrication mapping from REAL NISAR L-band GCOV candidate
> metrics to analyst-grade class + confidence + ranked hypotheses.
> Tool: `scripts/realdata/classify.py` (Gate-7, runs after `process_pair.py`
> and the Gate-6 geofence audit). Operating tempo of every product below:
> **STRATEGIC PATTERN-OF-LIFE / EOB** (NISAR L1/L2 latency 36–72 h on a 12-day
> exact repeat; no real-time claims, ever).

## 0. The honesty contract

1. **No ground truth from pixels.** A classification is a *ranked
   interpretation* of radar measurements, never a verified fact about what
   exists on the ground. Every hypothesis reasoning string must cite the
   candidate's own numbers (self-checked by `classify.py --selfcheck` with a
   regex against the candidate's metrics).
2. **`INSUFFICIENT_EVIDENCE` is a valid, encouraged outcome.** On the real
   seg-009 case 347/454 candidates (76.4%) receive it — that is the correct
   answer for weak single-pair signatures, not a failure. A confident guess is
   never preferred over an honest "cannot tell from this evidence".
3. **A region label is a factual claim** (LEARNINGS #35). The classifier NEVER
   uses lat/lon to infer a country, a border distance, or a river corridor. It
   reads Gate-6 `geoAudit` verdicts embedded in the artifact only, and treats
   missing geoAudit as *absent evidence* (geo factor = 0, confidence capped).
4. **Recompute every adjective from the artifact's own numbers** (LEARNINGS
   #31): every threshold in the code cites the empirical percentile of the
   REAL seg-009 distribution it was derived from. Nothing is from memory.
5. **Confidence caps over optimism.** Evidence that is absent (no
   multi-epoch persistence, no geo audit) caps confidence below HIGH rather
   than being silently ignored.

## 1. Inputs

Reads a `process_pair.py` stats JSON: `flaggedClusters[]` (id, area_m2,
pixels_100m, lat, lon, mean_dHH_dB, mean_dCPR_dB, mean_Zstruct_std), optional
`geoAudit{clusters[].inCountry, nearestBorder_km, ...}`, optional
`epochPresence{candidates{id: {epoch: Z}}}`, `revisitDays`, `physics.zFlag`.
Regime patches are NOT classified — `process_pair.py` already separated them
as broad surface-state shifts; `REGIME_ARTIFACT` exists only for discrete
candidates sitting exactly on the 50,000 m² separation boundary.

**Units fact (documented, not silently "fixed"):** the fields
`mean_dHH_dB` / `mean_dCPR_dB` carry **MAD-standardized Z units**, not dB —
`process_pair.py` computes them as `dz_hh = z_hh1 - z_hh0` and
`dz_cp = z_cp1 - z_cp0` over MAD Z-scored residual fields. The `_dB` suffix is
a legacy schema mislabel. The classifier works in the native MAD-Z units and
every reasoning string labels them "MAD-Z". The render factory should either
rename the fields or document the units at render time.

## 2. Taxonomy

Signatures are stated in MAD-Z units of the difference fields. On real L-band
data "low HV change" is always RELATIVE to the case distribution (seg-009's
monsoonal river-basin signal makes ΔCPR positive for *every* candidate, min
+0.88 MAD-Z), never an absolute zero.

| Class | Radar signature (L-band DHDH) | Typical hypotheses | Evidence needed for HIGH confidence |
| --- | --- | --- | --- |
| `NEW_HARD_SCATTERER` | ΔHH ≥ +3.14 (case P99) with CPR rise below case P50; HH gain dominates HV | New hard structure, metal-rich change, dihedral/corner reflector construction | ΔHH ≥ case P99 **and** ΔCPR below case P50 **and** epochPersistence: same HH gain re-locks in ≥2 independent epochs **and** Gate-6 in-country |
| `STRUCTURE_OR_FOUNDATION` | ΔHH ≥ +1.17 (case P95), ΔCPR ≤ +3.10 (case P25, "HV stable"), area ≤ 20,000 m² (case P75, compact) | Low structure, foundation pad, hard surfacing without roughness change | same as above with compact footprint and margin ≥ 0.30 over runner-up |
| `VEGETATION_CLEARANCE` | ΔHH ≥ +0.61 (case P90) **and** ΔCPR ≥ +3.67 (case P50; HV dropped relative to HH) | Canopy/bush clearing, wetland vegetation loss exposing brighter rough ground | both gates **and** persistence **and** geo; optical confirmation would be required to separate clearance from burn/scour (not available) |
| `FLOODING_OR_SURFACE_WATER` | ΔHH ≤ −2.06 (case P25) with ΔCPR ≥ +3.10 (case P25) | Standing water, inundated smooth surface, newly formed water body | strong HH loss depth (toward case min −5.12) with CPR rise; persistence across a monsoon-consistent interval; geo context |
| `SURFACE_DISTURBANCE_EXCAVATION` | \|ΔHH\| ≤ 1.28 (case P50 of \|ΔHH\|), ΔCPR in [+3.10, +4.82] (P25–P90), area ≥ 20,000 m² (broad-ish) | Grading, excavation, scarring, roughening without net structure | balanced HH with mid-band CPR on broad footprint; **low** multi-epoch persistence must be demonstrable (a persistent site points to structure instead) |
| `TRACK_OR_BERM_FORMATION` | HH gain with HV stable **plus elongated-cluster geometry** | Track, berm, linear earthwork | **Blocked on current schema**: area/pixels is constant (10,000 m²/block) so elongation is unverifiable — the class stays hypothesis-only until the artifact carries bbox or per-cluster shape moments |
| `RIVERINE_DYNAMIC` | Flooding-like signature **inside a verified water corridor** | Channel migration, sandbar dynamics, bank reworking | primary ONLY when the artifact itself carries verified water context (`geoAudit.context` / verified case class / verified region naming); lat/lon is never used to guess it |
| `REGIME_ARTIFACT` | area ≥ 50,000 m² (discrete max = case P98) **and** Z < 3.95 (case P75) | Tail of a broad surface-state shift, boundary case | escape from this class only via persistence re-lock demonstrating a discrete object |
| `INSUFFICIENT_EVIDENCE` | best signature depth < 0.35, or \|ΔHH\| < 0.996 (case P40) with \|Z\| < 3.45 (case P40), or no class gate satisfied | ranked possibilities only, likelihood capped at "possible" | n/a — escape requires stronger/more-epochs/geo evidence, not interpretation |

Class selection is deterministic: each class has a gate (binary) and a depth
(weighted mean of component depths, documented in code); primary = highest
scoring gated class, ties broken by a fixed priority order;
`REGIME_ARTIFACT` and `RIVERINE_DYNAMIC` are hard-gated as above.

## 3. Confidence rubric

`confidencePct = Σ (weight × factor score)`, factors in `EVIDENCE_FACTORS`:

| Factor | Weight | Score ladder (all steps are seg-009 percentiles) |
| --- | --- | --- |
| `z_magnitude` | 25 | \|Z\| < 3.56 (P50) → 0.25; < 3.95 (P75) → 0.45; < 4.42 (P90) → 0.65; < 4.71 (P95) → 0.80; < 5.21 (P98) → 0.90; else 1.0 |
| `dhh_strength` | 20 | \|ΔHH\| < 1.28 (P50) → 0.20; < 2.10 (P75) → 0.40; < 2.94 (P90) → 0.60; < 3.48 (P95) → 0.80; < 4.20 (P99) → 0.90; else 1.0 |
| `polarimetric_consistency` | 20 | class-signature margin ≥ 0.30 → 1.0; ≥ 0.15 → 0.70; > 0.05 → 0.40; else 0.15 |
| `multi_epoch_persistence` | 15 | independent epochs with \|Z\| ≥ 3.0 in `epochPresence`: 0 → 0.0; 1 → 0.40; 2 → 0.80; ≥ 3 → 1.0; absent → 0.0 |
| `geo_verification` | 10 | geoAudit inCountry true → 1.0; false → 0.30; absent → 0.0 |
| `area_coherence` | 10 | discrete baseline 0.4; +0.4 compact (≤ 20,000 m² = P75); +0.2 strictly inside discrete range (< 50,000 m²) |

Bands: **HIGH ≥ 70**, **MODERATE 45–69**, **LOW < 45**.

Honesty caps (applied after summation, listed per-candidate in
`confidenceCaps`):
- `INSUFFICIENT_EVIDENCE` primary → ≤ 40 (always LOW).
- No `epochPresence` (single pair) → ≤ 68: HIGH is unreachable without an
  independent-epoch re-lock.
- No `geoAudit` in artifact → ≤ 62: border relevance is unverified.

Consequence for seg-009 (single pair, no geoAudit, no epochPresence): the
maximum reachable confidence is 62 — **nothing on this artifact can be HIGH,
by design**. The 24-day revisit (cycles 033→035) also means any "persistence"
claim would need cycle 034/036 processing (dual-period rule, Gate-3).

## 4. Threshold derivation (REAL seg-009, n = 454)

Computed from `data/real/out/real_seg009_stats.json` flaggedClusters, not
invented:

- `mean_Zstruct_std`: P40 3.45, P50 3.56, P75 3.95, P90 4.42, P95 4.71,
  P98 5.21, P99 5.44, max 6.91.
- `mean_dHH_dB`: P5 −3.309, P25 −2.06, P50 −1.138, P75 −0.248, P90 +0.614,
  P95 +1.174, P99 +3.141, max +9.492, min −5.118; \|ΔHH\| P40 0.996,
  P50 1.279, P75 2.097, P90 2.939, P95 3.479, P99 4.201.
- `mean_dCPR_dB`: **positive for all 454 candidates** — min +0.879,
  P10 +2.697, P25 +3.096, P50 +3.671, P90 +4.816, P95 +5.092, max +6.317.
  Quadrants: HH−/CPR+ 369, HH+/CPR+ 85, HH−/CPR− 0, HH+/CPR− 0 — the
  monsoonal wet-surface background that makes this case the
  `RIVERINE_CONFOUNDER_LIBRARY`.
- `area_m2`: quantized to 100 m blocks (10,000 m² each): P60 10,000,
  P75 20,000, P90 30,000, P95 40,000, P98 50,000 (max). The physics floor
  `minClusterArea_m2 = 600` never binds at 100 m blocking — it only matters
  if a future render emits smaller blocks.

## 5. Limitations (state these with every product)

1. **12–24 d revisit gap.** Changes faster than the revisit are sampled once;
   slow changes need many cycles. A single pair cannot distinguish
   construction from seasonal surface state.
2. **No optical confirmation.** No cross-sensor (optical/thermal) corroboration
   exists in the pipeline; vegetation clearance vs. burning vs. scour is not
   separable from L-band dual-pol alone.
3. **L-band only.** S-band (ISRO Bhoonidhi) is DNS-geo-gated from non-India
   egress (verified: `nrsc.gov.in` SERVFAIL on public DoH) — no S-band
   discovery until an India-egress proxy exists. Dual-frequency texture
   discrimination is unavailable.
4. **No multi-epoch persistence in this artifact** (`epochPresence` absent);
   persistence factor = 0 and confidence capped at 62 for every seg-009
   candidate.
5. **No geoAudit embedded in this artifact**; Gate-6 (geoBoundaries IND/ADM0,
   sha256-recorded) ran at case level (OUT_OF_COUNTRY, ~724 km from the Indian
   mainland border) but per-candidate verdicts are not in the stats JSON.
6. **Degenerate morphology proxy.** `area_m2 = pixels_100m × block area` by
   construction, so the area/pixels "elongation proxy" is constant
   (10,000 m²/block, zero variance) and carries no shape information.
   `TRACK_OR_BERM_FORMATION` is therefore hypothesis-only. Fix at the render
   factory: emit bbox (or per-cluster second moments) per cluster.
7. **Cluster means only.** Mixed-sign structure *within* a cluster (e.g. cut
   and fill in the same 100 m block group) is not measurable from
   `mean_dHH_dB`; per-cluster sign fractions would be needed.
8. **Coordinate centroids on the 100 m grid**; per-candidate geolocation
   precision is bounded by block size, far below Gate-6 boundary precision.

## 6. Metric gaps found in the stats JSON schema (for the render factory)

1. `geoAudit` absent → add `geoAudit.clusters[]` (id, inCountry,
   nearestBorder_km) from `geofence_audit.py`; the classifier reads it
   as-is.
2. `epochPresence` absent → add per-candidate epoch Z map once pairs 034→036
   exist; unlocks the persistence factor and uncaps HIGH.
3. `region: null` → a region label is a factual claim (LEARNINGS #35): embed
   the verified naming from `geo_proof.py` output or leave null.
4. `mean_dHH_dB` / `mean_dCPR_dB` are MAD-Z, not dB → rename (e.g.
   `mean_dZHH`, `mean_dZCPR`) or document units at render time.
5. `area/pixels` elongation proxy is degenerate → emit `bbox_m` or shape
   moments; also emit per-cluster sign fractions for mixed-sign detection.
6. `minClusterArea_m2 = 600` is unreachable at 100 m blocks (min observed
   candidate = 10,000 m²) → document or make block size explicit in the
   artifact (`grid.pixelM × DOWNSAMPLE`).
7. `x_km`/`y_km` plot coordinates present in `process_pair.py` output were
   missing from the archived `src/data/realSeg009Stats.json` copy — the
   repo-canonical restore at `data/real/out/real_seg009_stats.json` inherits
   that gap (maps still render from the PNG artifact).

## 7. Case read of seg-009 (what the classifier actually said)

454 real candidates: 347 `INSUFFICIENT_EVIDENCE` (76.4%), 52
`FLOODING_OR_SURFACE_WATER`, 32 `SURFACE_DISTURBANCE_EXCAVATION`, 13
`STRUCTURE_OR_FOUNDATION`, 8 `REGIME_ARTIFACT`, 1 `VEGETATION_CLEARANCE`,
1 `NEW_HARD_SCATTERER`, 0 `TRACK_OR_BERM_FORMATION` / `RIVERINE_DYNAMIC`
(blocked on missing evidence, not on absence of signal). Bands: 79 MODERATE,
375 LOW, 0 HIGH. This matches the case's verified role: a river-basin
confounder library (Ayeyarwady lowlands, Myanmar — Gate-6/geo-proof verdict),
kept for gate calibration against natural false positives, never to be
presented as a border finding. The flagship id 6 (ΔZ_HH +9.49, Z 6.91,
1 ha) classifies `NEW_HARD_SCATTERER` at 58% MODERATE — the margin penalty
(0.04 between hard-scatterer and low-structure readings) is honest: one pair
cannot separate "new hard scatterer" from "compact low structure" without
persistence.
