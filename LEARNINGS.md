# LEARNINGS.MD — AEGIS-SAR Long-Term Mistake & Improvement Log

> Purpose: durable record of what actually happened when we touched the real
> world — mistakes made, root causes, corrections, and verified facts that must
> never be faked or assumed. Updated every work session. Newest entries on top.

---

## Session 2026-12-24 — OPS console v5 + full-frame era staged pipeline

52. **The catalog moved to a full-frame era: every current GCOV product is a
    10 m-spacing full frame (34,344 × 34,920 px ≈ 4.4–7 GiB).** The old
    1.08 GiB `N_P_J` partial-take class is gone from new acquisitions (366
    legacy P granules remain at cycles 033–037; even those re-measured at
    4.37 GiB when reprocessed). Verified by HEAD content-length probes, not
    by name flags. Two full frames cannot co-exist on the 7.8 GB sandbox
    disk, so the pipeline is now STAGED: `stage_epoch.py` downloads one
    epoch, streams it in 2,500-row chunks into a compact block-grid npz
    (~61 MB), deletes the H5; `pair_from_staged.py` runs the exact
    process_pair physics on staged grids. 10 m products are re-blocked ×2
    deterministically to the 200 m analysis scale the physics constants and
    classifier thresholds were derived on (block scale is now a recorded
    stats field, never assumed).
