#!/usr/bin/env python3
"""AEGIS-SAR SW-1: border corridor sweep v4 — LIVE CMR only, zero fabrication.

Queries the NASA Common Metadata Registry (search works anonymously) for
NISAR L2 GCOV + L2 GUNW granules intersecting 12 broad civil border-corridor
zones of India. Uses the proven mechanics of cmr_border_hunt.py /
build_border_layers.py: granules.umm_json, collection_concept_id,
bounding_box, page_num (never page_index).

Empirical ground rules honored:
- NISAR zone query uses zone tasking bboxes only; granule footprint geometry
  is never drawn or relied upon.
- Granule names parsed by FIELD SPLITTING: GCOV carries one numeric take
  field before polMode (4005_DHDH), GUNW carries two (033_4000_SH).
- GUNW temporal extents ARE the real interferometric pair intervals
  (start = epoch-1, end = epoch-2).
- Ready revisit pair = same (track, frame, polMode, orbit-direction, CRID)
  with >=2 cycles whose acquisition dates are <=36 days apart. Track/frame
  are name fields 5/7 (CMR AdditionalAttributes TRACK_NUMBER / FRAME_NUMBER
  and STACK_ID = track_dir_frame confirm this mapping — verified live).
- Bhoonidhi is probed and reported honestly (reachable true/false).

Credentials: EARTHDATA_JWT is read from /home/z/my-project/.env and used ONLY
as a Bearer token for a URS probe. No credential value is ever printed.

Outputs:
  data/real/border_sweep_v4/sweep_summary.json + zone_XX_*.json
  data/real/nisar_browse/*.png + browse_provenance.json
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import socket
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime

CMR = "https://cmr.earthdata.nasa.gov/search/granules.umm_json"
COLS = {
    "GCOV": "C3622241360-ASF",   # NISAR L2 GCOV
    "GUNW": "C3622247503-ASF",   # NISAR L2 GUNW
}
PAGE_SIZE = 200
MAX_PAGES = 60
OUT_DIR = "/home/z/my-project/aegis-push/data/real/border_sweep_v4"
BROWSE_DIR = "/home/z/my-project/aegis-push/data/real/nisar_browse"
ENV_PATH = "/home/z/my-project/.env"
UA = "aegis-sar-border-sweep-v4/1.0"

# 12 broad civil geographic bboxes [west,south,east,north]. No installations,
# no sensitive-site coordinates — regional corridor bands only.
ZONES = [
    {"id": "ladakh_leh", "name": "Ladakh (Leh corridor)",
     "bbox": [75.8, 32.6, 80.3, 35.4],
     "desc": "High-altitude Ladakh / Indus valley civil corridor band, Leh sector."},
    {"id": "punjab_plains", "name": "Punjab plains",
     "bbox": [73.8, 29.8, 76.9, 32.3],
     "desc": "Agricultural Punjab plains along the northwestern international border."},
    {"id": "thar_jaisalmer", "name": "Thar (Jaisalmer sector)",
     "bbox": [68.2, 24.2, 71.8, 29.5],
     "desc": "Thar desert civil belt, Rajasthan western Jaisalmer sector."},
    {"id": "rann_kutch", "name": "Rann of Kutch",
     "bbox": [68.4, 22.9, 71.2, 24.6],
     "desc": "Salt-flat Rann of Kachchh coastal wetland belt, western Gujarat."},
    {"id": "nepal_west_uttarakhand", "name": "Indo-Nepal west (Uttarakhand)",
     "bbox": [79.5, 28.6, 81.1, 30.6],
     "desc": "Himalayan Uttarakhand civil belt along the western Indo-Nepal border."},
    {"id": "nepal_central", "name": "Indo-Nepal central",
     "bbox": [81.0, 26.3, 84.3, 28.7],
     "desc": "Gangetic plain civil belt along the central Indo-Nepal border (UP/Bihar)."},
    {"id": "indo_bhutan", "name": "Indo-Bhutan",
     "bbox": [88.6, 26.4, 92.4, 28.4],
     "desc": "Assam duars foothill belt along the Indo-Bhutan border."},
    {"id": "arunachal_brahmaputra", "name": "Arunachal (Upper Brahmaputra)",
     "bbox": [93.5, 27.0, 97.4, 29.5],
     "desc": "Upper Brahmaputra valley and Arunachal foothill civil belt."},
    {"id": "manipur_chin", "name": "Manipur-Chin (Indo-Myanmar west)",
     "bbox": [92.8, 22.9, 94.8, 25.5],
     "desc": "Manipur hill civil belt facing Myanmar's Chin hills (western sector)."},
    {"id": "myanmar_sagaing", "name": "Indo-Myanmar east (Sagaing sector)",
     "bbox": [94.0, 23.6, 95.9, 27.2],
     "desc": "Nagaland/Manipur civil belt facing Myanmar's Sagaing region (eastern sector)."},
    {"id": "bangladesh_north_meghalaya", "name": "Bangladesh north (Meghalaya frontier)",
     "bbox": [89.6, 24.8, 92.6, 26.3],
     "desc": "Meghalaya plateau southern frontier facing northern Bangladesh."},
    {"id": "bangladesh_east_tripura", "name": "Bangladesh east (Tripura sector)",
     "bbox": [91.0, 22.2, 92.7, 24.6],
     "desc": "Tripura civil belt facing eastern Bangladesh border districts."},
]

NAME_RE = re.compile(r"NISAR_L2_PR_(GCOV|GUNW)_[0-9A-Za-z_]+")


def utcnow() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def http_get(url: str, timeout: int, headers: dict | None = None):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, dict(r.headers), r.read()


def cmr_page_umm(cid: str, bbox: str, page: int, page_size: int):
    """One live CMR umm_json page. Returns (hits, items)."""
    url = (f"{CMR}?collection_concept_id={cid}"
           f"&bounding_box={urllib.parse.quote(bbox)}"
           f"&page_size={page_size}&page_num={page}"
           "&sort_key[]=-start_date&sort_key[]=start_date")
    last = None
    for attempt in range(3):
        try:
            status, headers, body = http_get(url, 90)
            hits = int(headers.get("cmr-hits", 0) or 0)
            d = json.loads(body.decode())
            items = d["items"] if isinstance(d, dict) and "items" in d else d
            if not isinstance(items, list):
                items = []
            return hits, items
        except Exception as ex:  # retry on transient failures
            last = ex
            time.sleep(2.0)
    raise RuntimeError(f"CMR page failed after retries: {last}")


def parse_name(title: str):
    """Field-splitting parse. GCOV: 1 numeric take field; GUNW: 2.
    Fields: NISAR/L2/PR/COL(3)/cycle(4)/track(5)/dir(6)/frame(7)/takes(8+)/pol."""
    if not title or not NAME_RE.match(title):
        return None
    parts = title.split("_")
    try:
        col = parts[3]
        cyc, track, frame = int(parts[4]), int(parts[5]), int(parts[7])
        dr, seg = parts[6], int(parts[7])
    except (ValueError, IndexError):
        return None
    pol = None
    for p in parts[8:]:
        if p.isalpha() and len(p) >= 2:
            pol = p
            break
    if pol is None:
        return None
    crid = None
    for p in parts[8:]:
        if re.match(r"^P\d{4,}$", p):
            crid = p
            break
    return {"col": col, "cyc": cyc, "track": track, "frame": frame,
            "dir": dr, "seg": seg, "pol": pol, "crid": crid}


def umm_record(item: dict):
    """Extract minimal fields from a live umm_json item (never draws footprints)."""
    u = item.get("umm") or {}
    g = item.get("meta") or {}
    gid = u.get("GranuleUR") or g.get("native-id") or ""
    p = parse_name(gid)
    if p is None:
        return None
    # CRID from real metadata identifiers, name-tail as fallback
    crid = p["crid"]
    for ident in ((u.get("DataGranule") or {}).get("Identifiers") or []):
        if ident.get("IdentifierType") == "CRID" and ident.get("Identifier"):
            crid = ident["Identifier"]
            break
    te = u.get("TemporalExtent") or {}
    begin = end = None
    rd = te.get("RangeDateTime") or {}
    begin = rd.get("BeginningDateTime")
    end = rd.get("EndingDateTime")
    if begin is None and te.get("SingleDateTime"):
        begin = te["SingleDateTime"]
        end = begin
    browse_urls = sorted({x["URL"] for x in (u.get("RelatedUrls") or [])
                          if x.get("Type") == "GET RELATED VISUALIZATION"
                          and str(x.get("URL", "")).startswith("http")})
    return {"id": gid, "col": p["col"], "cyc": p["cyc"], "track": p["track"],
            "frame": p["frame"], "dir": p["dir"], "pol": p["pol"],
            "crid": crid, "begin": begin, "end": end, "browse": browse_urls}


def sweep_zone(zone: dict, page_size: int = PAGE_SIZE, record_ts: bool = True):
    """Full sweep for one zone. Returns per-zone record with real counts."""
    bbox_str = ",".join(f"{v}" for v in zone["bbox"])
    rec = {"id": zone["id"], "name": zone["name"], "desc": zone["desc"],
           "bbox": zone["bbox"], "queried_utc": utcnow() if record_ts else None,
           "collections": {}, "granules": []}
    for cname, cid in COLS.items():
        hits, kept, items_all = None, 0, []
        for page in range(1, MAX_PAGES + 1):
            hits, items = cmr_page_umm(cid, bbox_str, page, page_size)
            items_all += items
            if len(items) < page_size:
                break
            time.sleep(0.3)
        granules = []
        for it in items_all:
            r = umm_record(it)
            if r:
                granules.append(r)
        rec["collections"][cname] = {
            "collection_concept_id": cid,
            "cmr_hits": hits,
            "parsed": len(granules),
            "kept": len(granules),
            "truncated": hits is not None and hits > MAX_PAGES * page_size,
        }
        rec["granules"] += granules
        time.sleep(0.3)
    gc = [g for g in rec["granules"] if g["col"] == "GCOV"]
    gw = [g for g in rec["granules"] if g["col"] == "GUNW"]

    # ---- ready revisit pair combos: same (track, frame, pol, dir, CRID),
    #      >=2 distinct cycles with acquisition dates <=36 days apart.
    groups: dict[tuple, list] = {}
    for g in gc:
        if g["begin"]:
            key = (g["track"], g["frame"], g["pol"], g["dir"], g["crid"])
            groups.setdefault(key, []).append(g)
    ready_combos, watching = [], 0
    pair_total = 0
    for key, members in sorted(groups.items(), key=lambda kv: str(kv[0])):
        cycle_dates: dict[int, date] = {}
        for m in members:
            try:
                d = date.fromisoformat(str(m["begin"])[:10])
            except ValueError:
                continue
            if m["cyc"] not in cycle_dates or d < cycle_dates[m["cyc"]]:
                cycle_dates[m["cyc"]] = d
        cycles = sorted(cycle_dates)
        if len(cycles) < 2:
            watching += 1
            continue
        best = None
        for i in range(len(cycles)):
            for j in range(i + 1, len(cycles)):
                delta = (cycle_dates[cycles[j]] - cycle_dates[cycles[i]]).days
                if 0 <= delta <= 36:
                    pair_total += 1
                    if best is None or delta < best["delta_days"]:
                        best = {"cycle_a": cycles[i], "date_a": cycle_dates[cycles[i]].isoformat(),
                                "cycle_b": cycles[j], "date_b": cycle_dates[cycles[j]].isoformat(),
                                "delta_days": delta}
        combo = {"track": key[0], "frame": key[1], "pol": key[2], "dir": key[3],
                 "crid": key[4], "cycles": cycles, "cycle_dates": {str(c): cycle_dates[c].isoformat() for c in cycles},
                 "ready": bool(best), "min_delta_days": best["delta_days"] if best else None}
        if best:
            ready_combos.append(combo)
        else:
            watching += 1
    rec["gcov_count"] = rec["collections"]["GCOV"]["cmr_hits"]
    rec["gunw_count"] = rec["collections"]["GUNW"]["cmr_hits"]
    rec["gcov_parsed"] = len(gc)
    rec["gunw_parsed"] = len(gw)
    rec["ready_revisit_pair_combos"] = len(ready_combos)
    rec["ready_revisit_pairs_total"] = pair_total
    rec["watching_combos"] = watching
    rec["ready_combos_detail"] = ready_combos[:6]

    # ---- GUNW pair intervals: temporal extents ARE the interferometric pair spans
    gunw_intervals = []
    for g in sorted(gw, key=lambda x: str(x["begin"]), reverse=True):
        if g["begin"] and g["end"]:
            try:
                d0 = date.fromisoformat(str(g["begin"])[:10])
                d1 = date.fromisoformat(str(g["end"])[:10])
            except ValueError:
                continue
            gunw_intervals.append({"granule_id": g["id"], "start": str(g["begin"])[:10],
                                   "end": str(g["end"])[:10], "days": (d1 - d0).days})
    rec["gunw_pair_intervals"] = {"count": len(gunw_intervals),
                                  "examples": gunw_intervals[:3]}

    # ---- example granule IDs (up to 3 each, newest first)
    rec["examples"] = {
        "gcov": [g["id"] for g in gc[:3]],
        "gunw": [g["id"] for g in gw[:3]],
    }
    return rec


def read_jwt():
    """Read EARTHDATA_JWT from .env without ever exposing its value."""
    try:
        with open(ENV_PATH) as fh:
            for line in fh:
                line = line.strip()
                if line.startswith("EARTHDATA_JWT="):
                    val = line.split("=", 1)[1].strip().strip('"').strip("'")
                    return val or None
    except OSError:
        return None
    return None


def probe_urs_jwt():
    """GET /api/users/me with Bearer EARTHDATA_JWT. Code only — never the token."""
    tok = read_jwt()
    if not tok:
        return {"probe": "urs_earthdata_users_me", "http_code": None,
                "result": "FAIL: EARTHDATA_JWT not found in .env"}
    last = None
    for attempt in range(3):  # URLError can be transient (IPv6-first routing)
        try:
            req = urllib.request.Request(
                "https://urs.earthdata.nasa.gov/api/users/me",
                headers={"User-Agent": UA, "Authorization": f"Bearer {tok}"})
            with urllib.request.urlopen(req, timeout=30) as r:
                r.read()  # body discarded — code only, never credentials
                return {"probe": "urs_earthdata_users_me", "http_code": r.status,
                        "result": f"PASS: HTTP {r.status}"}
        except urllib.error.HTTPError as ex:
            # definitive server answer (e.g. 401 Unauthorized) — no retry
            return {"probe": "urs_earthdata_users_me", "http_code": ex.code,
                    "result": f"FAIL: HTTP {ex.code} Unauthorized" if ex.code == 401
                    else f"FAIL: HTTP {ex.code}"}
        except Exception as ex:
            last = f"{type(ex).__name__}: {ex}"
            time.sleep(2.0)
    return {"probe": "urs_earthdata_users_me", "http_code": None,
            "result": f"FAIL: {str(last)[:160]}"}


def probe_bhoonidhi():
    """Honest reachability probe. Known to be DNS-geo-gated from non-India egress."""
    url = "https://bhoonidhi.nrsc.gov.in/"
    try:
        infos = socket.getaddrinfo("bhoonidhi.nrsc.gov.in", 443)
        addrs = sorted({i[4][0] for i in infos})
    except Exception as ex:
        return {"probe": "bhoonidhi_nrsc_gov_in", "http_code": None,
                "reachable": False, "dns_resolved": False,
                "result": f"FAIL: unreachable (DNS no answer: {type(ex).__name__})"}
    last = "connection failed"
    for method in ("HEAD", "GET"):
        try:
            req = urllib.request.Request(url, method=method,
                                         headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=10) as r:
                if method == "GET":
                    r.read(1024)
                return {"probe": "bhoonidhi_nrsc_gov_in", "method": method,
                        "http_code": r.status, "reachable": True,
                        "dns_resolved": True,
                        "result": f"reachable: HTTP {r.status}"}
        except urllib.error.HTTPError as ex:
            # a real HTTP response means the host IS reachable
            return {"probe": "bhoonidhi_nrsc_gov_in", "method": method,
                    "http_code": ex.code, "reachable": True,
                    "dns_resolved": True,
                    "result": f"reachable (HTTP error response): {ex.code}"}
        except Exception as ex:
            last = f"{type(ex).__name__}: {ex}"
    return {"probe": "bhoonidhi_nrsc_gov_in", "http_code": None,
            "reachable": False, "dns_resolved": True, "resolved_addrs": addrs[:2],
            "result": f"FAIL: unreachable ({str(last)[:120]})"}


def download_browse(all_browse: list, limit: int = 3):
    """Download up to `limit` REAL browse images (prefer thumbnails).
    all_browse: list of {url, granule_id, zone}. Returns provenance list."""
    os.makedirs(BROWSE_DIR, exist_ok=True)
    # prefer thumbnails and distinct zones/collections
    thumbs = [b for b in all_browse if "_thumbnail" in b["url"]]
    fulls = [b for b in all_browse if "_thumbnail" not in b["url"]]
    picked, seen = [], set()
    picked_cols, picked_zones = set(), set()
    for cand in thumbs + fulls:  # built in zone order; prefer thumbnails
        if len(picked) >= limit:
            break
        if cand["url"] in seen:
            continue
        seen.add(cand["url"])
        # diversify across collections and zones before repeating either
        if cand["col"] in picked_cols and cand["zone"] in picked_zones:
            continue
        picked.append(cand)
        picked_cols.add(cand["col"])
        picked_zones.add(cand["zone"])
    prov, failures = [], []
    for i, cand in enumerate(picked, 1):
        fname = f"{i:02d}_{cand['zone']}_{cand['col'].lower()}_browse.png"
        path = os.path.join(BROWSE_DIR, fname)
        try:
            status, headers, data = http_get(cand["url"], 180)
            if status != 200:
                failures.append({"url": cand["url"], "code": status})
                continue
            with open(path, "wb") as fh:
                fh.write(data)
            prov.append({"file": fname, "granule_id": cand["granule_id"],
                         "zone": cand["zone"], "collection": cand["col"],
                         "url": cand["url"], "bytes": len(data),
                         "sha256": hashlib.sha256(data).hexdigest(),
                         "png_magic": data[:4].hex() == "89504e47"})
            print(f"  browse {i}: {fname} {len(data)} bytes OK")
        except urllib.error.HTTPError as ex:
            failures.append({"url": cand["url"], "code": ex.code})
        except Exception as ex:
            failures.append({"url": cand["url"], "code": None,
                             "error": type(ex).__name__})
    return prov, failures


def git_sha():
    try:
        out = subprocess.run(["git", "rev-parse", "HEAD"],
                             cwd="/home/z/my-project/aegis-push",
                             capture_output=True, text=True, timeout=10,
                             check=True)
        return out.stdout.strip()
    except Exception:
        return None


def main():
    print(f"=== AEGIS-SAR border sweep v4 | {utcnow()} ===")
    print("CMR endpoint:", CMR)
    os.makedirs(OUT_DIR, exist_ok=True)

    zones_out, all_browse = [], []
    for zi, zone in enumerate(ZONES, 1):
        rec = sweep_zone(zone)
        for g in rec.pop("granules"):
            for url in g["browse"]:
                all_browse.append({"url": url, "granule_id": g["id"],
                                   "zone": zone["id"], "col": g["col"]})
        zones_out.append(rec)
        print(f"[{zi:2d}] {zone['id']:26s} GCOV {rec['gcov_count']:4d} "
              f"GUNW {rec['gunw_count']:4d} readyCombos {rec['ready_revisit_pair_combos']:3d} "
              f"gunwIntervals {rec['gunw_pair_intervals']['count']:3d}")

    total_gcov = sum(z["gcov_count"] or 0 for z in zones_out)
    total_gunw = sum(z["gunw_count"] or 0 for z in zones_out)
    total_ready = sum(z["ready_revisit_pair_combos"] for z in zones_out)
    total_pairs = sum(z["ready_revisit_pairs_total"] for z in zones_out)
    total_intervals = sum(z["gunw_pair_intervals"]["count"] for z in zones_out)
    print(f"TOTALS: gcov {total_gcov} gunw {total_gunw} "
          f"readyCombos {total_ready} readyPairs {total_pairs} gunwIntervals {total_intervals}")

    # ---- browse imagery (up to 3 real files)
    print(f"browse https URLs seen: {len(all_browse)} (unique: "
          f"{len({b['url'] for b in all_browse})})")
    prov, browse_failures = [], []
    if all_browse:
        prov, browse_failures = download_browse(all_browse, limit=3)
    browse_block = {
        "browse_available": len(all_browse) > 0,
        "https_browse_urls_seen": len(all_browse),
        "unique_urls": len({b["url"] for b in all_browse}),
        "downloaded": len(prov),
        "failures": browse_failures,
    }
    with open(os.path.join(BROWSE_DIR, "browse_provenance.json"), "w") as fh:
        json.dump({"generated_utc": utcnow(), "browse": browse_block,
                   "images": prov}, fh, indent=1)

    # ---- credential gates
    urs = probe_urs_jwt()
    bho = probe_bhoonidhi()
    print("credential gates: URS", urs["result"], "| Bhoonidhi", bho["result"])

    # ---- self-check: re-query 2 zones with cache-busting page_size
    self_check = {"zones": [], "passed": True, "method": "re-query with "
                  "cache-bust page_size=177, compare cmr-hits + parsed"}
    for zone in (ZONES[0], ZONES[-1]):
        first = next(z for z in zones_out if z["id"] == zone["id"])
        again = sweep_zone({**zone}, page_size=177, record_ts=False)
        row = {"zone": zone["id"],
               "first": {"gcov": first["gcov_count"], "gunw": first["gunw_count"]},
               "second": {"gcov": again["gcov_count"], "gunw": again["gunw_count"]},
               "match": (first["gcov_count"] == again["gcov_count"]
                         and first["gunw_count"] == again["gunw_count"]
                         and first["gcov_parsed"] == again["gcov_parsed"]
                         and first["gunw_parsed"] == again["gunw_parsed"])}
        if not row["match"]:
            self_check["passed"] = False
        self_check["zones"].append(row)
        print(f"self-check {zone['id']}: match={row['match']}")

    # ---- per-zone JSONs (small)
    for z in zones_out:
        with open(os.path.join(OUT_DIR, f"zone_{z['id']}.json"), "w") as fh:
            json.dump(z, fh, indent=1)

    summary = {
        "task": "SW-1 finder border sweep v4",
        "generated_utc": utcnow(),
        "source": "LIVE NASA CMR granules.umm_json search (anonymous, no auth)",
        "cmr_endpoint": CMR,
        "collections": COLS,
        "page_num_used": True, "page_index_used": False,
        "page_size": PAGE_SIZE, "max_pages": MAX_PAGES,
        "tool_git_sha": git_sha(),
        "zones_count": len(zones_out),
        "totals": {"gcov_granules": total_gcov, "gunw_granules": total_gunw,
                   "ready_revisit_pair_combos": total_ready,
                   "ready_revisit_pairs_total": total_pairs,
                   "gunw_pair_intervals": total_intervals},
        "credential_gates": {"urs_jwt": urs, "bhoonidhi": bho},
        "browse": browse_block,
        "browse_provenance": prov,
        "self_check": self_check,
        "footprint_policy": "NISAR zone queries use defined tasking bboxes only; "
                            "granule footprint geometry is never drawn.",
    }
    with open(os.path.join(OUT_DIR, "sweep_summary.json"), "w") as fh:
        json.dump(summary, fh, indent=1)
    print(f"written: {OUT_DIR}/sweep_summary.json + {len(zones_out)} zone JSONs")
    print(f"browse: {len(prov)} images in {BROWSE_DIR}")
    print("SELF_CHECK:", "passed" if self_check["passed"] else "FAILED")


if __name__ == "__main__":
    main()
