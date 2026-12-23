# scripts/realdata — honest REAL-data pipeline

Every step here touches only REAL catalog facts and REAL HDF5 pixels. Nothing
synthetic, no placeholders, no assumed URLs. Credentials are read from the
gitignored `.env` (see `.env.example`) — never committed, never printed.

## Pipeline contract

```
CMR discovery (already snapshotted in data/real/)     [facts]
        |
        v
fetch_granule.py <GRANULE_ID> <out.h5>                [verified download]
  - HEAD with Earthdata Bearer -> content-length + final host
  - curl -L download (urllib strips Authorization on redirect; curl keeps it)
  - VERIFY: size == content-length AND HDF5 magic — else delete and fail
        |
        v
process_pair.py --t0 a.h5 --t1 b.h5 --prefix <seg>_<c0><c1> --outdir data/real/cases
  - identical physics to the verified seg-009 demo: gamma0 dB -> 2-4 km annulus
    detrend -> MAD Z -> difference-field re-standardization -> Z>3 clusters
  - SNR-zone / regime / low-SNR separation (never report one without the others)
  - asserts ingestion rules: same CRID (R2), same frame/segment/pass/pol (R3)
  - writes <prefix>_stats.json + <prefix>_maps.png, deletes H5s (disk budget)
        |
        v
persistence_relock.py --pair-a A.json --pair-b B.json --prefix <seg>
  - Gate 3 dual-period persistence: candidates must re-lock in the NEXT
    independent pair (no shared epoch). Site join <= 150 m on the fixed 100 m
    grid + consistent elevated dHH. pending lists are never promoted.
        |
        v
build_gallery_manifest.py  -> gallery/data/manifest.js + assets copies
  - collects every case artifact into the Evidence Archive manifest
  - re-run any time a new case lands, then re-push the gh-pages branch
```

## Environment variables (gitignored `.env`)

`EARTHDATA_JWT` — Earthdata URS bearer token for ASF downloads.
`BHOONIDHI_USERNAME` / `BHOONIDHI_PASSWORD` — ISRO Bhoonidhi (DNS-geo-gated
from non-India egress; the platform reports `reachable:false` honestly).
`GITHUB_TOKEN` — repo push credential (orchestrator use only).

## Known-good data (as of 2026-12-23)

- Frame 141 A / DHDH / segments 004 + 009-020 × cycles 033-036 exist in the
  live CMR catalog (CRID P05036), snapshot at `data/real/gcov_india_*.json`.
- Segment 009 pair 033->035 (24 d) fully processed: 454 discrete candidates,
  51 regime patches, 45 low-SNR flags — `public/real/real_seg009_maps.png`.
- Segment 009 cycles 034+036 are queued for download behind
  `urs_retry_loop.sh` (10-min token probe). After they land, the 4-cycle
  Gate-3 persistence re-lock (033->035 AND 034->036) becomes the flagship
  case of the Evidence Archive.

## Status of external dependencies (verified, not assumed)

- URS outage window ~13:15-14:20 UTC 2026-12-23; after recovery the operator
  JWT validates as `invalid_token` server-side — reissue required. The retry
  loop automates the rest; do NOT hand-edit granule data while it waits.
- Bhoonidhi: DNS SERVFAIL outside India — no S-band discovery possible from
  this egress. Never fabricate S-band results.
