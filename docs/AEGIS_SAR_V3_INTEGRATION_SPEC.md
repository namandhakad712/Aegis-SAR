# AEGIS-SAR v3.0 — MASTER INTEGRATION SPEC FOR AI CODING AGENT
**Upgrading Dual-Band L+S FOPEN (`v2.6`) into the Unified Self-Cued Dual-Physics "RF-to-20m-Pad" Discovery Engine**

*Audience: Autonomous AI Software Engineering Agent | Precedence: Binding Engineering, Scientific, Design System & Verification Contract*

---

## 0. PRIME DIRECTIVE: ZERO "AI SLOP" MANIFESTO (READ FIRST — HARD CONSTRAINTS)

You are building a **scientific, defense-grade remote sensing intelligence engine**, NOT a SaaS landing page or hackathon demo. Every PR, module, and UI update you write will be **automatically rejected** if it violates any rule below:

1. **ZERO Fake Telemetry or Hardcoded Metrics:** Every KPI (`cue_efficiency`, `beta`, `cep_km`, `crossing_angle_deg`, `confidence_pct`, `rfi_streak_count`) MUST be computed deterministically from actual raster arrays, bearing matrices, or HDF5 metadata. Never hardcode fake numbers or `Math.random()` jitter to make dashboards "look alive."
2. **ZERO Unscientific Claims in Code, Docs, or UI:**
   * **NEVER** market or label NISAR as "real-time", "live tactical tracking", or "aircraft passive radar". Standard L1/L2 latency is $36\text{--}72\text{ hours}$ ($< 12\text{ hours}$ urgent) on a $12\text{-day}$ exact repeat cycle ($\sim 6\text{ days}$ Asc+Desc). Label the operational tempo honestly: **`STRATEGIC PATTERN-OF-LIFE / EOB`**.
   * **NEVER** treat public NASA PO.DAAC CYGNSS L1 SDR v3.2 as a live 1-hour cueing sensor. Its public latency is $\sim 24\text{ hours}$ to $6\text{ days}$, its coverage is bounded strictly to $\pm 38^\circ$ latitude, and its role in AEGIS-SAR v3.0 is strictly an **optional historical L1 RFI spatial prior**.
   * **NEVER** hide geometric uncertainty. If Ascending + Descending crossing angle $\theta_{\text{cross}} < 20^\circ$, the engine MUST explicitly widen the $95\%$ covariance ellipse and display a `POOR_GEOMETRY_GDOP` warning badge.
3. **ZERO Visual AI Slop:**
   * **BANNED:** Purple-pink SaaS gradients, gratuitous neon outer glows (`box-shadow: 0 0 40px ...`), glassmorphic marketing hero banners, pulsing decorative icons, emoji clutter in tactical panels, fake 3D spinning globes, or placeholder buttons that do nothing.
   * **MANDATORY:** High-density, deterministic, mission-control telemetry UI (Palantir Gotham / Anduril Lattice discipline). Every pixel of color must encode **one physical quantity or classification**.
4. **ZERO Brittle Path Guessing:** Never hardcode unverified HDF5 paths without a runtime schema introspector. Inspect HDF5 groups dynamically with fallback resolvers and fail loudly with structured diagnostic errors if a required dataset is missing.
5. **ZERO Over-Abstraction:** Keep pure NumPy/SciPy physics kernels cleanly decoupled from FastAPI/I/O. No 8-layer Java-style abstract factory wrappers for 30-line math functions.
6. **STRICT Legal & Dual-Use Compliance:** All automated benchmarks, fixtures, and demos MUST use **civilian open-science targets** (open civil L-band ATC radars, maritime S-band port radars, published historical open-data benchmarks like Shiraz `zephr-xyz`, and civilian hill-road/substation construction proxies). Never hardcode sensitive military coordinates.

---

## 1. ARCHITECTURAL EVOLUTION: v2.6 FOPEN $\rightarrow$ v3.0 SELF-CUED RF-TO-20m-PAD

Your existing AEGIS-SAR v2.6 codebase (`ingest/`, `core/`, `api/`, and `aegis_fopen_tip_and_cue.html`) already runs active dual-band L+S FOPEN + $20\text{ m}$ coherence detection across wide swaths. **Do NOT discard or rewrite v2.6.** Integrate v3.0 as an upstream cueing layer and downstream Bayesian fusion layer:

```text
+=============================================================================+
| CHANNEL 1: PASSIVE DUAL-BAND RF / ELINT CUEING (NEW v3.0 MODULE: rfi/)      |
|  1. NASA ASF L1_RSLC (1219-1296 MHz): GPS L2 jammers & L-band EW radars     |
|  2. ISRO Bhoonidhi S-SAR (3200 +/- 37.5 MHz): S-band maritime/SAM radars    |
|  3. Optional Historical Prior: PO.DAAC CYGNSS L1 (1575.42 MHz, +/-38 deg)   |
|  --> Multi-Pass Bearing Intersection + Honest 95% GDOP Error Ellipse        |
|  --> Output: 2 km - 6 km Strategic Emitter Search Ellipse (GeoJSON)         |
+=============================================================================+
                                     |
                                     | Shrinks search area by > 99.5%
                                     v
+=============================================================================+
| CHANNEL 2: ACTIVE DUAL-BAND FOPEN + 20m COHERENCE (EXISTING v2.6: core/)    |
|  1. ASF Validated L2_GCOV (CRID P05036) + L2_GUNW 20m wrapped coherence     |
|  2. Bhoonidhi L2_S_GCOV (CRID P00500) Compact-Pol Raney m-chi P_v,S         |
|  3. Existing 5 Confounder Gates (Layover/DeadGap, 2km Rain, 2-Cycle, OSM)   |
|  --> Runs strictly inside/prioritized by Channel 1 RF Error Ellipses        |
+=============================================================================+
                                     |
                                     v
+=============================================================================+
| CHANNEL 3: BAYESIAN RF-TO-20m-PAD COUPLER (NEW v3.0 MODULE: fusion/)        |
|  Collapses 2-6 km RF uncertainty circle -> exact 20 m concealed concrete    |
|  pad, sub-canopy compound, or hilltop bunker housing the persistent emitter |
|  --> Output: Unified RF-Locked Tip-and-Cue Dossier (RFC-7946 GeoJSON)       |
+=============================================================================+
```

### Non-Breaking Integration Map (Exact Repo Additions)

```text
aegis-sar/
├── ingest/
│   ├── asf_client.py                 # [EXTEND] Add L1_RSLC metadata/RFI pull alongside L2_GCOV/GUNW
│   ├── bhoonidhi_client.py           # [EXTEND] Add S-SAR RFI anomaly/saturation extraction
│   └── cygnss_prior_client.py        # [NEW] Optional PO.DAAC historical L1 SNR suppression grid (+/-38 deg)
├── rfi/                              # [NEW MODULE] Channel 1: Passive ELINT / RFI Geolocation
│   ├── rslc_rfi_extractor.py         # Schema-safe HDF5 RFI table + azimuth/range streak extractor
│   ├── bearing_triangulator.py       # Multi-pass Asc/Desc bearing solver + GDOP/CEP covariance ellipse
│   └── emitter_classifier.py         # Band-based attribution (GPS_L2, L_BAND_RADAR, S_BAND_RADAR)
├── core/                             # [KEEP v2.6 INTACT]
│   ├── physics.py                    # Raney m-chi, 2 km annulus detrend, beta OLS, Z_struct, Z_div
│   ├── gates.py                      # All 5 Confounder Gates (unchanged contracts)
│   └── cluster_export.py             # Connected-component polygons + Drop->Re-Lock state machine
├── fusion/                           # [NEW MODULE] Channel 3: RF-to-20m-Pad Bayesian Coupler
│   ├── spatial_prior.py              # Evaluates Mahalanobis distance d_M inside 95% RF error ellipse
│   ├── joint_scorer.py               # Combines RF prior + FOPEN Z_struct/Z_div + 20m coherence state
│   └── dossier_exporter.py           # Unified GeoJSON + provenance hash + latency audit metadata
├── autonomous/                       # [NEW MODULE] Run-Time Autonomous Orchestration Loop
│   ├── orbit_scheduler.py            # 12-day/6-day pass watcher + CRID P05036/P00500 integrity validator
│   ├── drift_watchdog.py             # Auto-quarantines frames with calibration/weather drift
│   └── feedback_store.py             # SQLite/DuckDB persistence for multi-cycle state & HITL labels
├── api/
│   └── server.py                     # [EXTEND] Add /v3/rf-ellipses, /v3/coupled-cues, /v3/loop-health
├── frontend/
│   └── aegis_fopen_tip_and_cue.html  # [UPGRADE v2.6 -> v3.0] Strict Design System + RF Ellipse Overlay
└── tests/
    ├── test_adversarial_fopen.py     # Existing v2.6 Gate 1-5 unit tests
    ├── test_rfi_geometry.py          # [NEW] Crossing-angle GDOP, low-angle warning, streak bearing math
    └── test_rf_to_pad_fusion.py      # [NEW] Proves 6 km RF circle collapses to exact 20 m hidden pad
```

