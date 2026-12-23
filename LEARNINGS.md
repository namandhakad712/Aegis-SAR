# LEARNINGS.MD — AEGIS-SAR Long-Term Mistake & Improvement Log

> Purpose: durable record of what actually happened when we touched the real
> world — mistakes made, root causes, corrections, and verified facts that must
> never be faked or assumed. Updated every work session. Newest entries on top.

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
