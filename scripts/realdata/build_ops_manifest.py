#!/usr/bin/env python3
"""Build the OPS workstation data layer: gallery/ops/data/renders.js
(window.AEGIS_RENDERS) from REAL case artifacts, copying every referenced
asset into gallery/assets/ (the gh-pages tree). Idempotent — rerun when new
cases land. Every path/number comes from real artifacts; nothing invented.

TAXONOMY v2 (military-4 doctrine): the manifest `findings` list carries ONLY
military FINDING-role candidates (NEW_HARD_SCATTERER / STRUCTURE_OR_FOUNDATION
/ SURFACE_DISTURBANCE_EXCAVATION / TRACK_OR_BERM_FORMATION). Water, vegetation,
riverine and regime signatures are demoted by classify.py to context and never
appear as findings — the case-level `roleCounts` / `contextDemotionCounts`
keep the honest totals.

Contract (implemented by gallery/ops/js/ops.js):
window.AEGIS_RENDERS = { version, generatedUtc, cases: [...] }
Case render URLs are gallery-root-relative (ops.js prefixes ../ from /ops/).
"""
from __future__ import annotations

import glob
import json
import os
import re
import shutil

REPO = "/home/z/my-project/aegis-push"
GALLERY = f"{REPO}/gallery"
CASES = f"{REPO}/data/real/cases"
RENDERS = f"{REPO}/public/real/renders"
BROWSE_SITE = f"{REPO}/public/real/browse"
ASSETS = f"{GALLERY}/assets"
OUT_JS = f"{GALLERY}/ops/data/renders.js"


def parse_granule(gid: str) -> dict:
    f = gid.split("_")
    # NISAR_L2_PR_GCOV_{cycle}_{track}_{pass}_{segment}_{take}_{pol}_{dir}_{start}...
    return {"cycle": int(f[4]), "track": f[5], "pass": f[6], "segment": f[7],
            "take": f[8], "pol": f[9]}


