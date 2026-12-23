# AEGIS-SAR Physics & Engineering Reference

Engine **v3.0.0** (`src/lib/export/pipelineConfig.ts`, `ENGINE_VERSION`). Every constant below is quoted from the source; file anchors are given per section so engineers can cross-check. The kernel is pure, dependency-free TypeScript (`src/lib/physics/**`) — no I/O, no DOM, no framework imports — which is what makes runs bit-reproducible across browser, Node, and vitest.

Contents: [Grid geometry](#1-grid-geometry) · [Cycle stack](#2-cycle-stack-t0t3) · [Layer model](#3-layer-model) · [Scene synthesis](#4-scene-synthesis-procedural-benchmark-generator) · [Delta computation](#5-delta-computation) · [Stress injections](#6-stress-injections-adversarial-mode) · [Gate 1](#7-gate-1--geometry--dead-range-mask) · [Gate 2](#8-gate-2--regional-detrend--dynamic-fit) · [MAD Z-scoring](#9-mad-z-scoring) · [Pixel classification](#10-pixel-classification) · [Gate 3](#11-gate-3--temporal-persistence) · [Gate 5](#12-gate-5--connected-components--morphology) · [Phase states](#13-phase-state-machine) · [Confidence & cue efficiency](#14-confidence-scoring--cue-efficiency) · [Alert outputs](#15-alert-outputs)

---

## 1. Grid geometry

Anchors: `src/lib/physics/types.ts:10-13`

| Constant | Value | Meaning |
| --- | --- | --- |
| `GRID_W` | 160 px | East-West extent |
| `GRID_H` | 120 px | North-South extent |
| `PIXEL_M` | 20 m | Nominal NISAR L2-GCOV / GUNW wrapped-interferogram posting |
| `N_PIX` | 19,200 | 160 × 120 |

The scene covers **3,200 m × 2,400 m (3.2 km × 2.4 km)**. Backscatter arrays are radiometrically terrain-corrected **linear power (gamma0)**; dB conversion happens only after spatial multilooking (`linToDb`, `dbToLin` in `src/lib/physics/scene.ts:24-30`, floor `1e-6` on the linear-to-dB path).

Geographic mapping (`src/lib/physics/scene.ts:267-268`, used in `engine.ts:490-492` and `export/geojson.ts`):

```
degPerMLat = 1 / 111320
degPerMLon = 1 / (111320 * cos(originLat))     // longitude widens toward the equator
lat = originLat − py · PIXEL_M · degPerMLat    // py grows southward
lon = originLon + px · PIXEL_M · degPerMLon    // px grows eastward
```

## 2. Cycle stack (T0..T3)

Anchor: `src/lib/physics/types.ts:27-56` (`CYCLES`)

Four consecutive passes on the 12-day NISAR repeat orbit:

| Cycle | Code | Date | Label | Scenario content |
| --- | --- | --- | --- | --- |
| 0 | T0 | **2026-11-06** | Baseline | Validated baseline pass (CRID P05036 + S2 P00500). Undisturbed forested ridge, river corridor, known highway. |
| 1 | T1 | **2026-11-18** | Prep +12d | Early earthmoving; coherence drops. A 1-cycle transient wind/moisture burst exercises Gate 3. |
| 2 | T2 | **2026-11-30** | Build +24d | Sub-canopy metallic/concrete compound erected under intact trees (L-HH +6 dB, S-Vol unchanged). Pad and road cut expand. Cropland harvest fires (S-band drop). |
| 3 | T3 | **2026-12-12** | Relock +36d | Hardened phase: structure coherence re-locks (ρ → 0.81) while double-bounce stays elevated. Full tip-and-cue lock. |

Every evaluation differences the selected cycle against **T0** (`engine.ts:133-134`: `base = cyclesData[0]`, `curr = cyclesData[cycleIdx]`). Cycle 0 against itself produces zero alerts by construction (verified by test: `engine.test.ts`, "cycle 0 baseline").

## 3. Layer model

Anchors: `src/lib/physics/types.ts:295-306` (`CycleGrids`), `scene.ts:139-258`

| Array | Physical layer | Units/model |
| --- | --- | --- |
| `L_HH` | ASF L-band GCOV co-pol (HHHH) | linear γ₀ power |
| `L_HV` | ASF L-band GCOV cross-pol (HVHV) | linear γ₀ power |
| `S_TOT` | ISRO S-band compact-pol Stokes **g₀ = RHRH + RVRV** (total power) | linear power |
| `S_VOL` | Raney m-χ **upper-canopy volume power P_v = g₀ · (1 − m)** | linear power |
| `COH` | 20 m GUNW wrapped-interferogram coherence magnitude ρ | unitless [0.05, 0.99] |

Compact-pol decomposition (`scene.ts:250-253`): the degree of polarization `m` is synthesized per land cover, clamped to [0.05, 0.95], and `S_VOL = S_TOT · (1 − m)` — low `m` in dense canopy yields high volume power. The dual-band premise: **L-band penetrates canopy** (sees sub-canopy structure), **S-band mostly bounces off the upper canopy skin**, so a genuine sub-canopy change moves L but not S_vol, while a moisture/weather event moves both — the basis of the divergence statistic.

## 4. Scene synthesis (procedural benchmark generator)

Anchors: `src/lib/physics/prng.ts` (mulberry32 + smooth value noise), `scene.ts:47-277`, `scenarios.ts`

`buildScene(config)` is fully deterministic: per cycle `c`, the PRNG is seeded `mulberry32(seedBase + c · 777)` (`scene.ts:121`). Terrain uses five smooth value-noise fields (`terrainSeeds`: demLow, demMid, canopy, cloud, cloudDetail). Land-cover signatures (dB, before speckle; `scene.ts:139-174`):

| Cover | L-HH | L-HV | S-TOT | m | ρ |
| --- | --- | --- | --- | --- | --- |
| Dense forest | −9.4 | −14.6 | −8.2 | 0.24 | 0.78 |
| Water | −22.5 | −27.5 | −21.0 | 0.85 | 0.14 |
| OSM road | −13.5 | −21.0 | −13.0 | 0.75 | 0.84 |
| Layover scarp | −2.2 | −9.5 | −3.0 | 0.6 | 0.28 |
| Cropland (pre/post harvest) | −12.0 | −18.5 | −9.5 | 0.32 → 0.68 | 0.65 / 0.34 at T2 |

Multilooked speckle is `(rand()+rand()−1) · 0.65` dB (L), `· 0.7` (S), `· 0.05` (ρ) — approximating ENL ≈ 12, σ ≈ 0.6 dB (`scene.ts:133-136`).

Embedded benchmark targets (`scene.ts:176-247`) — the ground truth the detector must recover:

- **Sub-canopy structure** (rect): T1 lhh +2.6 dB, ρ 0.32 (prep); T2 lhh +5.9 dB, stot +0.25, ρ 0.38 (erected); T3 lhh +6.3 dB, stot +0.2, **ρ 0.82 (re-lock)**.
- **Clearing pad** (circle): T1 lhv −2.4, stot −2.6, ρ 0.29; T2 lhh −1.6, lhv −5.2, stot −5.4, ρ 0.22; T3 lhv −5.4, stot −5.6, **ρ 0.67 (stabilized gravel/concrete)**.
- **Linear corridor cut** (progressing centerline): cut pixels lhh −0.7, lhv −4.2, stot −4.4, m 0.68, ρ 0.26; at T3 the western half re-locks to ρ 0.58 (`relockX`).
- **Confounder traps**: a 1-cycle transient burst (lhh +4.8 dB, ρ 0.35) that Gate 3 must kill; OSM-road maintenance (lhh +5.4 dB, ρ 0.3) that Gate 4 must suppress.

Three registered scenarios (`scenarios.ts`): `ne-corridor-benchmark` (bit-exact replica of the v2.6 prototype scene, Eastern Himalayan forestry benchmark), `sahyadri-hydro-pad` (Western Ghats hydro pad), `monsoon-delta-basin` (Brahmaputra-adjacent floodplain — harshest monsoon/harvest confounder environment).

## 5. Delta computation

Anchor: `src/lib/physics/engine.ts:150-199` (`evaluatePair`)

All deltas are current-minus-baseline, computed **in dB** for power layers and directly for coherence:

```
dLhh[i]  = dB(curr.L_HH + rainBoostL)       − dB(base.L_HH)
dLhv[i]  = dB(curr.L_HV + 0.7·rainBoostL)   − dB(base.L_HV)
dCPR[i]  = (lhh1 − lhv1) − (lhh0 − lhv0)     // change in the co/cross-pol (double-bounce CPR) ratio, dB
dStot[i] = dB(curr.S_TOT + rainBoostS)      − dB(base.S_TOT)
dSvol[i] = dB(curr.S_VOL + 0.9·rainBoostS)  − dB(base.S_VOL)
dCoh[i]  = base.COH[i] − curr.COH[i]         // POSITIVE = coherence dropped
```

## 6. Stress injections (adversarial mode)

Anchor: `src/lib/physics/engine.ts:115-120, 154-186`

Both injections are request-scoped (`stress` config) and only applied to the current-cycle evaluation (`runDetectionEngine` evaluates the previous cycle stress-free, `engine.ts:328-329`):

- **Monsoon rain cell** — Gaussian center (118, 76) px, radii (34, 28) px, amplitude exp(−(rx²+ry²)): +2.9 dB L, +3.2 dB S, coherence −0.14 at the core; applied for cycle > 0.
- **S-SAR dead stripe** — columns x ∈ [98, 102]: S_TOT forced to −32 dB, S_VOL to −34 dB. If Gate 1 is off, the plunge fakes a massive L−β·S divergence inside the stripe; with Gate 1 on, those pixels are invalid.

## 7. Gate 1 — geometry & dead-range mask

Anchor: `src/lib/physics/engine.ts:172-174`

A pixel is invalid when `isLayover[i]` (synthesized slope > 30°, `scene.ts:101`), `isWater[i]`, or it lies in the (injected) S-SAR dead-range stripe. Gate 1 off ⇒ nothing is masked. Invalid pixels are excluded from every downstream statistic.

## 8. Gate 2 — regional detrend + dynamic β fit

Anchors: `src/lib/physics/engine.ts:39-87` (`fastRegionalBg`), `202-266`

**Detrend.** Each delta layer gets a local background mean subtracted, computed with an O(N) integral image over a square window of radius **22 px** (a (2·22+1) = 45 px ≈ 880–900 m window at the 20 m posting — the integral-image annulus approximation of the **~2 km regional weather/moisture detrend**; the exported live-pipeline contract pins `window_km: 2.0`, `pipelineConfig.ts:47`). Invalid pixels are excluded from the window mean (`fastRegionalBg` masks by `validMask`). This is what makes a uniform monsoon moisture jump vanish: it is absorbed into the local background.

**Dynamic β(L,S) fit.** On the detrended fields, an OLS regression of `dL_HH` on `dS_total` over "undisturbed" pixels — subsampled every 3rd pixel, keeping only valid pixels with `|dS_total| < 4.5` and `|dL_HH| < 4.5` (`engine.ts:241-252`):

```
nFit > 50 required, else fallback β = 0.85
β = clamp( cov(dS, dL) / (var(dS) + 1e-4),  0.45,  1.25 )
```

**Sub-canopy divergence** (`engine.ts:262-266`):

```
D_div = dL_HH − β · dS_total        // detrended values
```

A real sub-canopy change moves L without moving S ⇒ D_div ≫ 0; a moisture event moves both bands together ⇒ D_div ≈ 0. The β fit is per-evaluation, so the statistic self-calibrates to the frame's moisture regime.

## 9. MAD Z-scoring

Anchor: `src/lib/physics/engine.ts:89-109` (`computeMadZ`)

Every detrended field is robustly normalized. The median/MAD is estimated on every 2nd valid pixel (≈ 9,600 samples; if fewer than 10 valid samples the Z array is all-zero):

```
med = median(sample)
mad = 1.4826 · median(|sample − med|) + 1e-4     // MAD → σ estimate; +1e-4 guards div-by-zero
Z[i] = valid[i] ? (x[i] − med) / mad : 0
```

Composite structure score (`engine.ts:274-277`):

```
Z_struct = Z(dCPR) + 0.5 · Z(dL_HH)     // double-bounce CPR surge, amplified by co-pol brightening
Z_div   = Z(D_div)                      // dual-band sub-canopy divergence
Z_coh   = Z(dCoh)                        // 20 m coherence drop
```

## 10. Pixel classification

Anchor: `src/lib/physics/engine.ts:279-295`

Applies only to valid pixels at cycles ≥ 1 (cycle 0 has no deltas by construction). **Gate 4** (`g4`, `engine.ts:288`) first excludes known OSM highways and cropland — a land-use veto that suppresses road-maintenance and harvest false cues.

With default thresholds `zStruct = 2.8`, `zDiv = 2.3` (user-tunable to [1, 6] and [100, 20000] m² via the API):

```
SUB_CANOPY  : Z_struct > zStruct  AND  Z_div > zDiv  AND  |dS_vol| < 1.8
              // strong double-bounce + divergence, S canopy skin basically unmoved (±1.8 dB)
CLEARING    : dL_hv < −1.9  AND  dS_vol < −1.9  AND  ( Z_coh > 1.8  OR  dL_hv < −3.2 )
              // woody volume stripped in BOTH bands, with a coherence drop or a deep HV crash
```

Class 1 = sub-canopy, class 2 = clearing, 0 = background. The clearing test needs no Z threshold because a canopy removal is a large absolute physical event, not a statistics-dependent one.

## 11. Gate 3 — temporal persistence

Anchor: `src/lib/physics/engine.ts:328-350`

For cycles ≥ 2, the previous cycle's (stress-free) classification `prev.cls[i]` is consulted. A current-cycle trigger pixel survives only if it **persisted in the previous cycle** (`prev.cls ≠ 0`) **or** showed a precursor signature:

```
persist ⟺ prev.cls[i] ≠ 0  OR  prev.Z_coh[i] > 1.8  OR  prev.Z_struct[i] > 1.6
```

This implements the 2-cycle (24–36 day) persistence requirement and the **coherence drop → re-lock** transition: a fresh structure first drops coherence (precursor), then either persists or re-locks. The 1-cycle transient wind/moisture burst trap fails this test and is killed (`gate3KilledPx`). Cycles 0–1 bypass Gate 3 (nothing to persist against yet); the adversarial suite proves Gate 3 off lets the burst become a full-size false alert.

## 12. Gate 5 — connected components & morphology

Anchor: `src/lib/physics/engine.ts:352-477`

8-connected BFS flood fill over pixels of the same class. Minimum component size in pixels:

```
minPixels = g5 ? round(minAreaM2 / (PIXEL_M²)) : 1      // default 600 m² → 2 px at 400 m²/px
```

Sub-minimum clusters are dissolved back to background (`gate5KilledPx`). Per surviving component: bbox in meters (`bw × bh`), `areaM2 = pixels · 400`, diagonal `diagM = hypot(bw, bh)`, and fill ratio `areaM2 / (bw · bh)`. Morphology vote for clearing-class components (`engine.ts:428-433`):

```
diagM ≥ 180 m  AND  fillRatio < 0.42  →  LINEAR_CORRIDOR_CUT
otherwise                             →  CANOPY_CLEARING_PAD
```

Sub-canopy-class components are `SUB_CANOPY_STRUCTURE` by definition.

## 13. Phase state machine

Anchor: `src/lib/physics/engine.ts:460-467`

Using the component's mean raw coherence at the current cycle (`meanCoh`) and the mean coherence of the same cluster's pixels at the previous cycle from its 4-point temporal profile (`prevCoh`; T0's value when cycle < 2):

```
meanCoh ≥ 0.62 AND prevCoh < 0.48  →  HARDENED_RELOCK      // dropped, then re-locked: built & hardened
meanCoh < 0.48                     →  ACTIVE_EARTHWORK     // coherence still suppressed: ground is moving
otherwise                          →  PERSISTENT_ANOMALY   // stable, unclassified change
```

This is the temporal engine signature: T1/T2 earthworks crush coherence, and at T3 a finished hard structure re-locks ρ high — `HARDENED_RELOCK` is the "construction complete" tell that optical-only monitoring cannot get under canopy.

## 14. Confidence scoring & cue efficiency

Anchor: `src/lib/physics/engine.ts:469-477, 519-521`

Per-alert confidence (integer percent):

```
SUB_CANOPY_STRUCTURE:
    raw = 55 + min(43,  meanZStruct·5.2 + meanZDiv·4.5 + (HARDENED_RELOCK ? 8 : 0))
CANOPY_CLEARING_PAD / LINEAR_CORRIDOR_CUT:
    raw = 55 + min(42,  |meanDSvol|·6.5 + (1 − meanCoh)·18)
confidence = round(clamp(raw, 58, 99))
```

**Cue efficiency** — the fraction of the AOI *not* flagged for tip-and-cue (lower is more aggressive):

```
cueEfficiency = round2( (1 − Σ alert.pixelCount / N_PIX) · 100 )        // N_PIX = 19,200
```

**`rejectedPx`** (`engine.ts:511-517`) counts pixels masked by all active gates: `gate3KilledPx + gate5KilledPx`, plus per-pixel Gate 1 masking (layover, water, dead stripe) or — if not Gate-1-masked — Gate 4 masking (OSM road, cropland). It is the "confounder workload" metric: how much of the scene the gates had to suppress to keep the alert queue clean.

## 15. Alert outputs

Anchors: `src/lib/physics/types.ts:134-167` (`Alert`), `src/lib/runs/transport.ts:28-78` (`AlertDTO`), `src/lib/export/geojson.ts`

Alerts are ranked `SUB_CANOPY_STRUCTURE (3) > LINEAR_CORRIDOR_CUT (2) > CANOPY_CLEARING_PAD (1)`, ties by confidence descending, then re-id'd `CUE-01…` (`engine.ts:500-509`). Each alert carries: class, phase state, confidence, `areaM2`, `pixelCount`, pixel bbox, WGS84 centroid, mean metrics (`meanZStruct`, `meanZDiv`, `meanCoh`, `meanDLhh`, `meanDSvol`), a 4-point per-cycle profile (mean L-HH dB, S-VOL dB, ρ over the cluster), and the flat pixel-index list used by the workstation canvas overlay.

The RFC-7946 GeoJSON export wraps every alert bbox in a WGS84 polygon (6-decimal coordinates) with properties mirroring the metrics plus `recommended_cue_sensor: "Sub-meter X-Band SAR (Capella/Umbra/ICEYE) or High-Res Optical (Cartosat-3)"`, and collection-level metadata (reference/active cycle dates, L/S sources with CRIDs, fitted β, cue efficiency). See [API.md](API.md) for the wire format.

---

### Verification

Every claim above is pinned by the vitest suite (`tests/`, 100 tests): PRNG bit-exactness (`prng.test.ts`), scene physics and land-cover signatures (`scene.test.ts`), the full gate adversarial matrix — G1 stripe, G2 monsoon, G3 transient, G4 road activity, G5 area filter — plus determinism and centroid-fidelity checks across all three scenarios (`engine.test.ts`), RFC-7946 export validity (`export.test.ts`), and request/DTO validation (`transport.test.ts`). `npx tsx scripts/smoke.ts` re-runs the same checks end-to-end as a parity guard against the v2.6 prototype.

---

## Production hardening backlog (kernel changes require a fresh parity certification)

The kernel is certified **bit-exact** against the v2.6 prototype engine (1,802/1,802
cross-checked array values across 12 cycle × stress configurations; zero numeric
deviation, including the intentionally-reproduced 3-px Gate-3 leak cluster). Any
change to `src/lib/physics/**` therefore changes ground truth and MUST re-run the
parity harness before shipping. Items queued for that future pass:

1. **Gate-3 escape hatch** (`engine.ts` Gate-3 persistence): a T3-only transient
   can survive when the previous cycle shows `zStruct > 1.6 || zCoh > 1.8`, which
   pure noise can satisfy — the known 3-px false `SUB_CANOPY_STRUCTURE` cue
   (meanZStruct ≈ 14.8, conf 98) exploits exactly this. Candidate fix: require
   same-class persistence or per-class evidence for the escape path.
2. **Min-area floor & confidence inflation** (`engine.ts` Gate 5):
   `round(600/400) = 2 px` makes the effective floor 800 m², and confidence
   depends only on mean-Z — a 2-px speckle cluster can score 98%. Candidate:
   gate confidence partly by pixelCount/area.
3. **Robust-statistics degeneracies** (`engine.ts` MAD Z + background): silent
   all-zero Z when valid samples < 10, an upper-median convention for even N,
   a 1e-4 MAD floor that can let σ collapse (10–15σ excursions on
   over-detrended fields), and zero background when a window has no valid
   pixels. Candidate: explicit invalid-flagging and a sane MAD/variance floor.

Note: the prose constants in `AGENT_SPEC.md` ("2 km annulus", "Δρ > 0.25 / ρ ≥ 0.65",
"aspect > 4:1", "OSM 40 m buffer") describe the implemented equivalents
(box-mean radius 22 px, zCoh thresholds, diag ≥ 180 m ∧ fill < 0.42, 1.8 px
half-width) — the kernel matches the prototype's *implementation*, and the spec
prose should be reconciled with it during the same certification pass.