---

## 2. EXACT PHYSICS & MATHEMATICAL SPECIFICATION (CHANNEL 1 + CHANNEL 3)

### 2.1 Channel 1A — NISAR L-Band (`L1_RSLC`) & S-Band (`S-SAR`) RFI Extraction
NASA's standard L1/L2 processor runs automated RFI mitigation (tone-rank / FDNF) to scrub interference out of imaging pixels. Therefore, **never attempt to extract RFI streaks from mitigated `L2_GCOV` alone**. Extract RFI evidence from two official layers:

1. **Primary Low-Bandwidth Layer (`L1_RSLC` Embedded RFI Metadata):**
   * Introspect the `NISAR_L1_PR_RSLC` HDF5 tree for `rfiLikelihood`, tone-rank flags, and per-polarization (`HH`, `HV`) slow-time RFI arrays under `/science/LSAR/RSLC/metadata/calibrationInformation/frequencyA/` (and `frequencyB` if split-spectrum is active).
   * Flag slow-time azimuth blocks where $\text{rfiLikelihood} > \tau_{\text{rfi}}$ (default $\tau_{\text{rfi}} = 0.05$ over regional background median $+ 4\sigma_{\text{MAD}}$).
2. **Secondary Geometric Bearing Layer (Range-Compressed / Unmitigated Streaks):**
   * When unmitigated `L0B RRSD` or residual high-power RFI streaks exist in `L1_RSLC`, extract linear range-compressed interference streaks via Radon / probabilistic Hough transform in slant-range/azimuth space.
   * Convert each streak's azimuth time $t_a$ and satellite ephemeris state vector $(\mathbf{r}_{\text{sat}}(t_a), \mathbf{v}_{\text{sat}}(t_a))$ into a ground-projected **Line of Bearing (LoB)** vector $\mathbf{u}_k$ using the zero-Doppler look plane intersecting the WGS84 + Copernicus DEM surface.
3. **S-Band (`3200 +/- 37.5 MHz`) Co-Pass ELINT Check:**
   * Inspect Bhoonidhi S-SAR (`Baseline v1.4.0, CRID P00500`) metadata and azimuth-band power profiles for non-terrain broadband noise-floor elevation ($\Delta N_S > +3.5\text{ dB}$ across $> 30\%$ of range swath at constant azimuth time, excluding masked transmit dead-range gaps).
   * Classify spectral attribution strictly by physical frequency overlap:
     * **L-Band (`1219--1296 MHz`) persistent narrowband/chirped RFI** $\rightarrow$ `L_BAND_EW_RADAR` or `GPS_L2_JAMMER_CANDIDATE` (explicitly flag `GPS_L1_UNOBSERVED` unless CYGNSS prior confirms L1).
     * **S-Band (`3162.5--3237.5 MHz`) azimuth-localized burst** $\rightarrow$ `S_BAND_ACQ_RADAR`.
     * **Simultaneous L + S broadband floor jump** $\rightarrow$ `WIDEBAND_EW_COMPLEX` (highest strategic priority).

### 2.2 Channel 1B — Multi-Pass Bearing Triangulation & Honest GDOP Ellipse
Given $M \ge 2$ Lines of Bearing $\{\ell_k\}_{k=1}^M$ collected across passes with unit normal vectors $\mathbf{n}_k = (-\sin\alpha_k, \cos\alpha_k)^T$, anchor points $\mathbf{p}_k$, and angular variance weights $w_k = 1/\sigma_{\alpha,k}^2$:

1. **Weighted Least-Squares Emitter Fix $\hat{\mathbf{x}}_{\text{RF}}$:**
   $$\hat{\mathbf{x}}_{\text{RF}} = \arg\min_{\mathbf{x}} \sum_{k=1}^{M} w_k \left(\mathbf{n}_k^T (\mathbf{x} - \mathbf{p}_k)\right)^2 = \left(\sum_{k=1}^{M} w_k \mathbf{n}_k \mathbf{n}_k^T\right)^{-1} \left(\sum_{k=1}^{M} w_k \mathbf{n}_k \mathbf{n}_k^T \mathbf{p}_k\right)$$
2. **Honest Covariance Matrix & $95\%$ Error Ellipse ($\chi^2_2(0.95) = 5.991$):**
   $$\mathbf{\Sigma}_{\text{RF}} = \hat{s}^2 \left(\sum_{k=1}^{M} w_k \mathbf{n}_k \mathbf{n}_k^T\right)^{-1}$$
   Compute eigenvalues $\lambda_1 \ge \lambda_2 > 0$ of $\mathbf{\Sigma}_{\text{RF}}$. Semi-major and semi-minor axes of the $95\%$ confidence ellipse are:
   $$a_{95} = \sqrt{5.991\,\lambda_1}, \qquad b_{95} = \sqrt{5.991\,\lambda_2}, \qquad \text{CEP}_{50} \approx 0.5887\left(\sqrt{\lambda_1} + \sqrt{\lambda_2}\right)$$
3. **Hard Geometric Dilution of Precision (GDOP) Guardrail:**
   Compute maximum pairwise bearing crossing angle $\theta_{\text{cross}} = \max_{j,k} \arcsin(|\mathbf{u}_j \times \mathbf{u}_k|)$:
   * **Single-direction only (e.g., Asc + Asc, $\theta_{\text{cross}} < 15^\circ$):** Label fix `LOW_GDOP_SINGLE_ORBIT` (expected error $4\text{--}8\text{ km}$). Expand search ellipse to full $95\%$ major axis and request complementary Descending pass.
   * **Cross-orbit lock (Asc + Desc, $\theta_{\text{cross}} \in [45^\circ, 90^\circ]$):** Label fix `HIGH_GDOP_CROSS_ORBIT` (expected error $1.0\text{--}2.5\text{ km}$).

### 2.3 Channel 1C — Optional CYGNSS L1 Historical Prior ($\pm 38^\circ$ Latitude Only)
* If AOI latitude $|\phi| \le 38^\circ$, optionally ingest rolling $14\text{-day}$ NASA PO.DAAC CYGNSS L1 SDR v3.2 Delay-Doppler Map (DDM) SNR suppression anomalies.
* Fit isotropic $1/r^2$ power-suppression field $\Delta\text{SNR}(r) = -A / (r^2 + r_0^2)$ over jammer-on minus baseline jammer-off passes to obtain prior center $\hat{\mathbf{x}}_{\text{CYG}}$ and bootstrap covariance $\mathbf{\Sigma}_{\text{CYG}}$.
* **Strict Rule:** Do NOT blindly average $\hat{\mathbf{x}}_{\text{CYG}}$ with $\hat{\mathbf{x}}_{\text{RF}}$ if $\mathbf{\Sigma}_{\text{RF}}$ has poor GDOP (as proved by the 2026 Shiraz experiment where naive fusion degraded CEP from $3.48\text{ km}$ to $7.85\text{ km}$). Instead, perform **Inverse-Variance Precision Fusion ONLY when consistency passes a $\chi^2$ Mahalanobis gate**:
  $$d^2_{\text{consist}} = (\hat{\mathbf{x}}_{\text{RF}} - \hat{\mathbf{x}}_{\text{CYG}})^T (\mathbf{\Sigma}_{\text{RF}} + \mathbf{\Sigma}_{\text{CYG}})^{-1} (\hat{\mathbf{x}}_{\text{RF}} - \hat{\mathbf{x}}_{\text{CYG}}) < 5.991$$
  If $d^2_{\text{consist}} \ge 5.991$, emit **two separate hypotheses** (`L2_EMITTER` vs. `L1_EMITTER`) rather than merging two physically distinct transmitters into a bogus midpoint!