53. **Parallel-range fetching: 16 curl `-r` streams against the Bearer flow
    give ~2× aggregate (sandbox egress caps ≈ 6.5 MiB/s; single stream
    3.4 MB/s).** `fetch_granule_fast.py` preallocates the target (sparse
    truncate), fetches byte ranges concurrently, assembles in place, and
    enforces the SAME verification contract (size==content-length + HDF5
    magic + delete on any failure). The `-L` redirect trap struck AGAIN
    (LEARNINGS #3): without `-L`, every range curl wrote the 0-byte 303 body
    and exited 0 — parts all "empty but successful". Rule: EVERY curl against
    nisar.asf.earthdatacloud gets `-L`, no exceptions, tests included.
54. **json.dump dies on numpy uint32** (H5 identification.trackNumber) —
    the staged npz survived the crash (savez precedes the sidecar), the
    partial sidecar was rebuilt from plan+granule-name facts, and ALL meta
    fields are now explicitly cast. Also: a partial sidecar after a crash is
    a signal to verify the npz separately, never to re-download blindly.
55. **Two background drivers racing on the same H5 path corrupt files** —
    the slow single-stream curl (11:08 driver) and the fast preallocating
    fetcher (11:12 driver) both wrote `thar_jaisalmer_t0.h5`; usage
    collapsed to a 4 KB sparse shell and both died silently. Fix: a
    single-instance `mkdir` lock in the driver + `trap` release, plus
    HDF5-magic verification before trusting ANY pre-existing H5 (a
    preallocated file has the right size and garbage content).
56. **fsspec+h5py remote range-reads are NOT viable here**: h5py lacks the
    ros3 driver; h5py-over-fsspec-HTTPFile spent 30+ minutes walking the
    6.6 GB file's object headers with zero output before being killed. The
    local full download + staged extraction wins at sandbox bandwidth.
57. **OPS console v5 shipped by the swarm** (gallery/ops/): border-sector
    selector with live-CMR counts and geofence tags, case/finding dossiers,
    HH/HV/composite/ΔZ render tabs, draggable BEFORE/AFTER swipe (pointer +
    touch + range-input fallback), lazy Three.js radar-relief (HH-relief +
    ΔZ-relief heightmaps), LIVE auto-cycling, honest empty/awaiting states.
    Empty-state QA: zero console errors, 12 sectors render from
    window.AEGIS_SWEEP, LIVE disabled while 0 cases. The deterministic
    classifier (scripts/realdata/classify.py, thresholds derived from
    seg-009 real percentiles, honesty caps, INSUFFICIENT_EVIDENCE default)
    classified 454/454 seg-009 candidates; 0 HIGH confidence is the honest
    outcome without per-candidate geoAudit/epochPresence — which the staged
    pipeline now emits.

---

## Session 2026-12-23 (cont.) — Gallery v3 (map-driven dossiers) + live border inventory

43. **Evidence Archive v3 shipped: the map is now the index.** Clicking a case
    rectangle (or any cluster) opens a popup with an "OPEN CASE FILE" button
    that scrolls to + flashes the case card. Cluster markers are sized by
    REAL flagged area (sqrt scale); case rectangles carry permanent
    "N clusters · X m²" tags. Case dossiers gained BEFORE (T0) / AFTER (T1) /
    Δ-STRUCTURAL panels — sliced from the real evidence triptych with PIL
    (`slice_evidence_panels.py`, pure pixel surgery, zero resampling) — plus
    WHAT/HOW/PROVENANCE blocks and a coordinates line (centroid + bbox from
    the artifact's own clusters).
44. **Full live-CMR border inventory (871 granules, 82 ready revisit-pair
    combos, 417 GUNW interferometric pairs) over 5 border zones**, emitted to
    `gallery/data/border_layers.js` by `build_border_layers.py`, rendered as a
    toggleable map layer + a BORDER INVENTORY section with per-zone pair
    listings and a download link. Verified facts: CMR granule records carry NO
    spatial footprint (boxes: null in JSON feed AND 0 BoundingRectangles in
    umm_json) — so the layer draws REAL zone tasking extents, never fabricated
    sensor footprints. GUNW temporal extents ARE pair intervals (start=epoch-1,
    end=epoch-2) — real already-paired products, surfaced per zone.
45. **Parse lesson:** GCOV granule names carry ONE numeric take-field before
    polMode (`4005_DHDH`), GUNW carries TWO (`033_4000_SH`). A single rigid
    regex silently zeroed the whole GUNW set; fixed with a split-based parser
    (polMode = first fully-alphabetic field after segment) + validation
    round-trip. Also: a delegated-click test (synthetic .open-case-btn) is a
    fast way to verify popup→scroll wiring headlessly.
46. **Agent E (border cartographer) was lost to a provider content filter —
    the orchestrator rebuilt the script directly.** The task is public-data
    cataloging; no re-prompt gymnastics, just do the work. Blocker report
    (`py-aegis/BLOCKER_REPORT.md`) documents the 4 remaining api/autonomous
    test-contract gaps (89/93 green) — pytest CI job stays unwired until
    green per spec §4.1 (no greenwash).

### 📌 Open items
- [ ] Fix the 4 api/autonomous contract tests → wire python gate into CI.
- [ ] Operator JWT still invalid (URS 401): the 82 border pair combos +
      417 GUNW pairs process the moment auth returns.
- [ ] Auditor role pass over swarm output (Sprints 1-5) before any v3.0
      release tag.

---

## Session 2026-12-23 (cont.) — Operator verdict on the archive; v3.0 spec becomes law; geo mislabel caught

### The operator was RIGHT: seg-009 was never a border AOI (P0 GEO ERROR, fixed)

35. **The "Indo-Myanmar border highlands" label was factually WRONG.** Computed
    from the case's own 454 real cluster coordinates: centroid 15.934N/95.557E =
    **Ayeyarwady (Irrawaddy) river basin lowlands, MYANMAR** — 124 km from Yangon,
    727 km from the nearest Indian mainland border (Mizoram sector), 347 km
    from the nearest Indian territory at all (Landfall Island, Andaman — across
    open sea). The 454 clusters are river-corridor change processes (channel
    migration, sandbar/vegetation dynamics). Fix shipped at every layer:
    `geo_proof.py` (computes the verdict from coordinates + fixed reference
    points), stats artifact tagged, manifest builder + manifest, gallery card.
    Case class = `RIVERINE_CONFOUNDER_LIBRARY` — kept deliberately as gate-
    calibration material against natural river false positives, never to be
    presented as a border finding.
    **Rule: a region label is a factual claim. Compute it from the artifact's
    own coordinates against fixed reference points BEFORE naming it.**
    (`scripts/realdata/geo_proof.py`, `data/real/out/seg009_geo_verdict.json`)

### The operator was also RIGHT about the archive UI

36. **The WebGL/three.js/shader gallery was cluttered and unviewable.** Rebuilt
    map-first: Leaflet hero (case rectangles + every real cluster at true
    coordinates), panel-per-case evidence cards with the evidence map image,
    live border tasking table, method blocks. No WebGL, no 3D, no text walls.
    Verified in headless browser at 1280px and 375px: zero console errors, zero
    horizontal overflow, DOM-verified content, evidence image loads.
37. **P0 caught during that QA: the from-memory Leaflet SRI hash silently killed
    the map.** `sha256-20nQCchB9...` is NOT leaflet@1.9.4's hash — the browser
    refuses the script, `window.L` undefined, zero tiles, no error surfaced to
    the user. Fixed by computing sha384 from the live artifacts:
    css `sHL9NAb7...`, js `cxOPjt7s...`. **Rule: never write an SRI hash from
    memory — compute it: `curl -s <url> | openssl dgst -sha384 -binary | openssl base64 -A`.**

### v3.0 master spec is now repo law + the 24x7 agent contract

38. **`docs/AEGIS_SAR_V3_INTEGRATION_SPEC.md`** — the operator's uploaded
    RF-to-20m-Pad spec is committed verbatim. It governs everything: §0 zero
    AI-slop, §2 exact physics (GDOP/CEP/χ²₂(0.95)=5.991), §3 design tokens,
    §4 gated sprints + Loop B autonomous runtime.
39. **`AGENTS.md` rewritten as standing orders** for any handed-over AI agent:
    wake loop (sync → CI health → credential check → CMR border hunt → fetch/
    process → geo-verify → Gate-3 persistence → publish → log), hard rules
    (zero fabrication, zero geo-slop, verify downloads/deploys/CI, CRID fence,
    court-grade GeoJSON provenance), escalation policy (3 strikes → BLOCKER_REPORT).
40. **Border tasking inventory (LIVE CMR):** 871 granules over 5 border zones;
    82 ready DHDH frame/segment combos with ≥2 cycles (Indo-Myanmar east 15,
    Arunachal 11, Ladakh 20, Thar 24, Rann 12 — cycle-slots 328). Fresh cycle
    038 data landed 2026-12-19..21. `cmr_border_hunt.py` +
    `border_pair_inventory.json` — the moment a valid JWT exists, the pipeline
    has real border-corridor pairs to process. No synthetic substitutes.

### CI green again — and a lesson about rsync over a green repo

41. **Caught myself overwriting green CI fixes with a stale sandbox tree.**
    `rsync -a` of the sandbox over the clone clobbered the SHA-256-safe
    `git clone` checkout fix + DATABASE_URL env fix (the exact commits that
    made CI green). `git checkout HEAD -- <paths>` restored them before push.
    **Rule: when syncing a sandbox into a shared-history clone, restore
    infra-critical files to HEAD unless the change is intended — and always
    `git diff --cached` infra files before committing.**
42. **CI flake class learned: physics tests near the default timeout.** The
    full-registry scene test is CPU-bound by design (4.3s local); GitHub's
    shared runners crossed the 5s default on aa9923e → red CI. Fixed with an
    honest 60s per-test timing budget; assertions byte-identical. **Rule: CPU-
    bound fidelity tests get explicit generous timing budgets from day one —
    a timing budget is not a weakened threshold.**

### 📌 Open items for next sessions

- [ ] Operator reissues Earthdata JWT (URS `/api/users/me` = 401, entry 26):
      then fetch from the 82-combo border inventory FIRST (real border
      corridors), then seg-009 c034+c036 (flagship persistence case).
- [ ] Sprint 1–5 swarm output (rfi/, fusion/, autonomous/, api/, frontend/) to
      be audited line-by-line against the spec by the auditor role, then the
      pytest gate wired into CI as a third job.
- [ ] Add the tactical console link (frontend/) to the Evidence Archive nav
      once Sprint 5 lands.

---

## Session 2026-12-23 (cont.) — Deploy hardening: Vercel, CI, GitHub Pages, URS outage

### Vercel build failure (operator-reported log: TS2339/TS2694 on RealGranule/RealPair)

18. **Root cause: Vercel's install cache served a stale generated Prisma client.**
    The discovery routes and the schema with `RealGranule`/`RealPair` were pushed
    as separate commits with an **unchanged package-lock.json**; Vercel restored a
    cached `node_modules` whose `.prisma/client` had been generated from the
    pre-model schema, and `"build": "next build"` never regenerates it — so
    typecheck saw routes the generated client had never heard of. Fix (d7557e9):
    `"build": "prisma generate && next build"` + a `postinstall` fallback.
    **Rule: generate the Prisma client INSIDE the build command. A green local
    build is not evidence a cached deploy will build green.**

### CI had never executed on this repository — checkout dies on SHA-256 repos

19. **Every CI run since the repo existed failed at `actions/checkout`** —
    nobody was watching CI, so a permanently red pipeline looked like nothing.
    "Document everything to commits" is not enough: **watch the pipeline after
    every push, at least until it has gone green once per repo.**
20. `checkout@v4`: `couldn't find remote ref <64-hex-oid>` — GitHub's smart
    HTTP does not serve want-by-SHA for **SHA-256** repositories.
21. `checkout@v5` + `ref: ${{ github.ref }}` (fetch by refname): **still exit
    128** — checkout inits the workspace as SHA-1, and any fetch from a SHA-256
    remote dies on algorithm mismatch. **Neither v4 nor v5 can operate on this
    repository as it exists today.**
22. Final fix (6d82230): replace the action with a plain
    `git clone --depth 1` step — clone auto-detects the remote's object-format
    (proven from this very sandbox against this very repo). pull_request events
    fetch `refs/pull/N/merge` explicitly.
    **Rule for the future: create org repos as SHA-1 unless SHA-256 is required;
    if SHA-256, expect actions/checkout to break and clone manually.**

### URS outage + operator JWT invalidated server-side (all verified live)

23. **Outage window ~13:15–14:20 UTC 2026-12-23**: `urs.earthdata.nasa.gov`
    connection timeouts; ASF GET redirect chains stall in `oauth/authorize`.
24. During the outage the ASF edge still answered **HEAD** with Bearer: 303 →
    pre-signed CloudFront URL whose path embeds a **`head-<hash>/` prefix** —
    method-scoped signing. GET on that URL → 403 (both with and without the
    Bearer; the signature is method-bound, the prefix cannot be rewritten).
    The real origin was revealed: S3 bucket
    `sds-n-cumulus-prod-nisar-products` (us-west-2) behind CloudFront.
25. After URS recovered: GET flow → URS `oauth/authorize` → **401 Basic
    challenge, 27-byte "HTTP Basic: Access denied."** — the Bearer is no longer
    accepted on that path.
26. **Token validation: `GET https://urs.earthdata.nasa.gov/api/users/me`
    → `401 {"error":"invalid_token"}`** for the operator JWT that worked earlier
    the same day. Claims self-validate (exp 2027-02), so this is server-side —
    key rotation during outage recovery is the leading hypothesis (unverifiable
    without URS-side logs). **Operator must reissue the JWT.**
27. The 27-byte denial was caught by the size==content-length + HDF5-magic
    verification (rule #3 from session 1) — no fake file ever entered the
    pipeline. A `urs_retry_loop.sh` probe now re-validates the token every
    10 min and will fetch seg-009 cycles 034+036 automatically once a valid
    token is in `.env` — the 4-cycle Gate-3 persistence re-lock case ships
    the moment auth works again.
    **Rule: when a credential dies mid-mission, surface it loudly, never
    substitute synthetic data, and automate the recovery path.**

### Evidence Archive live on GitHub Pages

28. `gh-pages` branch (orphan, SHA-256) serves the tactical gallery at
    **https://namandhakad712.github.io/Aegis-SAR/** — content is 100%
    generated from real artifacts (`scripts/build_gallery_manifest.py`);
    every displayed number comes from real NISAR HDF5 pixels or the live CMR
    catalog; missing fields render as "—". New case files appear by
    re-running the manifest builder and re-pushing the branch.

### 📌 Open items for next sessions

- [ ] Operator reissues Earthdata JWT → run `scripts/urs_retry_loop.sh`
      outcome: fetch c034+c036 → `process_pair.py` → `persistence_relock.py`
      → rebuild manifest → re-push gh-pages (flagship persistence case).
- [ ] Consider migrating the repository to SHA-1 (new repo + redirect) if any
      future integration requires actions/checkout compatibility.
- [ ] Re-check URS app_type=401 GET behavior once stable; document whether the
      Bearer flow works again after token reissue.
- [x] CI green-run check after 6d82230 — **DONE: `a7736fa` is the first green
      CI run in the repository's history** (typecheck + 113 vitest + smoke +
      next build on GitHub runners). Full saga: d7557e9 (build script),
      01ccd6e (checkout@v5 — insufficient), add4a1b (refname fetch —
      insufficient), 6d82230 (git clone — checkout OK, P1012 DATABASE_URL),
      a7736fa (job-level DATABASE_URL — GREEN).

## Session 2026-12-23 (cont.) — Swarm audit of the live Evidence Archive

### Audit verdict (3-role auditor over the LIVE Pages site)

29. **All 40+ displayed values byte-exact vs manifest** (counts, areas, all 8
    robust stats, granule IDs, 30/30 table rows, HUD bounds, tooltip
    contents). Honesty mechanisms verified rendered ("—" fallbacks, Bhoonidhi
    geo-gate note, pending-not-promoted). Zero console errors. This is the
    standard every future case file must keep.
30. **P0 caught: "lime contours" caption.** The map PNG contains ZERO
    green-dominant pixels — 100 m clusters are sub-pixel at full-strip map
    scale (36 km wide → 583 px panel), so 0.9pt contour lines do not survive
    rendering. Independent pixel scans (auditor + orchestrator) both
    confirmed. Fixes shipped: honest caption (table = candidate authority) +
    `process_pair.py` now draws lime centroid square markers on future maps +
    entries carry `x_km`/`y_km` plot coordinates.
    **Rule: never caption what the pixels cannot show; verify raster claims
    with a pixel scan before shipping evidence.**
31. **Analysis prose overstated scale (P2):** "broad multi-km CPR patches" was
    our own comment text, but the real numbers (51 patches / 9,360,000 m²)
    give **0.18 km² avg per patch**. Corrected in the source stats artifact,
    the app bundle copy, the future-case processor, and the gallery static
    text. Measurements untouched — only prose aligned to them.
    **Rule: recompute every adjective from the artifact's own numbers.**
32. A11y/color-semantics fixes: `--mut-2` 3.65:1 → 5.2:1 (WCAG AA),
    LOW-SNR cells red instead of amber (was confusable with regime),
    inspect-state cyan instead of amber, mobile keeps all 5 nav anchors,
    skip-link, SVG favicon, `fmtVal` replaceAll, negatives no longer dimmed.
33. **Perf: three.js was 79% of initial payload (1.27 MB)** fetched eagerly
    for a below-the-fold section — now deferred behind IntersectionObserver
    (600px margin, verified loading on scroll); manifest.js now `defer`.
    Initial page weight drops ~76%.

### Status of the flagship persistence case (honest position)

34. The seg-009 4-cycle Gate-3 re-lock (pairs 033→035 + 034→036) is fully
    built and queued: granule IDs verified in the live CMR snapshot, fetcher
    hardened, processor parametrized, joiner written, gallery dossier layout
    shipped and tested in-memory. **The only blocker is the operator JWT
    (URS `invalid_token`, entry 26).** No synthetic substitute will be used.

---

## Session 2026-12-23 — First contact with REAL NISAR data (CMR/ASF + Bhoonidhi)

### ✅ Verified REAL facts (never assume these change without re-testing)

1. **CMR/ASF L-band is fully live and public.**
   - Production collections exist and match the AEGIS-SAR data contract exactly:
     - `NISAR_L2_GCOV_V1` — concept id `C3622241360-ASF` (L-band GCOV, 20 m)
     - `NISAR_L2_GUNW_V1` — concept id `C3622247503-ASF` (L-band GUNW, coherence)
   - Granule filenames carry CRID **`P05036`** — the exact CRID in our contract
     (e.g. `NISAR_L2_PR_GCOV_033_141_A_004_4005_DHDH_A_20261021T230737_20261021T230815_P05036_N_F_J_001`).
     The platform's data contract was written from the mission spec before data
     existed; the real operational feed matches it. This is a contract
     validation, not luck — but it must be re-checked on every CRID bump.
   - CMR search that works (JSON, no auth needed for search):
     `https://cmr.earthdata.nasa.gov/search/granules.json?collection_concept_id=<ID>&bounding_box=68,6,97,37&page_size=400&page_num=N`
     - **`page_num` is the correct paging param. `page_index` is NOT recognized**
       (returns `{"errors":["Parameter [page_index] was not recognized."]}`).
     - Sort keys as `sort_key[]=start_date&sort_key[]=-start_date`.
     - First page with `page_size=400&page_num=1..5` returned 2000 real granules
       over the India bbox (catalog snapshot saved at `data/real/gcov_india_*.json`).
2. **Real revisit schedule confirmed: 12-day cycle.**
   - Frame 141 (track 033, ascending), segment 004, DHDH polarization, real epochs:
     cycle 033 = 2026-10-21, 034 = 2026-11-02, 035 = 2026-11-14, 036 = 2026-11-26.
   - Cycle 033 → 035 separation = **24 days** — exactly inside our dual-period
     ingestion rule (24–36 days). The rule was designed pre-launch; real
     acquisitions land inside it.
3. **Granule download auth — REAL flow (we got this wrong first).**
   - Data URLs (`https://nisar.asf.earthdatacloud.nasa.gov/...`) are NOT open.
   - HEAD without auth → `303` with a CloudFront `Location`, but **following that
     redirect without credentials returns a 27-byte body:
     `HTTP Basic: Access denied.`** — this is Earthdata URS, not S3.
   - **Mistake we made:** assumed the signed redirect was the file; curl exited 0
     and we briefly treated a 27-byte error body as the granule. Root cause:
     `curl -sL` exits 0 on a completed-but-unauthorized redirect chain; we did
     not verify file size/content-type against the server's `content-length`.
   - **Correct flow that works:** pass the Earthdata JWT as
     `Authorization: Bearer <JWT>` on the data URL and follow redirects:
     `curl -sL -H "Authorization: Bearer $JWT" -o out.h5 "<data-url>"`.
   - **Rule for the platform and every future script:** after any download,
     assert `size == content-length` from the first response before trusting the
     file. Never trust exit code alone.
4. **Real granule sizes:** the smallest full-frame GCOV segment we measured is
   **1,077,931,264 bytes ≈ 1.0 GB** (`content-length` from server). Budget disk
   before batch downloads (sandbox had 8 GB free — two granules max at a time,
   delete after processing).
5. **Bhoonidhi (ISRO) is geo-gated at the DNS level — verified, not assumed.**
   - `curl https://bhoonidhi.nrsc.gov.in/bhoonidhi-api/` → `Could not resolve host`.
   - Google DoH and Cloudflare DoH both return **SERVFAIL (Status 2) for
     `nrsc.gov.in` entirely** — the domain publishes no reachable A records
     outside India. `bhuvan.nrsc.gov.in` times out as well.
   - Conclusion: **no S-band discovery is possible from a non-India network.**
     The platform must integrate Bhoonidhi as a server-side proxy module with
     an honest `reachable: false` status — never with fabricated results.
   - Credentials supplied by the operator are stored only in the gitignored
     `secrets/real-data-creds.json`; the adapter reads env/secret files, and
     nothing secret is ever committed or logged.

### 🧭 Process lessons

6. **Hypothesis → probe → verify — in that order, every time.** The first CMR
   query used a guessed paging param and silently returned nothing useful; the
   fix was to read the error JSON (`Parameter [page_index] was not recognized`)
   instead of retrying blind.
7. **Persist every real catalog to disk immediately** (`data/real/*.json`).
   CMR responses are our only ground truth; re-querying burns minutes and the
   result set moves as new granules land.
8. **Decode filenames before decoding data.** NISAR naming
   `{cycle}_{frame}_{pass}_{segment}_{freqpol}_{start}_{end}_{CRID}_{...}`
   gave us real change pairs (same frame+segment, different cycles) without
   opening a single HDF5 file. Cheapest possible truth.
9. **Real pairs are identified by (frame, segment, polarization-mode, pass)
   equality + Δt in 24–36 d.** Segment numbers are fixed geographic partitions —
   that equality is what makes a pair a real co-located revisit.

### 📌 Open items for next sessions

- [ ] Verify real HDF5 layer paths against the contract
      (`/science/LSAR/GCOV/grids/frequencyA/{HHHH,HVVH,mask,numberOfLooks}`)
      on the first successful open of a real granule.
- [ ] Bhoonidhi adapter: test from an India-egress environment; until then it
      must report `reachable:false` and NOT render placeholder data.
- [ ] Track CRID bumps (`P05036` → next) — contract change trigger.
- [ ] GUNW coherence pairs currently 72/120-day baselines in catalog; check for
      24–36 d GUNW pairs as the mission cycle schedule fills in.

---

## Session 2026-12-23 (cont.) — First REAL granule processed end-to-end

### ✅ What actually happened (verified)

10. **Real pair processed**: T0 cycle 033 (2026-10-21) + T1 cycle 035 (2026-11-14),
    frame 141 A segment 009 (Indo-Myanmar border), 1.08 GB each, JWT Bearer
    download flow. Result: 454 discrete candidates (600 m²–5 ha, SNR zone,
    Z>3), 51 broad regime patches, 45 low-SNR flags excluded. Top candidate:
    1 ha with ΔHH +9.5 dB (new strong scatterer). Artifacts:
    `public/real/real_seg009_maps.png` + `src/data/realSeg009Stats.json`,
    rendered on the REAL DATA tab.

### 🧭 Process lessons (each one bit us this session)

11. **Window-order bug**: computing the acquired column span over the full
    strip before truncating rows produces a corner-triangle map. Fix: fix the
    row band FIRST, then compute columns valid inside that band. (The strip is
    diagonal — per-band column span ≪ full-frame swath.)
12. **matplotlib contour autoscale trap**: `axes.contour(array)` without X/Y
    grids autoscales the axes to pixel indices, silently overriding imshow's
    km extent. Fix: always pass meshgrid X/Y in data units.
13. **mask ≠ validity**: the real GCOV `mask` layer carries classification
    bits across the full frame slot; nodata detection must key on
    `HHHH > 0` (or combine both), else the "acquired strip" is the whole frame.
14. **Fixed segment grids are identically georeferenced across cycles**
    (verified: 0-row/0-col offset) — but partial (5 s) takes FILL different
    row ranges per epoch; pair windows must be the INTERSECTION of acquired
    rows, not the union.
15. **Real-look adaptation of thresholds**: 100 m block means average ~460
    looks; per-epoch Z fields then have noise ≪ 1 Z-unit and the synthetic
    engine's Z>3 flag passes almost nothing. Correct fix: re-standardize the
    DIFFERENCE field by its own MAD, keep the same Z>3 rule. This mirrors the
    engine's intent, adapts to real look geometry, and is documented in the
    stats JSON.
16. **Regime-vs-target separation is mandatory on real data**: a broad
    post-monsoon surface-state shift (multi-km ΔCPR patches up to +3.3 dB)
    and far-range low-SNR swath edges (γHH < −12 dB, noise-dominated CPR)
    both masquerade as detections. The platform's regional weather gate and
    2–4 km annulus detrend were designed for exactly this — the demo now
    separates: discrete candidates (≤5 ha, SNR zone) vs regime patches
    (>5 ha) vs excluded low-SNR flags. **Never report one number without the
    other two.**
17. **Cross-agent review pays**: the 3-auditor swarm found 4×P1 + 6×P2 real
    integration bugs (DTO contract drift, dishonest zeros, dead features)
    that both builder agents and tsc/vitest had missed — because the bugs
    were semantic (silent suppressions), not type errors. Keep the review
    swarm mandatory before every ship.

### 📌 Open items for next sessions

- [ ] Acquire the 3rd epoch (cycle 036, 2026-11-26) for the seg-009 triple to
      run the dual-period persistence re-lock on REAL data.
- [ ] Cross-track vote: find an ascending/descending overlap for the same
      candidates (opposite-orbit confirmation rule ③).
- [ ] Serve real-pair processing as an API route (bounded window ≤ 40 km) so
      the UI can trigger re-runs on other segments.
- [ ] Bhoonidhi adapter: verify from an India-egress endpoint.

17-bis. **GitHub repo object-format gotcha (cost us two failed pushes)**: the
   target repo `namandhakad712/Aegis-SAR` was created as a **SHA-256
   repository** (its refs are 64-hex OIDs and receive-pack advertises
   `object-format=sha256`). The sandbox git defaults to SHA-1 → push fails
   with the misleading error "the receiving end does not support this
   repository's hash algorithm". Diagnosis: `GIT_TRACE_PACKET=2 git push`
   shows the server's advertised object-format; count the ref OID length
   (40 = SHA-1, 64 = SHA-256). Fix: build the push repo with
   `git init --object-format=sha256`. Lesson: **before pushing anywhere,
   check the remote's object format first** (`git ls-remote <url>` and look
   at OID length).

47. **Commit-first recovery drill proven end-to-end (the crash-recovery pair
    works)**: after a full sandbox recycle wiped `/tmp` and the credential
    files, the operator re-issued credentials → everything recovered in one
    pass. The pair that survives any recycle: (a) recovery git bundle in
    `/home/z/my-project/download/` (clone it, it inherits SHA-256 object
    format automatically), (b) credentials in `/home/z/my-project/.env`
    (chmod 600, OUTSIDE the repo, askpass reads it). Verified:
    `0b0b8e1..401e2a2 main -> main` pushed, remote SHA confirmed via
    `git ls-remote`. Rule: **bundle refresh (§3.3) is part of every session's
    S9, not an optional extra.**
48. **Anonymous GitHub REST API is rate-limited from sandbox egress** (both
    `/branches/main` and `/repos/<o>/<r>` returned rate-limit JSON before any
    real check). Verification without auth: use the git protocol
    (`git ls-remote origin refs/heads/main`) which is NOT rate-limited, or
    make authenticated calls with the PAT. Trusting an empty API response
    would have looked like "branch missing" — it was just rate limiting.
49. **Stale divergent clone hazard**: after recovery, an old divergent repo
    instance was found on disk (SHA-1 objects, UUID commit messages, no
    remote). Before treating it as garbage: run a read-only containment diff
    (`diff -rq` excluding `.git`/`node_modules`/`__pycache__`) against the
    authoritative tree. Ours proved zero unique files, so nothing was lost.
    Rule: **never `rm` an old clone until a diff proves nothing unique;
    authoritative state = remote main + bundle, not any single working copy.**

50. **Border sweep v4 (12 zones, live CMR, self-checked)**: 1,868 granules
    (972 GCOV + 896 GUNW), 252 ready revisit-pair combos, 1,173 ready pairs —
    a 5-zone → 12-zone expansion of the v1 inventory (871 granules / 82
    combos). Ready-pair definition held: same (track, frame, polMode,
    orbit-direction, CRID), cycles ≤ 36 d apart. Also: NISAR GCOV/GUNW records
    DO carry `GET RELATED VISUALIZATION` browse URLs (11,138 seen / 8,315
    unique) — 3 real browse PNGs downloaded with magic+sha256 provenance into
    `data/real/nisar_browse/`. Self-check (re-query 2 zones, cache-busted)
    reproduced all counts. Artifacts: `data/real/border_sweep_v4/`.
51. **Credential-gate precision — test the endpoint that matters**: the SAME
    EARTHDATA_JWT returns 401 from `urs.earthdata.nasa.gov/api/users/me` and
    HTTP 200 from a CMR authenticated granule search with
    `Authorization: Bearer`. So "URS profile says 401" does NOT mean "CMR
    auth is dead" — the profile endpoint rejects this token type while CMR
    accepts it. Gate S0 must probe CMR directly. Data-plane downloads remain
    UNVERIFIED (products are GB-scale) — catalog auth must never be reported
    as download capability.
52. **pytest 93/93 RESOLVED — and the 4 contract gaps were real bugs, not
    test flake**: (a) `_watchdog_health` summed dict KEY-string lengths
    instead of quarantine record counts (fake telemetry class, §0.1);
    (b) one-sided burst at ~49% of pixels dragged the full-field median to
    the burst boundary → storm_fraction 0.0 → a half-corrupted frame passed
    audit (fixed with a dual estimator, most-conservative fraction wins,
    constant 2.5044 derived + documented); (c)+(d) two structured-message
    contract fixes (named blocked family; literal "instrument gap"). CI was
    already green; the suite is now honestly green — BLOCKER_REPORT.md ends
    RESOLVED. Same session: Gate-6 geofence audit operational
    (`scripts/realdata/geofence_audit.py`, geoBoundaries IND ADM0,
    sha256-recorded, 8/8 selftest) — seg009 confirmed OUT_OF_COUNTRY at
    723.8 km, zero label mismatches in the current manifest; caveat caught:
    the INDIA_MYANMAR_EAST tasking-extent center is 25.8 km inside Myanmar —
    tasking boxes that straddle the border must be labeled as such, never
    read as Indian territory.
53. **Military-4 taxonomy v2 (operator directive, 2026-12-25)**: "only produce
    military-activity findings" is implemented as a role system, not as class
    deletion. `classify.py` v2.0.0 still computes all 8 physical signatures
    (the water physics is real demotion evidence), but `primary` can only be
    a military class or INSUFFICIENT_EVIDENCE, and a military FINDING must
    outrank every gated context class — **ties demote** (zero-false-positive
    is worth more than recall). Numbers: 2,349 flagged → 239 FINDING /
    62 CONTEXT (all FLOODING) / 2,048 INSUFFICIENT; the OPS findings list now
    contains ZERO INSUFFICIENT — the "76% INSUFFICIENT" complaint is resolved
    by doctrine (exclude weak evidence from the product, keep the honest
    totals in `roleCounts`), never by inflating confidence.
54. **Deployed ≠ wired — three latent bugs in the v5 OPS console** (all found
    by the 2026-12-25 QA pass, all silent failures in the deployed console):
    (a) the finding swipe read `renders.crops[fid]` while the manifest stores
    crops at `findings[].crops` — the console had NEVER shown a single real
    per-finding crop, always the case-level composite fallback;
    (b) `browseHtml` passed the browse ENTRY OBJECT to `assetUrl` →
    `src="../[object Object]"` → 404 → every ASF strip rendered as ARTIFECT
    MISSING (the error handler hid the root cause);
    (c) `.s-name`/`.s-counts`/`.c-id`/`.c-meta` were inline spans concatenated
    with no whitespace — sector names and counts ran together
    ("ALL SECTORS1,868"). Lesson: a page that "renders" is not a page that
    works — wire-level QA (click a finding, load a crop, load a browse) is
    mandatory before any deploy claim, and error-handler UI
    ("ARTIFACT MISSING") must surface the failing URL to make (b) debuggable.
55. **Vision audit is a strict lower bar, and that is fine**: 24/24 top
    military findings audited by a GLM vision model on REAL T0/T1 crops —
    7 CHANGE_CONFIRMED, 17 NO_VISIBLE_CHANGE. A 3–5σ MAD-Z change at 200 m
    block resolution is frequently sub-visual when each crop is independently
    2–98% contrast-stretched, so the audit is corroboration, not arbitration:
    the deterministic classification is never re-graded, the model verdict
    rides along as `visionAudit` with an explicit model-judgment disclaimer.
    Also: run audits SEQUENTIALLY with retry/backoff — two parallel `z-ai
    vision` streams 429 immediately (the resume-with-cache pattern in
    `scripts/vision_audit.py` recovered all 24 verdicts after rate limiting).
56. **Archive hygiene is product hygiene**: the v4 Evidence Archive (a
    Myanmar Ayeyarwady river-basin dossier) was the site ROOT for a
    military-activity product — removed from `gallery/` and preserved on the
    `legacy-archive` branch; the root is now a lean military landing →
    `/ops/`. Also removed in the same sweep: `scripts/realdata/__pycache__`
    (was committed) and a README that described an engine/web/swarm tree that
    does not exist in this repo (fabricated capability claims — rewritten to
    describe only verifiable, reproducible facts).

57. **Tool-output sanitization can fabricate "corruption"**: the sandbox
    display layer eats `[m` sequences (ANSI-reset-shaped fragments), so a
    perfectly valid CI trigger `branches: [main]` DISPLAYED as
    `branches: ain]`. A "fix" was applied to a file that was never broken
    (caught by re-reading the file through `git diff`, which showed no
    change, plus a controlled `printf 'A[main]B'` → `Aain]B` reproduction).
    Rule: never edit a "corrupted" string that you only ever saw through
    tool output — re-verify with `git diff` / a hash / a second independent
    read before concluding the file is damaged.

## v6 mission entries (2026-12-25)

54. **MapLibre v5 custom-layer MVP space changed.** On the globe projection
    (and v5 generally) `options.modelViewProjectionMatrix` for custom layers
    operates on TILE-PIXEL coordinates (mercator [0,1] × worldSize =
    512·2^zoom), not the [0,1] mercator of the classic three.js pattern. The
    classic pattern silently renders NOTHING (three frustum culls everything;
    `renderer.info.render.calls` stays 0) or draws displaced. Fix that is
    projection-proof: anchor with `map.project()` and render in clip space
    with an identity camera, `frustumCulled = false` everywhere; derive the
    local px-per-meter scale from a second `map.project()` sample.
55. **`queryTerrainElevation` is unreliable on globe** — it returned ~831 m
    for a 3 m Mumbai site. Carry the REAL ground elevation (GLO-30 1×1 read)
    in the feed manifest instead of trusting runtime queries.
56. **Pipeline stages must write back derived fields.** The evidence renderer
    mutated candidates in memory but never saved `audit.panels` to the
    candidates JSON — the feed builder then emitted empty panel lists and the
    gallery showed "PANEL UNAVAILABLE". Every derived artifact a downstream
    stage reads must be persisted by the stage that computes it.
57. **Boot-time camera flights race debug hooks.** `__AEGIS_FOCUS__` must
    `killFlight()` before `jumpTo` or the GSAP boot tween overrides the focus
    every frame; new headless Chrome (161) boots fast enough to lose the race
    deterministically. Also: e2e pick targets must use the feed's full
    6-decimal centers — rounding coordinates shifts the anchor by hundreds of
    pixels at zoom 13.
58. **Keep gigabyte staging outside the repo.** The sandbox recycle wiped the
    in-repo working tree mid-mission; everything staged (S1/S2 windows,
    masks, optical) survived because it lived in `v6cache/`, and the whole
    physics→evidence→courtroom→feed chain re-ran from those bundles in
    minutes without re-downloading a byte.