def main() -> None:
    os.makedirs(f"{ASSETS}/renders", exist_ok=True)
    os.makedirs(f"{ASSETS}/browse", exist_ok=True)
    browse_src = json.load(open(f"{REPO}/data/real/pick/browse_provenance.json"))

    cases = []
    for sj in sorted(glob.glob(f"{CASES}/*_stats.json")):
        case_id = os.path.basename(sj)[: -len("_stats.json")]
        stats = json.load(open(sj))
        rman_path = f"{RENDERS}/{case_id}/manifest.json"
        if not os.path.exists(rman_path):
            print(f"SKIP {case_id}: no render manifest yet")
            continue
        rman = json.load(open(rman_path))

        # copy render artifacts into the gallery tree
        os.makedirs(f"{ASSETS}/renders/{case_id}", exist_ok=True)
        for name in rman.get("artifacts", {}):
            src = f"{RENDERS}/{case_id}/{name}"
            if os.path.exists(src):
                shutil.copy2(src, f"{ASSETS}/renders/{case_id}/{name}")
        shutil.copy2(sj, f"{ASSETS}/renders/{case_id}/stats.json")

        g0 = parse_granule(stats["t0"]["granuleId"])
        g1 = parse_granule(stats["t1"]["granuleId"])
        cmeta = stats.get("classificationMeta") or {}
        # operator vision audit (model judgment on real crops — QA layer only)
        vpath = f"{CASES}/{case_id}_vision_audit.json"
        vaudit = json.load(open(vpath)) if os.path.exists(vpath) else None
        vmap = {r["id"]: r for r in (vaudit or {}).get("results", [])}
        findings = []
        for c in stats.get("flaggedClusters", []):
            cl = c.get("classification") or {}
            if cl.get("role") != "FINDING":
                continue  # military-4 doctrine: FINDING role only
            audits = {a["id"]: a for a in stats.get("geoAudit", {}).get("clusters", [])}
            au = audits.get(c["id"], {})
            crops = {}
            for tag in ("t0", "t1"):
                p = f"assets/renders/{case_id}/crop_{c['id']:03d}_{tag}.png"
                if os.path.exists(f"{GALLERY}/{p}"):
                    crops[tag] = p
            findings.append({
                "id": c["id"], "lat": c["lat"], "lon": c["lon"],
                "areaM2": c["area_m2"], "pixels100m": c["pixels_100m"],
                "dZHH": c["mean_dHH_dB"], "dZCPR": c["mean_dCPR_dB"],
                "dHHdBTrue": c.get("mean_dHH_dB_true"),
                "dCPRdBTrue": c.get("mean_dCPR_dB_true"),
                "zStruct": c["mean_Zstruct_std"],
                "bboxRowsBlk": c.get("bboxRows_blk"), "bboxColsBlk": c.get("bboxCols_blk"),
                "fillRatio": c.get("fillRatio"),
                "geo": {"inCountry": au.get("inCountry"),
                        "nearestBorderKm": au.get("nearestBorder_km")},
                "epochPresence": stats.get("epochPresence", {}).get("candidates", {}).get(str(c["id"]), {}),
                "classification": cl if cl else {"primary": "UNCLASSIFIED",
                                                 "role": "INSUFFICIENT",
                                                 "confidence": "NONE",
                                                 "confidencePct": 0,
                                                 "hypotheses": []},
                "crops": crops,
                "visionAudit": ({"verdict": v["verdict"], "reason": v.get("reason")}
                                if (v := vmap.get(c["id"])) else None),
            })
        # findings ranked by classification confidence, then structural Z
        findings.sort(key=lambda f: (-(f["classification"].get("confidencePct") or 0),
                                     -abs(f.get("zStruct") or 0)))
        zone = rman.get("zone") or case_id.split("_")[0]
        browse = {}
        for e in browse_src.get("zones", {}).get(zone, []):
            src_jpg = f"{BROWSE_SITE}/{zone}_c{e['cycle']}.jpg"
            p = f"assets/browse/{zone}_c{e['cycle']}.jpg"
            # v2 fix: gate on the SOURCE existence (the old check gated on the
            # destination, so a clean tree never copied the strips at all)
            if os.path.exists(src_jpg):
                os.makedirs(f"{ASSETS}/browse", exist_ok=True)
                shutil.copy2(src_jpg, f"{GALLERY}/{p}")
                browse[str(e["cycle"])] = {
                    "url": p, "date": e["date"], "granuleId": e["granuleId"],
                    "source": "REAL ASF BROWSE — strip quicklook, NOT an AEGIS detection"}
        cases.append({
            "caseId": case_id, "zone": zone, "region": stats.get("region"),
            "pair": {"t0Cycle": g0["cycle"], "t1Cycle": g1["cycle"],
                     "t0Date": stats["t0"]["utc"][:10], "t1Date": stats["t1"]["utc"][:10],
                     "revisitDays": stats.get("revisitDays")},
            "historyCycle": None,
            "crid": stats.get("crid"), "track": g0["track"], "pass": g0["pass"],
            "segment": g0["segment"], "pol": g0["pol"],
            "orbit": stats.get("orbitPassDirection") or g0["pass"],
            "stripCorners": stats.get("stripCornersLatLon"),
            "windowCorridorBlocks": stats.get("window", {}).get("corridorBlocks"),
            "flaggedCount": stats.get("flaggedCount"),
            "flaggedAreaTotalM2": stats.get("flaggedAreaTotal_m2"),
            "militaryFindingCount": stats.get("militaryFindingCount", len(findings)),
            "classHistogram": cmeta.get("militaryClassCounts") or {},
            "roleCounts": cmeta.get("roleCounts") or {},
            "contextDemotionCounts": cmeta.get("contextDemotionCounts") or {},
            "regimeSeparation": stats.get("regimeSeparation"),
            "visionAuditSummary": ({
                "findingsAudited": (vaudit or {}).get("audit", {}).get("findingsAudited"),
                "changeConfirmed": sum(1 for r in (vaudit or {}).get("results", [])
                                        if r.get("verdict") == "CHANGE_CONFIRMED"),
                "noVisibleChange": sum(1 for r in (vaudit or {}).get("results", [])
                                        if r.get("verdict") == "NO_VISIBLE_CHANGE"),
                "disclaimer": "GLM vision model judgment on REAL before/after crops; QA layer "
                              "only — the deterministic classification is never re-graded",
            } if vaudit else None),
            "findings": findings,
            "renders": {
                "hhT0": f"assets/renders/{case_id}/hh_t0.png",
                "hhT1": f"assets/renders/{case_id}/hh_t1.png",
                "hvT0": f"assets/renders/{case_id}/hv_t0.png",
                "hvT1": f"assets/renders/{case_id}/hv_t1.png",
                "compT0": f"assets/renders/{case_id}/composite_t0.png",
                "compT1": f"assets/renders/{case_id}/composite_t1.png",
                "dzMap": f"assets/renders/{case_id}/dz_map.png",
                "reliefHH": f"assets/renders/{case_id}/relief_hh_heightmap.png",
                "reliefDZ": f"assets/renders/{case_id}/relief_dz_heightmap.png",
                "reliefTex": f"assets/renders/{case_id}/relief_texture.png",
            },
            "browse": browse,
            "statsUrl": f"assets/renders/{case_id}/stats.json",
            "provenance": {
                "boundary": "geoBoundaries IND ADM0 (gbOpen) — sha256-provenance in data/real/audit/",
                "integrityGate": rman.get("integrityGate", ""),
                "pipeline": stats.get("pipeline"),
                "blockScaleM": stats.get("blockScaleM"),
                "granuleT0": stats["t0"]["granuleId"],
                "granuleT1": stats["t1"]["granuleId"],
            },
        })
        print(f"case {case_id}: {len(findings)} military findings / "
              f"{stats.get('flaggedCount')} flagged, zone {zone}")

    payload = {
        "version": "v5-real-2",
        "generatedUtc": __import__("datetime").datetime.utcnow().isoformat() + "Z",
        "mission": {
            "platform": "AEGIS-SAR OPS",
            "sensor": "NASA-ISRO NISAR L-band GCOV (ASF distribution)",
            "collection": "NISAR_L2_GCOV_V1 · C3622241360-ASF",
            "crid": "P05036",
            "taxonomy": {
                "militaryPrimary": ["NEW_HARD_SCATTERER", "STRUCTURE_OR_FOUNDATION",
                                    "SURFACE_DISTURBANCE_EXCAVATION", "TRACK_OR_BERM_FORMATION"],
                "contextOnly": ["VEGETATION_CLEARANCE", "FLOODING_OR_SURFACE_WATER",
                                "RIVERINE_DYNAMIC", "REGIME_ARTIFACT"],
                "doctrine": ("findings list military-activity candidates only; water, "
                             "vegetation, river and regime signatures are demoted to "
                             "context by the deterministic classifier (Gate-7 v2) and "
                             "never reported as findings"),
            },
            "honesty": "every value from real HDF5 pixels or the live CMR catalog; "
                       "missing fields render as '—'; S-band (Bhoonidhi) is DNS-geo-gated "
                       "from non-India egress and is reported unreachable, never faked; "
                       "visionAudit fields are model judgment on real crops, flagged as such",
        },
        "cases": cases,
    }
    os.makedirs(os.path.dirname(OUT_JS), exist_ok=True)
    with open(OUT_JS, "w") as fh:
        fh.write("/* GENERATED by scripts/realdata/build_ops_manifest.py — real artifacts only. "
                 "Do not hand-edit. */\nwindow.AEGIS_RENDERS = ")
        fh.write(json.dumps(payload, indent=1))
        fh.write(";\n")
    # validation: every referenced file exists
    missing = []
    for c in cases:
        for k, v in c["renders"].items():
            if not os.path.exists(f"{GALLERY}/{v}"):
                missing.append(f"{c['caseId']}:{k}")
        for fnd in c["findings"]:
            for tag, p in fnd["crops"].items():
                if not os.path.exists(f"{GALLERY}/{p}"):
                    missing.append(f"{c['caseId']}:crop {fnd['id']} {tag}")
    print("cases:", len(cases), "| findings:", sum(len(c["findings"]) for c in cases))
    print("missing assets:", missing if missing else "NONE")


if __name__ == "__main__":
    main()