### 2.4 Channel 3 — Bayesian "RF-to-20m-Pad" Coupler (`fusion/joint_scorer.py`)
For every surviving v2.6 FOPEN cluster $c$ (already passed Gates 1–5) located near an RF Error Ellipse $e$:

1. **Compute Normalized Mahalanobis Proximity $d_M(c, e)$:**
   $$d_M(c, e) = \sqrt{(\mathbf{x}_c - \hat{\mathbf{x}}_e)^T \mathbf{\Sigma}_e^{-1} (\mathbf{x}_c - \hat{\mathbf{x}}_e)}$$
   Only clusters inside the $95\%$ ellipse ($d_M^2 \le 5.991$) are eligible for **`RF_LOCKED_PAD`** coupling.
2. **Spatial Prior Weight $W_{\text{RF}}$:**
   $$W_{\text{RF}}(c, e) = \exp\!\left(-\frac{1}{2} d_M^2(c, e)\right) \cdot \mathbb{I}(d_M^2 \le 5.991)$$
3. **Active Structural Evidence Score $S_{\text{FOPEN}}(c)$:**
   $$S_{\text{FOPEN}}(c) = \text{clip}\!\left(\frac{0.45\,Z_{\text{struct}}(c) + 0.35\,Z_{\text{div}}(c) + 0.20\,\Phi_{\text{relock}}(c)}{5.0},\, 0,\, 1\right)$$
   where $\Phi_{\text{relock}} = 2.0$ if `phaseState == HARDENED_RELOCK`, $1.2$ if `ACTIVE_EARTHWORK`, and $0.8$ if `PERSISTENT_ANOMALY`.
4. **Joint RF-to-Pad Posterior Score $P_{\text{joint}}$:**
   $$P_{\text{joint}}(c, e) = 1 - \left(1 - 0.85\,S_{\text{FOPEN}}(c)\right)\left(1 - 0.75\,W_{\text{RF}}(c, e)\,Q_{\text{GDOP}}(e)\right)$$
   where $Q_{\text{GDOP}} = 1.0$ for `HIGH_GDOP_CROSS_ORBIT` and $0.65$ for `LOW_GDOP_SINGLE_ORBIT`.
5. **Area Compression Metric (Headline Scientific KPI):**
   $$\text{Pinpoint Compression Ratio} = \frac{\pi\,a_{95}\,b_{95}}{\text{Area}_{\text{pad}}(c)}$$
   *(Example: Collapsing a $3.5\text{ km} \times 1.8\text{ km}$ RF ellipse ($\approx 19.8\text{ km}^2$) down to a $1{,}600\text{ m}^2$ sub-canopy concrete pad achieves a **$12{,}375\times$ spatial compression ratio**.)*

---

## 3. STRICT DESIGN SYSTEM CONTROL (ZERO-SLOP UI CONTRACT)

When upgrading `aegis_fopen_tip_and_cue.html` (or building a React/TSX front-end served by `api/server.py`), you MUST obey every token and layout rule below without improvisation.

### 3.1 Immutable Color & Semantic Physics Palette
**Rule: Never invent new accent colors.** Every color is locked to exactly one physical meaning:

