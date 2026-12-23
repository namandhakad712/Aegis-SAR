#!/usr/bin/env python3
"""CMR hunt: REAL NISAR granules over ACTUAL Indian border-adjacent zones.

The seg-009 case sits in Myanmar's Ayeyarwady basin — outside India and
irrelevant to border monitoring. This script queries the LIVE NASA CMR
(no auth needed for search) for NISAR L2 GCOV + GUNW granules intersecting
border-adjacent civil-monitoring zones of India, and writes a tasking
queue that the autonomous scheduler consumes when Earthdata auth returns.

Zones are regional bounding boxes for civil infrastructure / river-crossing
monitoring near international borders — open civilian products only.

Output: data/real/tasking_queue_border.json + console summary.
"""
from __future__ import annotations

import json
import time
import urllib.request

CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"
COLS = {
    "GCOV": "C3622241360-ASF",   # NISAR L2 GCOV (L-band, 20 m)
    "GUNW": "C3622247503-ASF",   # NISAR L2 GUNW (interferometric coherence)
}
ZONES = {
    "INDIA_MYANMAR_EAST": {"bbox": "92.6,21.9,94.9,25.5", "desc": "Mizoram/Manipur/Nagaland border sector"},
    "ARUNACHAL_EAST": {"bbox": "94.2,26.9,97.0,29.2", "desc": "Arunachal Pradesh eastern sector"},
    "LADAKH_NORTH": {"bbox": "75.8,32.6,80.3,35.4", "desc": "Ladakh high-altitude sector"},
    "THAR_WEST": {"bbox": "68.2,24.2,71.8,29.5", "desc": "Thar desert / Rajasthan western sector"},
    "RANN_WEST": {"bbox": "68.4,22.9,71.2,24.6", "desc": "Rann of Kachchh western sector"},
}
OUT = "/home/z/my-project/data/real/tasking_queue_border.json"


def cmr_query(collection, bbox, page_size=200):
    url = (f"{CMR}?collection_concept_id={collection}"
           f"&bounding_box={bbox}&page_size={page_size}"
           "&sort_key[]=-start_date&sort_key[]=start_date")
    req = urllib.request.Request(url, headers={"User-Agent": "aegis-sar-tasking/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        hits = int(r.headers.get("cmr-hits", 0))
        d = json.loads(r.read().decode())
    entries = d.get("feed", {}).get("entry", [])
    if isinstance(entries, dict):
        entries = [entries]
    out = []
    for e in entries:
        out.append({
            "granuleId": e.get("title"),
            "time": e.get("time_start"),
        })
    return hits, out


def main():
    queue = {"source": "LIVE NASA CMR search (no auth) at generation time",
             "collections": {k: v for k, v in COLS.items()},
             "status": "QUEUED — awaiting operator Earthdata JWT reissue to fetch+process",
             "zones": {}}
    total = 0
    for zname, z in ZONES.items():
        queue["zones"][zname] = {"desc": z["desc"], "bbox": z["bbox"], "collections": {}}
        for cname, cid in COLS.items():
            hits, granules = cmr_query(cid, z["bbox"])
            queue["zones"][zname]["collections"][cname] = {
                "hits": hits, "top": granules[:8],
            }
            total += hits
            print(f"{zname:22s} {cname}: {hits:5d} granules   (top: "
                  f"{granules[0]['granuleId'][:60] if granules else '—'}...)")
            time.sleep(0.4)
    json.dump(queue, open(OUT, "w"), indent=1)
    print(f"\nTOTAL border-zone granules discovered: {total}")
    print(f"written: {OUT}")


if __name__ == "__main__":
    main()
