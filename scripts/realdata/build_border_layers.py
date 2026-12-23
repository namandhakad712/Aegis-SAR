#!/usr/bin/env python3
"""Deep LIVE-CMR border-zone inventory -> gallery/data/border_layers.js.

Enumerates ALL NISAR GCOV+GUNW granules over five border-adjacent civil
monitoring zones from the public NASA CMR search API (no auth), parses
real footprints, groups DHDH revisits into pair candidates, and emits a
compact JS data file for the Evidence Archive map.

ZERO synthetic values: every record comes from the live CMR response.
Missing/unavailable fields are null — never invented.

SW-3 extension (ENGINEER): `--sweep-from-disk` builds the SEQUENTIAL SWEEP
V4 layer (gallery/data/sweep_layers.js, window.AEGIS_SWEEP) from the on-disk
data/real/border_sweep_v4/ artifacts (12 zones) + the Gate-6 geofence audit
(data/real/audit/geofence_audit_v4.json). No network is touched: counts are
re-derived from the zone JSONs and cross-checked against sweep_summary.json
totals. Geofence badges come from the audit where the zone bbox matches an
audited bbox exactly; for the remaining zones the bbox-center verdict is
COMPUTED here against the same geoBoundaries IND-ADM0 boundary (shapely
covers, same method as the audit) and the computation is self-tested: it
must reproduce every audited zone verdict before anything is emitted.
"""
from __future__ import annotations

import argparse
import glob
import json
import math
import os
import re
import sys
import time
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SWEEP_DIR = os.path.join(REPO, "data", "real", "border_sweep_v4")
AUDIT_JSON = os.path.join(REPO, "data", "real", "audit", "geofence_audit_v4.json")
BOUNDARY_GEOJSON = os.path.join(REPO, "data", "real", "audit", "ind_adm0.geojson")
SWEEP_OUT = os.path.join(REPO, "gallery", "data", "sweep_layers.js")
SWEEP_COLOR = "#94A3B8"  # restrained slate — unused by any existing layer


CMR = "https://cmr.earthdata.nasa.gov/search/granules.json"
COLS = {"GCOV": "C3622241360-ASF", "GUNW": "C3622247503-ASF"}
ZONES = [
    {"name": "INDIA_MYANMAR_EAST", "bbox": "92.6,21.9,94.9,25.5",
     "desc": "Mizoram/Manipur/Nagaland border sector", "color": "#38BDF8"},
    {"name": "ARUNACHAL_EAST", "bbox": "94.2,26.9,97.0,29.2",
     "desc": "Arunachal Pradesh eastern sector", "color": "#10B981"},
    {"name": "LADAKH_NORTH", "bbox": "75.8,32.6,80.3,35.4",
     "desc": "Ladakh high-altitude sector", "color": "#FACC15"},
    {"name": "THAR_WEST", "bbox": "68.2,24.2,71.8,29.5",
     "desc": "Thar desert / Rajasthan western sector", "color": "#F59E0B"},
    {"name": "RANN_WEST", "bbox": "68.4,22.9,71.2,24.6",
     "desc": "Rann of Kachchh western sector", "color": "#A78BFA"},
]
OUT = "/home/z/my-project/gallery/data/border_layers.js"
PAGE_SIZE = 2000
MAX_PAGES = 15
RE = re.compile(r"NISAR_L2_PR_(GCOV|GUNW)_[0-9A-Za-z_]+")