| Token Name | Hex Value | Tailwind Class | Strict Semantic Assignment (DO NOT OVERLOAD) |
| :--- | :--- | :--- | :--- |
| `--bg-void` | `#020617` | `bg-slate-950` | Primary viewport canvas & deep recessed strips |
| `--bg-surface` | `#0F172A` | `bg-slate-900` | Panel containers (flat, hairline borders, NO heavy shadows) |
| `--border-hairline` | `#1E293B` | `border-slate-800` | Standard $1\text{ px}$ structural divider |
| `--text-primary` | `#F1F5F9` | `text-slate-100` | Numeric readouts, alert IDs, active labels |
| `--text-muted` | `#94A3B8` | `text-slate-400` | Field names, timestamps, inactive metadata |
| `--sig-subcanopy` | `#F43F5E` | `rose-500` | `SUB_CANOPY_STRUCTURE` & L-Band `HH` double-bounce |
| `--sig-clearing` | `#F59E0B` | `amber-500` | `CANOPY_CLEARING_PAD` & Gate 1/Mask warnings |
| `--sig-corridor` | `#38BDF8` | `sky-400` | `LINEAR_CORRIDOR_CUT` & active selection reticles |
| `--sig-rf-ellipse` | `#FACC15` | `yellow-400` | **NEW v3.0:** Passive RF/ELINT $95\%$ Error Ellipse & LoB vectors |
| `--sig-rf-locked` | `#10B981` | `emerald-500` | **NEW v3.0:** Confirmed `RF_LOCKED_PAD` coupling & `20m` Coherence $\rho$ |
| `--sig-sband` | `#A78BFA` | `violet-400` | ISRO S-Band Compact-Pol $m$-$\chi$ volume channel ONLY |

### 3.2 Typography & Numeric Discipline
* **UI Chrome:** `Inter` (`400`, `500`, `600`, `700`). Max heading size in workspace: `16px` (`text-base`). Never use marketing `text-3xl` hero titles inside an operational console.
* **All Telemetry, Coordinates, Z-Scores, Dates & Latencies:** `JetBrains Mono` with `font-variant-numeric: tabular-nums` so streaming/scrubbing numbers NEVER jitter horizontally.
* **Precision Rounding Contract:**
  * Coordinates: `4` decimals (`27.4120 N, 93.8140 E`) in HUD, `6` decimals in GeoJSON export.
  * Backscatter / Deltas: `1` decimal (`+6.3 dB`).
  * Coherence $\rho$ & $\beta$: `2` decimals (`0.82`).
  * Error Ellipses & CEP: `2` decimals in km (`1.84 km`) or integer meters if $< 1{,}000\text{ m}$.

### 3.3 Spatial Budget & New v3.0 Visual Components
* **Canvas Dominance:** On desktop ($\ge 1280\text{ px}$), the interactive SAR/RF tactical canvas MUST occupy $\ge 55\%$ of viewport width and remain visible without vertical page scrolling.
* **Add ONLY 4 High-Signal v3.0 UI Controls (Do NOT Bloat the Chrome):**
  1. **Canvas Overlay Toggle:** `RF Ellipses & LoB` (renders crisp dashed `#FACC15` $95\%$ covariance ellipses, thin bearing lines from orbit track azimuth, and center crosshair; solid `#10B981` lock ring when a $20\text{ m}$ FOPEN pad sits inside $d_M^2 \le 5.991$).
  2. **Header Stress-Test Button #3:** `Inject Single-Orbit RFI (8 deg GDOP)` vs. `Cross-Orbit Lock (68 deg)` — lets the operator visually watch the $95\%$ RF ellipse collapse from an elongated $6.3\text{ km}$ cigar to a tight $1.6\text{ km}$ circle that locks onto `CUE-01`.
  3. **KPI Strip Replacement/Addition:** Add `RF -> Pad Compression` readout (e.g., `11,400x` with subtitle `Ellipse -> 20m Pad`) and an honest `Data Tempo: 36-72h EOB` pill in the header.
  4. **Target Inspector Tab:** Add an **`RF Coupling`** sub-panel inside the existing Target Physics Inspector displaying: `Emitter Band`, `Crossing Angle (deg)`, `CEP50 / 95% Axis`, `Mahalanobis d_M`, `Joint Posterior P_joint`, and `CYGNSS L1 Prior Status (MATCH / UNOBSERVED / SEPARATE_HYPOTHESIS)`.

---

## 4. AUTONOMOUS AGENTIC LOOP PLAN (BUILD-TIME + RUN-TIME)

Implement **two distinct autonomous loops**: one governing how **you (the AI coding agent)** build and verify v3.0 without hallucinating, and one governing how **AEGIS-SAR v3.0 runs autonomously** on every new NISAR orbital pass.

### 4.1 Loop A — Build-Time Autonomous Coding Agent Loop (5 Gated Sprints)

