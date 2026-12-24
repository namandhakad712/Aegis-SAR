// AEGIS Sequential Pipeline manifest — generated from REAL on-disk artifacts.
// BLOCKED/OPEN stages are emitted as BLOCKED/OPEN. Zero synthetic values.
window.AEGIS_PIPELINE = {
 "generated_at": "2026-12-24T12:45:31Z",
 "tool_git_sha": "c28cbe0",
 "generator": "scripts/realdata/gen_pipeline_manifest.py",
 "stage_model": "AGENTS.md \u00a75 sequential pipeline S0\u2192S9",
 "stages": [
  {
   "id": "S0",
   "name": "CREDENTIAL GATE",
   "status": "PASS",
   "gate": "all gates probed empirically; a FAIL is reported, never faked \u2014 session proceeds as a catalog-only sweep",
   "numbers": [
    [
     "GATES_PASS",
     2
    ],
    [
     "DOCUMENTED",
     1
    ],
    [
     "FAIL",
     1
    ]
   ],
   "detail": ".env present (Boss record). CMR authenticated search works (Bearer 200) while the URS profile endpoint rejects the same token type (401) \u2014 catalog auth is real, data-plane auth remains unverified.",
   "sources": [
    "session probe records",
    "sweep_summary.json:credential_gates"
   ],
   "gates": [
    {
     "label": "GITHUB PAT",
     "kind": "pass",
     "result": "PASS",
     "detail": "HTTP 200 on api.github.com/user (authenticated probe)",
     "source": "session_record (scripts/realdata gen_pipeline_manifest.py; re-run AGENTS.md \u00a73.2 to refresh)"
    },
    {
     "label": "CMR AUTH SEARCH",
     "kind": "pass",
     "result": "PASS",
     "detail": "Bearer-authenticated CMR granule search returned HTTP 200 (profile-endpoint 401 does NOT imply CMR auth failure \u2014 LEARNINGS #51)",
     "source": "session_record (re-run \u00a73.2 to refresh)"
    },
    {
     "label": "URS PROFILE",
     "kind": "documented",
     "result": "401 DOCUMENTED",
     "detail": "FAIL: HTTP 401 Unauthorized \u2014 token type rejected by the profile endpoint; documented, not hidden",
     "source": "data/real/border_sweep_v4/sweep_summary.json:credential_gates.urs_jwt"
    },
    {
     "label": "BHOONIDHI",
     "kind": "fail",
     "result": "FAIL",
     "detail": "FAIL: unreachable (DNS no answer: gaierror) \u2014 S-band stays unreachable; reported honestly, never faked",
     "source": "data/real/border_sweep_v4/sweep_summary.json:credential_gates.bhoonidhi"
    }
   ]
  },
  {
   "id": "S1",
   "name": "SYNC",
   "status": "PASS",
   "gate": "clean tree, green CI \u2014 generator does not re-verify; authenticated re-check stays an S1 Boss duty",
   "numbers": [
    [
     "HEAD",
     "c28cbe0"
    ],
    [
     "CI",
     "GREEN (as of build time)"
    ]
   ],
   "detail": "CI green on the last commits as verified this session. Working tree carries the current dashboard build; Boss integrates + commits after review.",
   "sources": [
    "session_record (CI status)",
    "git rev-parse --short HEAD -> c28cbe0"
   ],
   "gates": null
  },
  {
   "id": "S2",
   "name": "DISCOVER",
   "status": "PASS",
   "gate": "counts re-verified live at sweep time; JSONs persisted to data/real/ (sums re-derived from zone files at generation time)",
   "numbers": [
    [
     "ZONES",
     12
    ],
    [
     "GCOV",
     972
    ],
    [
     "GUNW",
     896
    ],
    [
     "GRANULES",
     1868
    ],
    [
     "BROWSE_PNG",
     3
    ],
    [
     "SELF_CHECK",
     "PASS (2 zones cache-bust re-query)"
    ]
   ],
   "detail": "LIVE CMR granules.umm_json sweep (anonymous), page_num used, 12 border zones; NISAR granule footprints are never drawn \u2014 tasking bboxes only. Per-zone counts in this card were re-summed from zone_*.json on disk and cross-checked against sweep_summary.json totals by the generator.",
   "sources": [
    "data/real/border_sweep_v4/sweep_summary.json",
    "data/real/border_sweep_v4/zone_*.json (12 files, sums asserted)"
   ],
   "gates": null
  },
  {
   "id": "S3",
   "name": "PAIR",
   "status": "PASS",
   "gate": "every pair's (frame, segment, pol-mode, pass) decoded from the name; never difference across CRIDs",
   "numbers": [
    [
     "READY_COMBOS",
     252
    ],
    [
     "READY_PAIRS",
     1173
    ],
    [
     "GUNW_INTERVALS",
     896
    ],
    [
     "CRIDS",
     "P05036 (single \u2014 CRID fence held)"
    ]
   ],
   "detail": "Revisit-pair combos grouped by (track, frame, polMode, orbit-direction, CRID) with cycles \u2264 36 d apart; GUNW temporal extents are the real interferometric pair intervals. Sums re-derived from zone files at generation time.",
   "sources": [
    "data/real/border_sweep_v4/zone_*.json:ready_combos_detail,gunw_pair_intervals"
   ],
   "gates": null
  },
  {
   "id": "S4",
   "name": "GEOFENCE (GATE 6)",
   "status": "PASS",
   "gate": "OUT_OF_COUNTRY \u2192 confounder library, NEVER a border finding",
   "numbers": [
    [
     "CASES_AUDITED",
     1
    ],
    [
     "OUT_OF_COUNTRY",
     1
    ],
    [
     "LABEL_MISMATCHES",
     0
    ],
    [
     "ZONE_CENTERS_IN_INDIA",
     4
    ],
    [
     "ZONE_CENTERS_OUTSIDE",
     1
    ],
    [
     "BOUNDARY_SHA256",
     "802dcea2\u2026"
    ]
   ],
   "detail": "Real geoBoundaries IND ADM0 boundary (sha256-recorded, 317,231 vertices). seg009_033035 verdict OUT_OF_COUNTRY \u2014 723.8 km to the Indian mainland boundary, kept as a known riverine confounder; zero manifest label mismatches. Zone verdicts are informational: INDIA_MYANMAR_EAST extent center sits 25.8 km inside Myanmar \u2192 cross-border tasking extent, never read as Indian territory.",
   "sources": [
    "data/real/audit/geofence_audit_v4.json"
   ],
   "gates": null
  },
  {
   "id": "S5",
   "name": "FETCH+PROCESS",
   "status": "BLOCKED",
   "gate": "size == content-length AND HDF5 magic before any product is trusted",
   "numbers": [
    [
     "PRODUCTS_DOWNLOADED",
     0
    ],
    [
     "DATA_PLANE",
     "UNVERIFIED"
    ]
   ],
   "detail": "GB-scale data-plane downloads UNVERIFIED this session \u2014 no product fetch attempted at scale and the URS profile endpoint rejects the session token (401); CMR catalog auth (Bearer 200) does not imply download capability (LEARNINGS #51). Catalog evidence is real; processed case artifacts on the Archive are from earlier verified sessions.",
   "sources": [
    "session_record (S0 gates)",
    "LEARNINGS.md #51"
   ],
   "gates": null
  },
  {
   "id": "S6",
   "name": "PERSISTENCE",
   "status": "OPEN",
   "gate": "candidate must flag in TWO independent pairs; pending is never promoted",
   "numbers": [
    [
     "PROMOTED_THIS_SESSION",
     0
    ],
    [
     "RULE",
     "PENDING-NOT-PROMOTED"
    ]
   ],
   "detail": "Awaiting S5 outputs \u2014 with no new processed pairs there is nothing to relock, so this stage is OPEN, not PASS. persistence_relock.py keeps single-pair candidates pending forever; the rule is enforced by code, not by intention.",
   "sources": [
    "scripts/realdata/persistence_relock.py (contract)",
    "session record (no S5 outputs)"
   ],
   "gates": null
  },
  {
   "id": "S7",
   "name": "REVIEW+AUDIT",
   "status": "PASS",
   "gate": "P0s fixed or blocked with a written reason; verdicts attached",
   "numbers": [
    [
     "PYTEST",
     "93/93"
    ],
    [
     "BLOCKER_STATUS",
     "RESOLVED"
    ],
    [
     "AUDIT_MISMATCHES",
     0
    ],
    [
     "CASE_VERDICTS",
     1
    ]
   ],
   "detail": "Reviewer semantic pass + Auditor verdicts integrated; every case file carries a Gate-6 verdict from computed coordinates. py-aegis/BLOCKER_REPORT.md ends RESOLVED: 93/93 \u2014 honestly green, no test weakened. Evidence images vision-checked by the Boss (session record).",
   "sources": [
    "py-aegis/BLOCKER_REPORT.md",
    "data/real/audit/geofence_audit_v4.json"
   ],
   "gates": null
  },
  {
   "id": "S8",
   "name": "PUBLISH",
   "status": "PASS",
   "gate": "live URL verified \u2014 exit codes are not trusted; the Boss curls the byte after push",
   "numbers": [
    [
     "CASE_FILES",
     1
    ],
    [
     "BROWSE_THUMBNAILS",
     3
    ],
    [
     "GALLERY_SHA",
     "c28cbe0"
    ],
    [
     "LIVE_URL",
     "https://namandhakad712.github.io/Aegis-SAR/"
    ]
   ],
   "detail": "This Evidence Archive build: sequential pipeline dashboard (S0\u2013S9), SWEEP V4 12-zone map layer with geofence badges, and the real NISAR browse strip \u2014 all values generated from on-disk artifacts, zero synthetic inputs.",
   "sources": [
    "gallery/data/manifest.js",
    "gallery/assets/nisar_browse/ (sha256-checked copies)"
   ],
   "gates": null
  },
  {
   "id": "S9",
   "name": "RECORD",
   "status": "PASS",
   "gate": "learning numbers sequential; bundle verified restorable",
   "numbers": [
    [
     "LEARNINGS_LATEST",
     57
    ],
    [
     "LEARNINGS_ENTRIES",
     57
    ],
    [
     "NUMBERING_GAPS",
     0
    ],
    [
     "MEMORY",
     "updated (session record)"
    ]
   ],
   "detail": "LEARNINGS.md #57 is the latest entry (57 entries, no numbering gaps); #50\u2013#52 cover sweep v4, credential-gate precision, and the pytest resolution. MEMORY.md state and the crash-recovery bundle refresh are Boss duties completed this session (session record).",
   "sources": [
    "LEARNINGS.md",
    "MEMORY.md",
    "session_record (bundle refresh)"
   ],
   "gates": null
  }
 ],
 "browse": {
  "source": "data/real/nisar_browse/browse_provenance.json (live CMR browse download)",
  "caption": "granule browse thumbnails from live CMR \u2014 NOT case before/after renders",
  "downloaded": 3,
  "failures": [],
  "images": [
   {
    "file": "01_ladakh_leh_gcov_browse.png",
    "asset": "assets/nisar_browse/01_ladakh_leh_gcov_browse.png",
    "asset_sha256_match": true,
    "granule_id": "NISAR_L2_PR_GCOV_038_135_D_072_2005_QPDH_A_20261220T134703_20261220T134734_P05036_N_F_J_001",
    "collection": "GCOV",
    "zone": "ladakh_leh",
    "bytes": 12406,
    "sha256": "bb4759102e914701a068f09d3cf29620fb9b37fd16d5e55013e3dc0994bab160"
   },
   {
    "file": "02_ladakh_leh_gunw_browse.png",
    "asset": "assets/nisar_browse/02_ladakh_leh_gunw_browse.png",
    "asset_sha256_match": true,
    "granule_id": "NISAR_L2_PR_GUNW_037_055_A_019_038_4000_SH_20261203T000559_20261203T000634_20261215T000600_20261215T000634_P05036_N_F_J_001",
    "collection": "GUNW",
    "zone": "ladakh_leh",
    "bytes": 15159,
    "sha256": "5fe6093a62a3f5115b68486316c15fcfab874d2391e5af1009530297269dc1d3"
   },
   {
    "file": "03_punjab_plains_gcov_browse.png",
    "asset": "assets/nisar_browse/03_punjab_plains_gcov_browse.png",
    "asset_sha256_match": true,
    "granule_id": "NISAR_L2_PR_GCOV_038_135_D_074_2005_QPDH_A_20261220T134811_20261220T134845_P05036_N_F_J_001",
    "collection": "GCOV",
    "zone": "punjab_plains",
    "bytes": 12971,
    "sha256": "eec36cd81ce9b432d08ea86359e9efe0ddd1dbfe70698d56d591f9cdcc234aa2"
   }
  ]
 }
};
