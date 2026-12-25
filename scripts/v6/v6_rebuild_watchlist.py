#!/usr/bin/env python3
"""Reconstruct data/real/v6/aoi_watchlist.json from the staged bundle metas
(the original watchlist was lost with the stale tree; each *_meta.json embeds
the exact aoi dict the stager read — byte-faithful reconstruction)."""
import glob
import json
import os

STG = "/home/z/my-project/v6cache/staged"
OUT = "/home/z/my-project/aegis-push/data/real/v6/aoi_watchlist.json"

aois = []
for p in sorted(glob.glob(f"{STG}/*_meta.json")):
    m = json.load(open(p))
    a = m["aoi"]
    assert a["id"] == os.path.basename(p)[:-len("_meta.json")]
    aois.append(a)

os.makedirs(os.path.dirname(OUT), exist_ok=True)
doc = {
    "schema": "aegis.v6.watchlist/1.0",
    "note": ("Reconstructed 1:1 from v6cache/staged/*_meta.json after the "
             "sandbox recycle; each entry is the exact dict the stager used, "
             "including OSM/geoBoundaries verification refs."),
    "aois": aois,
}
json.dump(doc, open(OUT, "w"), indent=1)
kinds = {}
for a in aois:
    kinds[a["kind"]] = kinds.get(a["kind"], 0) + 1
print(f"watchlist rebuilt: {len(aois)} AOIs, kinds={kinds}")
print("ids:", [a["id"] for a in aois])