Execute strictly in order. **Never advance to Sprint $N+1$ until Sprint $N$'s automated Verification Gate exits with code `0`.**

```text
[SPRINT N SPEC] -> [WRITE MINIMAL CODE] -> [RUN PYTEST + PHYSICS INVARIANTS]
                          ^                               |
                          |       FAIL (max 3 retries)    v
                          +--- [DIAGNOSE & SELF-HEAL] <---+
                                                          | PASS (Exit 0)
                                                          v
                                          [COMMIT + UPDATE STATE LOG] -> [SPRINT N+1]
```

| Sprint | Scope & Files | Mandatory Automated Verification Gate (Hard Exit Criterion) |
| :--- | :--- | :--- |
| **Sprint 1: Schema-Safe RFI Extractor** | `rfi/rslc_rfi_extractor.py`, `ingest/asf_client.py` | Unit test with mock HDF5 fixtures (`NISAR_L1_PR_RSLC` schema) proves: (1) missing optional keys degrade gracefully with structured warning, (2) injected L-band azimuth RFI spike at block $k$ triggers $\text{rfiLikelihood} > \tau_{\text{rfi}}$, (3) S-SAR dead-range zero-stripe is **NOT** misclassified as S-band RFI. |
| **Sprint 2: Bearing Triangulator & GDOP Guard** | `rfi/bearing_triangulator.py`, `tests/test_rfi_geometry.py` | Mathematical unit tests prove: (1) Two passes at $\theta_{\text{cross}} = 8.1^\circ$ emit `LOW_GDOP_SINGLE_ORBIT` with elongated major axis ($a_{95} > 4\,b_{95}$), (2) Adding a Descending pass at $\theta_{\text{cross}} = 68^\circ$ collapses CEP by $> 60\%$ and flips status to `HIGH_GDOP_CROSS_ORBIT`, (3) Conflicting CYGNSS L1 offset ($d^2_{\text{consist}} > 5.991$) emits two separate hypotheses instead of averaging. |
| **Sprint 3: Bayesian RF-to-20m-Pad Coupler** | `fusion/spatial_prior.py`, `fusion/joint_scorer.py`, `tests/test_rf_to_pad_fusion.py` | End-to-end synthetic scene test proves: (1) Concealed sub-canopy pad inside $95\%$ ellipse ($d_M = 0.7$) upgrades to `RF_LOCKED_PAD` with $P_{\text{joint}} > 0.85$ and Compression Ratio $> 5{,}000\times$, (2) FOPEN pad *outside* ellipse ($d_M = 3.2$) remains `UNCOUPLED_FOPEN_ONLY` ($W_{\text{RF}} = 0$), (3) Existing v2.6 monsoon rain ($+2.9\text{ dB}$) and 1-cycle transient traps still produce **zero** false `RF_LOCKED_PAD` alerts. |
| **Sprint 4: Autonomous Run-Time Daemon & API** | `autonomous/orbit_scheduler.py`, `autonomous/drift_watchdog.py`, `api/server.py` | FastAPI `TestClient` suite verifies `/v3/rf-ellipses`, `/v3/coupled-cues`, `/v3/loop-health` return strict Pydantic-validated RFC-7946 GeoJSON with zero `NaN`/`Infinity` JSON serialization bugs, and `drift_watchdog.py` auto-quarantines a synthetic corrupted frame ($> 25\%$ pixels $> 2.5\sigma$). |
| **Sprint 5: Zero-Slop v3.0 UI Upgrade & Visual Audit** | `frontend/aegis_fopen_tip_and_cue.html` | Automated headless check (Playwright/DOM check or static JS syntax + runtime smoke check) verifies: zero console errors, responsive canvas rendering, working Single-Orbit vs. Cross-Orbit GDOP toggle, tabular-nums alignment, live GeoJSON export containing both RF ellipse & coupled 20 m pad features, and zero forbidden AI-slop tokens. |

#### Self-Healing & Escalation Rule for the Coding Agent
* If any Verification Gate fails, inspect the exact traceback or failing physical residual, patch **only the root cause** (never weaken test thresholds to force a pass!), and re-run up to **3 iterations**.
* If a gate still fails after 3 iterations, **STOP**, write a concise `BLOCKER_REPORT.md` citing the exact failing physics invariant and input data mismatch, and escalate to the human operator.

