#!/usr/bin/env python3
"""Build the OPS workstation data layer: gallery/ops/data/renders.js
(window.AEGIS_RENDERS) from REAL case artifacts, copying every referenced
asset into gallery/assets/ (the gh-pages tree). Idempotent — rerun when new
cases land. Every path/number comes from real artifacts; nothing invented.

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
        findings = []
        for c in stats.get("flaggedClusters", []):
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
                "classification": c.get("classification", {"primary": "UNCLASSIFIED",
                                                           "confidence": "NONE",
                                                           "confidencePct": 0,
                                                           "hypotheses": []}),
                "crops": crops,
            })
        zone = rman.get("zone") or case_id.split("_")[0]
        browse = {}
        for e in browse_src.get("zones", {}).get(zone, []):
            p = f"assets/browse/{zone}_c{e['cycle']}.jpg"
            if os.path.exists(f"{GALLERY}/{p}"):
                shutil.copy2(f"{BROWSE_SITE}/{zone}_c{e['cycle']}.jpg", f"{GALLERY}/{p}")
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
            "regimeSeparation": stats.get("regimeSeparation"),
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
        print(f"case {case_id}: {len(findings)} findings, zone {zone}")

    payload = {
        "version": "v5-real-1",
        "generatedUtc": __import__("datetime").datetime.utcnow().isoformat() + "Z",
        "mission": {
            "platform": "AEGIS-SAR OPS",
            "sensor": "NASA-ISRO NISAR L-band GCOV (ASF distribution)",
            "collection": "NISAR_L2_GCOV_V1 · C3622241360-ASF",
            "crid": "P05036",
            "honesty": "every value from real HDF5 pixels or the live CMR catalog; "
                       "missing fields render as '—'; S-band (Bhoonidhi) is DNS-geo-gated "
                       "from non-India egress and is reported unreachable, never faked",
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
