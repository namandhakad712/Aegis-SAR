#!/usr/bin/env python3
"""Finalize the Thar reclassification (operator-verified in the prior round):

The old nc_thar_dunes box (70.25, 26.35) turned out to hold REAL peripheral
cropland expansion, so it is re-labeled thar_agri_expansion (strategic watch)
and the Thar negative-control role moves to nc_thar_dunes2 (barren dune core).
The staged S1 bundle is byte-identical (sha256 c5bca59f...) — only labels move.

Steps:
  1. supersede staged/nc_thar_dunes_* -> superseded/ (physics/feed globs skip it)
  2. clone masks + optical artifacts under the new name (identical pixels/grid)
  3. rewrite thar_agri_expansion_meta.json's aoi dict (id/kind/name/verified)
  4. rebuild data/real/v6/aoi_watchlist.json (11 AOIs)
"""
import glob
import json
import os
import shutil

V6 = "/home/z/my-project/v6cache"
STG = f"{V6}/staged"
SUP = f"{V6}/superseded"
OUT = "/home/z/my-project/aegis-push/data/real/v6/aoi_watchlist.json"
OLD = "nc_thar_dunes"
NEW = "thar_agri_expansion"

os.makedirs(SUP, exist_ok=True)

# 1. supersede the old NC staged bundle
for p in glob.glob(f"{STG}/{OLD}_*"):
    dst = os.path.join(SUP, os.path.basename(p))
    if not os.path.exists(dst):
        shutil.move(p, dst)
print("superseded:", sorted(os.listdir(SUP)))

# 2. masks + optical under the new name (byte-identical inputs, same grid)
shutil.copy2(f"{V6}/masks/{OLD}_masks.npz", f"{V6}/masks/{NEW}_masks.npz")
for tag in ("t0", "t1"):
    for ext, kind in (("_opt.npz", "opt"), ("_visual.png", "opt")):
        src = f"{V6}/opt/{OLD}_{tag}{ext}"
        if os.path.exists(src):
            shutil.copy2(src, f"{V6}/opt/{NEW}_{tag}{ext}")
print("opt files for", NEW, ":", sorted(glob.glob(f"{V6}/opt/{NEW}_*")))

# 3. rewrite the meta's aoi dict — honest re-label, everything else untouched
mp = f"{STG}/{NEW}_meta.json"
meta = json.load(open(mp))
assert meta["aoi"]["id"] == OLD
old_center = meta["aoi"]["center"]
meta["aoi"] = {
    "id": NEW,
    "center": old_center,
    "halfWidthKm": meta["aoi"]["halfWidthKm"],
    "kind": "agri-expansion-watch",
    "name": "Thar desert-margin cropland expansion watch (Jaisalmer district, Rajasthan)",
    "activity": ("Desert-margin agricultural expansion near the Desert National "
                 "Park belt: new field clearance/irrigation parcels at the "
                 "cropland-dune interface, publicly visible in Sentinel-2 "
                 "optical change. Box was re-labeled from NEGATIVE-CONTROL to a "
                 "strategic agri-expansion watch after the v6 courtroom verified "
                 "real change; the Thar negative-control role moved to "
                 "nc_thar_dunes2 (barren dune core)."),
    "verified": {
        "coords": ("Same 70.25E 26.35N box as the original Desert National Park "
                   "periphery watch (Wikipedia geo refs retained); reclassification "
                   "recorded in LEARNINGS v6"),
        "status": ["courtroom-verified change (prior round)",
                   "Wikipedia Desert National Park"],
        "urls": ["https://en.wikipedia.org/wiki/Desert_National_Park"],
    },
    "confidence": "MED",
    "reclassifiedFrom": "nc_thar_dunes (NEGATIVE-CONTROL)",
    "stagedBundleSha256": "c5bca59f812081ba774ddf6fd5bb0f6845d1cbda324d790115804c844cfd9af0",
}
json.dump(meta, open(mp, "w"), indent=1)
print("meta aoi.id ->", json.load(open(mp))["aoi"]["id"],
      "| kind ->", json.load(open(mp))["aoi"]["kind"])

# 4. rebuild the watchlist from the surviving metas
aois = []
for p in sorted(glob.glob(f"{STG}/*_meta.json")):
    m = json.load(open(p))
    a = dict(m["aoi"])
    assert a["id"] == os.path.basename(p)[:-len("_meta.json")], p
    aois.append(a)
os.makedirs(os.path.dirname(OUT), exist_ok=True)
doc = {
    "schema": "aegis.v6.watchlist/1.0",
    "note": ("Reconstructed 1:1 from v6cache/staged/*_meta.json after the "
             "sandbox recycle; each entry is the exact dict the stager used "
             "(thar box re-labeled per its reclassification record). "
             "nc_thar_dunes is superseded by nc_thar_dunes2 + thar_agri_expansion."),
    "aois": aois,
}
json.dump(doc, open(OUT, "w"), indent=1)
kinds = {}
for a in aois:
    kinds[a["kind"]] = kinds.get(a["kind"], 0) + 1
print(f"watchlist rebuilt: {len(aois)} AOIs, kinds={kinds}")
print("ids:", [a["id"] for a in aois])