---

### 4.2 Loop B — Run-Time Autonomous ISR Pipeline Loop (`autonomous/`)

Once deployed, AEGIS-SAR v3.0 operates as a **closed-loop, fault-tolerant 6-stage autonomous pipeline** triggered whenever new NASA ASF (`CRID P05036`) or ISRO Bhoonidhi (`CRID P00500`) granules land:

```text
  [1. WATCH] Poll ASF CMR (JOINT_OBSERVATION=True, CRID=P05036) + Bhoonidhi STAC
       |
       v
  [2. AUDIT] Drift Watchdog checks CRID consistency, instrument-gap dates,
       |     coregistration RMS (< 0.5 px), and frame-wide storm anomaly (< 25%)
       |     (On Fail -> QUARANTINE_FRAME + log alert; never corrupt baseline!)
       v
  [3. CUE]   Channel 1 extracts L1_RSLC & S-SAR RFI streaks -> updates rolling
       |     multi-pass bearing bank -> computes honest 95% GDOP RF Ellipses
       v
  [4. LOCK]  Channel 2 runs v2.6 Dual-Band FOPEN + 20m GUNW Coherence prioritized
       |     inside RF Ellipses + full-swath background tripwire
       v
  [5. FUSE]  Channel 3 runs Bayesian RF-to-20m-Pad Coupler + 2-Cycle Drop->Relock
       |     state machine -> updates DuckDB/SQLite Track Ledger
       v
  [6. ACT]   Emit ranked RFC-7946 GeoJSON Dossier + High-Res Optical/X-Band
             Tasking Queue -> ingest human analyst verification labels (HITL)
             to continuously calibrate local false-alarm rate (FAR per 1,000 km^2)
```

#### Hard Autonomous Safety Guardrails (NEVER Violate at Run Time)
1. **Strict CRID Fence:** Never compute a temporal difference across mismatched CRIDs (`P05023` Provisional vs. `P05036` Validated). Start a fresh baseline automatically if NASA/ISRO issues a new processing baseline.
2. **Strict Orbit-Direction Fence:** Compute active FOPEN subtraction strictly within identical `(Track, Frame, OrbitDirection)`. Use the opposite orbit direction *only* for (a) Channel 1 cross-orbit bearing triangulation ($\theta_{\text{cross}}$) and (b) Channel 2 cross-orbit polygon confirmation vote.
3. **Human-in-the-Loop (HITL) Quarantine:** Any alert with `LOW_GDOP_SINGLE_ORBIT` or `phaseState == ACTIVE_EARTHWORK` on its first cycle is held in `PENDING_CONFIRMATION` until the next pass confirms persistence or cross-orbit geometry closes.
4. **Immutable Provenance Ledger:** Every emitted GeoJSON feature MUST include `granule_ids[]`, `crid_l`, `crid_s`, `beta_fitted`, `crossing_angle_deg`, `engine_git_sha`, and `pipeline_latency_hours` so every output is 100% scientifically reproducible and court/review-grade.

---

## 5. IMMEDIATE COPY-PASTE KICKOFF INSTRUCTION FOR YOUR AI AGENT

Paste this exact directive to your coding agent alongside this file:

> **Agent Directive:** Read `AEGIS_SAR_V3_INTEGRATION_SPEC.md` completely before editing any file. Preserve our working `v2.6` FOPEN physics (`core/`) and 5 Confounder Gates intact. Execute **Loop A (Sprints 1 through 5)** sequentially to integrate Channel 1 (Passive Dual-Band L+S RFI + Honest GDOP Bearing Triangulation), Channel 3 (Bayesian RF-to-20m-Pad Coupler), and Loop B (`autonomous/` watchdog & scheduler), then upgrade `aegis_fopen_tip_and_cue.html` strictly adhering to Section 3 (Design System Control) and Section 0 (Zero AI Slop Manifesto). Run and report the exact `pytest` verification output at the end of every single sprint before moving to the next sprint. Never weaken physics thresholds to pass tests, and never introduce unscientific claims (no "live tracking" or "aircraft passive radar").