def cmr_page(cid, bbox, page):
    url = (f"{CMR}?collection_concept_id={cid}&bounding_box={bbox}"
           f"&page_size={PAGE_SIZE}&page_num={page}&sort_key[]=start_date")
    req = urllib.request.Request(url, headers={"User-Agent": "aegis-sar-tasking/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        d = json.loads(r.read().decode())
    e = d.get("feed", {}).get("entry", [])
    return e if isinstance(e, list) else ([e] if e else [])


def fetch_all(cid, bbox):
    entries, errors = [], 0
    for page in range(1, MAX_PAGES + 1):
        got = None
        for attempt in range(3):
            try:
                got = cmr_page(cid, bbox, page)
                break
            except Exception as ex:
                print(f"    page {page} attempt {attempt + 1} failed: {ex}")
                time.sleep(2.0)
        if got is None:
            errors += 1
            break
        entries += got
        if len(got) < PAGE_SIZE:
            break
        time.sleep(0.4)
    return entries, errors


def norm_box(entry):
    b = entry.get("boxes")
    if not b or not isinstance(b, list) or len(b[0]) != 4:
        return None
    v = b[0]
    return [min(v[0], v[2]), min(v[1], v[3]), max(v[0], v[2]), max(v[1], v[3])]


def parse(title):
    """Split-based parse handling GCOV (1 take field) and GUNW (2 take fields).

    GCOV: ..._GCOV_033_141_A_012_4005_DHDH_A_2026...
    GUNW: ..._GUNW_032_141_A_012_033_4000_SH_2026...
    parts: [NISAR, L2, PR, COL, cyc, frame, dir, seg, <numeric take fields>,
            polMode = first fully-alphabetic field after seg, ...]
    """
    t = title or ""
    if not RE.match(t):
        return None
    parts = t.split("_")
    try:
        col, cyc, frame, dr, seg = (parts[3], int(parts[4]), int(parts[5]),
                                    parts[6], int(parts[7]))
    except (ValueError, IndexError):
        return None
    pol = None
    for p in parts[8:]:
        if p.isalpha() and len(p) >= 2:
            pol = p
            break
    if pol is None:
        return None
    return {"col": col, "cyc": cyc, "frame": frame, "dir": dr, "seg": seg,
            "pol": pol}


def main():
    print("probing CMR boxes field order with one live sample...")
    sample = cmr_page(COLS["GCOV"], ZONES[0]["bbox"], 1)
    if sample:
        e0 = sample[0]
        print(f"  sample title: {e0.get('title', '')[:70]}")
        print(f"  sample boxes: {e0.get('boxes')}")
    total_errors = 0
    zones_out = []
    for z in ZONES:
        granules = []
        per_col = {}
        for cname, cid in COLS.items():
            entries, errors = fetch_all(cid, z["bbox"])
            total_errors += errors  # real page errors only
            per_col[cname] = {"hits": len(entries), "kept": 0}
            for e in entries:
                p = parse(e.get("title"))
                if not p:
                    continue
                granules.append({
                    "id": e.get("title"), "col": cname,
                    "cyc": p["cyc"], "frame": p["frame"], "seg": p["seg"],
                    "dir": p["dir"], "pol": p["pol"],
                    "time": e.get("time_start"),
                    "box": norm_box(e),
                })
                per_col[cname]["kept"] += 1
        # pair analysis on DHDH GCOV
        combos = {}
        for g in granules:
            if g["col"] == "GCOV" and g["pol"] == "DHDH":
                key = f"{g['frame']}/{g['dir']}/{g['seg']}"
                combos.setdefault(key, []).append(g)
        ready, watching = [], []
        for key, members in combos.items():
            cycles = sorted({m["cyc"] for m in members})
            dates = sorted({str(m["time"])[:10] for m in members if m.get("time")})
            boxes = [m["box"] for m in members if m.get("box")]
            union = None
            if boxes:
                union = [min(b[0] for b in boxes), min(b[1] for b in boxes),
                         max(b[2] for b in boxes), max(b[3] for b in boxes)]
            rec = {"key": key, "cycles": cycles, "dates": dates,
                   "granules": [m["id"] for m in members], "bbox": union}
            (ready if len(cycles) >= 2 else watching).append(rec)
        # GUNW granules ARE interferometric pairs: temporal extent spans the
        # two epochs (real pair intervals from CMR metadata).
        gunw_pairs = []
        for g in granules:
            if g["col"] != "GUNW" or not g.get("time"):
                continue
            e2 = None  # ending time parsed from the granule title is unreliable;
            # we keep the interval start only when a full span is unavailable.
            gunw_pairs.append({
                "id": g["id"], "cyc": g["cyc"], "frame": g["frame"],
                "seg": g["seg"], "dir": g["dir"], "t0": str(g["time"])[:19],
            })

        zones_out.append({
            "name": z["name"], "desc": z["desc"], "bbox": z["bbox"],
            "color": z["color"], "granuleCount": len(granules),
            "collections": per_col,
            "readyPairs": sorted(ready, key=lambda r: r["key"]),
            "watching": sorted(watching, key=lambda r: r["key"]),
            "gunwPairs": gunw_pairs,
            "granules": granules,
        })
        print(f"{z['name']:22s} granules={len(granules):4d} "
              f"(GCOV {per_col['GCOV']['kept']:3d} / GUNW {per_col['GUNW']['kept']:3d}) "
              f"ready={len(ready):3d} watching={len(watching):3d} "
              f"gunwPairs={len(gunw_pairs):3d}")

    payload = {"builtUtc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
               "source": "LIVE NASA CMR granules.json search (no auth)",
               "errors": total_errors, "zones": zones_out}
    body = json.dumps(payload, separators=(",", ":"))
    with open(OUT, "w") as fh:
        fh.write("// AEGIS Border Inventory — generated from LIVE CMR search. No synthetic values.\n")
        fh.write("window.AEGIS_BORDER = ")
        fh.write(body)
        fh.write(";\n")

    # validation round-trip
    back = json.loads(body)
    assert len(back["zones"]) == 5
    for z in back["zones"]:
        for g in z["granules"]:
            assert g["id"] and RE.match(g["id"])
        recomputed = {}
        for g in z["granules"]:
            if g["col"] == "GCOV" and g["pol"] == "DHDH":
                k = f"{g['frame']}/{g['dir']}/{g['seg']}"
                recomputed.setdefault(k, set()).add(g["cyc"])
        n_ready = sum(1 for v in recomputed.values() if len(v) >= 2)
        assert n_ready == len(z["readyPairs"]), (n_ready, len(z["readyPairs"]))
    import os
    print(f"\nTOTAL granules: {sum(z['granuleCount'] for z in zones_out)} | "
          f"ready pair combos: {sum(len(z['readyPairs']) for z in zones_out)} | "
          f"errors: {total_errors} | file: {os.path.getsize(OUT) // 1024} KB")
    print("validation: OK (round-trip + counts recomputed)")
    print(f"written: {OUT}")


# ================= SW-3 extension: SWEEP V4 layer from disk =================

def haversine_km(lat1, lon1, lat2, lon2):
    r = 6371.0088
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = math.radians(lat2 - lat1), math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def load_boundary():
    """geoBoundaries IND-ADM0 MultiPolygon as a shapely geometry (same file
    the Gate-6 audit recorded by sha256)."""
    import shapely.geometry as sg
    with open(BOUNDARY_GEOJSON) as fh:
        gj = json.load(fh)
    geom = sg.shape(gj["features"][0]["geometry"])
    polys = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    return geom, polys


def center_verdict(polys, full_geom, lat, lon):
    """Same method as geofence_audit_v4: shapely covers(point) + haversine
    distance to the shapely-nearest point on the boundary."""
    from shapely.geometry import Point
    from shapely.ops import nearest_points
    pt = Point(lon, lat)
    inside = any(p.covers(pt) for p in polys if p.bounds[1] - 0.5 <= lat <= p.bounds[3] + 0.5
                 and p.bounds[0] - 0.5 <= lon <= p.bounds[2] + 0.5)
    nearest = nearest_points(full_geom.boundary, pt)[0]
    dist = haversine_km(lat, lon, nearest.y, nearest.x)
    return ("IN_INDIA" if inside else "OUT_OF_COUNTRY"), round(dist, 2)


def sweep_geofence_badges(zones, audit):
    """Attach a GEOFENCE badge per sweep zone:
    - exact bbox match with an audited zone -> the audit verdict (source of truth);
    - otherwise -> computed here vs the same boundary, self-tested against ALL
      audited zone verdicts before emission (any disagreement = hard fail)."""
    audited = {}
    for z in audit["zones"]:
        w, s, e, n = [float(v) for v in z["bbox"].split(",")]
        audited[(w, s, e, n)] = z
    full_geom, polys = load_boundary()

    # self-test: the computed method must reproduce every audited verdict
    # and its recorded distance before computed badges are trusted.
    for (w, s, e, n), z in audited.items():
        clat, clon = z["bbox_center"]["lat"], z["bbox_center"]["lon"]
        verd, dist = center_verdict(polys, full_geom, clat, clon)
        if verd != z["verdict"]:
            sys.exit(f"FATAL: computed verdict {verd} != audited {z['verdict']} "
                     f"for {z['zone_id']} — refusing to emit unverified badges")
        if abs(dist - z["distance_km_to_boundary"]) > 2.0:
            sys.exit(f"FATAL: computed distance {dist} km deviates from audited "
                     f"{z['distance_km_to_boundary']} km for {z['zone_id']}")
        print(f"  self-test {z['zone_id']:22s} verdict {verd} "
              f"(computed {dist} km vs audited {z['distance_km_to_boundary']} km) OK")

    method = ("computed at build time: shapely covers + haversine-to-nearest-boundary "
              f"against geoBoundaries IND-ADM0 (sha256 {audit['boundary']['sha256'][:12]}…); "
              "method self-tested: reproduces all "
              f"{len(audit['zones'])} audited zone verdicts in geofence_audit_v4.json")
    out = []
    for z in zones:
        w, s, e, n = z["bbox"]
        exact = audited.get((float(w), float(s), float(e), float(n)))
        clat, clon = (s + n) / 2.0, (w + e) / 2.0
        notes = []
        if exact:
            verd = exact["verdict"]
            dist = exact["distance_km_to_boundary"]
            src = f"geofence_audit_v4.json (exact bbox match: {exact['zone_id']}, informational)"
        else:
            verd, dist = center_verdict(polys, full_geom, clat, clon)
            src = method
        for (bw, bs, be, bn), az in audited.items():
            if bw <= w and bs <= s and e <= be and n <= bn and (bw, bs, be, bn) != (float(w), float(s), float(e), float(n)):
                if az["verdict"] == "OUT_OF_COUNTRY":
                    notes.append(
                        f"tasking box sits inside audited {az['zone_id']} extent whose center is "
                        f"{az['distance_km_to_boundary']} km outside India — cross-border "
                        "tasking extent (informational)")
        out.append({
            "verdict": verd,
            "badge": "IN_INDIA" if verd == "IN_INDIA" else "CROSS-BORDER TASKING EXTENT",
            "center": {"lat": round(clat, 4), "lon": round(clon, 4)},
            "distance_km_to_boundary": dist,
            "source": src,
            "informational": True,
            "notes": notes,
        })
        print(f"  {z['id']:32s} center ({clat:.2f}, {clon:.2f}) -> {verd} "
              f"({dist} km) [{'audit' if exact else 'computed'}]"
              + (" +containment note" if notes else ""))
    return out


def build_sweep_layers_from_disk():
    """Emit gallery/data/sweep_layers.js (window.AEGIS_SWEEP) from on-disk
    sweep v4 artifacts. NO network access."""
    print("SWEEP V4 layer builder — reading artifacts ON DISK (no network)")
    with open(os.path.join(SWEEP_DIR, "sweep_summary.json")) as fh:
        summary = json.load(fh)
    files = sorted(glob.glob(os.path.join(SWEEP_DIR, "zone_*.json")))
    zones = [json.load(open(f)) for f in files]
    if len(zones) != summary["zones_count"]:
        sys.exit(f"FATAL: {len(zones)} zone files != zones_count {summary['zones_count']}")
    t = summary["totals"]
    sums = {
        "gcov": sum(z["gcov_count"] for z in zones),
        "gunw": sum(z["gunw_count"] for z in zones),
        "combos": sum(z["ready_revisit_pair_combos"] for z in zones),
        "pairs": sum(z["ready_revisit_pairs_total"] for z in zones),
    }
    if (sums["gcov"], sums["gunw"], sums["combos"], sums["pairs"]) != (
            t["gcov_granules"], t["gunw_granules"],
            t["ready_revisit_pair_combos"], t["ready_revisit_pairs_total"]):
        sys.exit(f"FATAL: on-disk zone sums {sums} != sweep_summary totals {t}")
    print(f"  totals re-derived: GCOV {sums['gcov']} + GUNW {sums['gunw']} = "
          f"{sums['gcov'] + sums['gunw']} granules, {sums['combos']} combos, "
          f"{sums['pairs']} ready pairs — matches sweep_summary.json")

    with open(AUDIT_JSON) as fh:
        audit = json.load(fh)
    badges = sweep_geofence_badges(zones, audit)

    zones_out = []
    for z, b in zip(zones, badges):
        w, s, e, n = z["bbox"]
        assert w < e and s < n, f"bad bbox for {z['id']}"
        zones_out.append({
            "id": z["id"], "name": z["name"], "desc": z["desc"],
            "bbox": [w, s, e, n], "color": SWEEP_COLOR,
            "queriedUtc": z["queried_utc"],
            "gcovCount": z["gcov_count"], "gunwCount": z["gunw_count"],
            "gcovKept": z["collections"]["GCOV"]["kept"],
            "gunwKept": z["collections"]["GUNW"]["kept"],
            "readyCombos": z["ready_revisit_pair_combos"],
            "readyPairs": z["ready_revisit_pairs_total"],
            "gunwIntervals": z["gunw_pair_intervals"]["count"],
            "geofence": b,
        })

    payload = {
        "builtUtc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": ("data/real/border_sweep_v4/ zone_*.json (LIVE CMR sweep v4, "
                   "counts re-derived on disk, not re-queried)"),
        "style": {"color": SWEEP_COLOR, "dashArray": "4 3", "weight": 1.2,
                  "fillOpacity": 0.04},
        "totals": {"zones": len(zones_out), "gcov": sums["gcov"],
                   "gunw": sums["gunw"],
                   "granules": sums["gcov"] + sums["gunw"],
                   "ready_combos": sums["combos"], "ready_pairs": sums["pairs"]},
        "geofence_audit": {
            "source": "data/real/audit/geofence_audit_v4.json (informational zone verdicts)",
            "boundary_sha256": audit["boundary"]["sha256"],
            "zones_in_india": audit["summary"]["zones_in_india"],
            "zones_outside": audit["summary"]["zones_outside"],
            "note": ("zone verdicts are informational — a tasking-extent center "
                     "outside India marks a CROSS-BORDER TASKING EXTENT, never "
                     "Indian territory; case verdicts live in the audit itself"),
        },
        "zones": zones_out,
    }
    body = json.dumps(payload, separators=(",", ":"))
    os.makedirs(os.path.dirname(SWEEP_OUT), exist_ok=True)
    with open(SWEEP_OUT, "w") as fh:
        fh.write("// AEGIS SWEEP V4 layer — generated from on-disk sweep artifacts. No synthetic values.\n")
        fh.write("window.AEGIS_SWEEP = ")
        fh.write(body)
        fh.write(";\n")

    back = json.loads(body)
    assert len(back["zones"]) == 12
    assert sum(z["gcovCount"] + z["gunwCount"] for z in back["zones"]) == \
        back["totals"]["granules"]
    kinds = {}
    for z in back["zones"]:
        kinds[z["geofence"]["badge"]] = kinds.get(z["geofence"]["badge"], 0) + 1
    print(f"  badges: {kinds}")
    print(f"written: {SWEEP_OUT} ({os.path.getsize(SWEEP_OUT)} bytes)")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--sweep-from-disk", action="store_true",
                    help="build gallery/data/sweep_layers.js from on-disk "
                         "sweep v4 artifacts (no network) instead of the "
                         "live-CMR border inventory")
    args = ap.parse_args()
    if args.sweep_from_disk:
        build_sweep_layers_from_disk()
    else:
        main()
