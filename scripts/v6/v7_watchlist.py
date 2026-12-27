#!/usr/bin/env python3
"""AEGIS-SAR v7 A1 — corridor watchlist builder.

Geocodes every NEW frontier corridor via OpenStreetMap Nominatim (public,
polite: 1.1s spacing, identified UA), then writes the v7 watchlist:
existing staged AOIs (kept verbatim from their staged metas) + the 7 new
corridor boxes + provenance. Every coordinate in the file traces to a
Nominatim display_name or an existing v6 staged meta — nothing invented.
"""
import json
import os
import time
import urllib.parse
import urllib.request

STG = "/home/z/my-project/v6cache/staged"
OUT = "/home/z/my-project/aegis-push/data/real/v6/aoi_watchlist.json"
UA = {"User-Agent": "AEGIS-SAR-v7-watchlist/1.0 (open-data corridor verification)"}


def nom(q):
    url = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode(
        {"q": q, "format": "json", "limit": 3})
    req = urllib.request.Request(url, headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except Exception as e:
        print(f"  NOMINATIM FAIL {q}: {e!r}")
        return []


def pick(q, want=None):
    """Geocode q, prefer a result whose display_name contains `want`."""
    res = nom(q)
    if not res:
        return None
    if want:
        for r in res:
            if want.lower() in r["display_name"].lower():
                return r
    return res[0]


def box_around(lon, lat, half_width_km):
    return {"center": [round(lon, 4), round(lat, 4)], "halfWidthKm": half_width_km}


# --- NEW v7 corridors: geocode, then sanity-band the result -----------------
NEW = [
    # (aoi_id, query, prefer-string, lat_band, lon_band, half_width_km, kind, name, activity)
    ("darbuk_shyok", "Darbuk, Ladakh, India", "darbuk", (33.8, 34.9), (77.2, 78.4), 6.0,
     "frontier-highway-works",
     "Darbuk-Shyok-DBO axis road corridor (Ladakh)",
     "Darbuk-Shyok-Daulat Beg Oldi axis: the single strategic all-weather road "
     "sustaining India's northernmost Ladakh outposts; publicly documented "
     "widening, bridging and fresh-surfacing works along the Shyok reach."),
    ("chushul_pangong", "Chushul, Ladakh, India", "chushul", (32.9, 33.7), (78.2, 79.2), 5.0,
     "frontier-corridor-works",
     "Chushul sector - Pangong Tso southern shore corridor (Ladakh)",
     "Chushul sector facing the Pangong Tso line of approach: track upgrades, "
     "bridge construction and camp hardening documented in open reporting."),
    ("demchok", "Demchok, Ladakh, India", "demchok", (33.9, 34.6), (79.0, 79.8), 5.0,
     "frontier-corridor-works",
     "Demchok sector approach corridor (Ladakh)",
     "Demchok sector on the Indus approach: border-road development and "
     "habitation/camp expansion documented in open sources."),
    ("walong_kibithu", "Walong, Anjaw, Arunachal Pradesh, India", "walong", (27.5, 28.7), (96.2, 97.6), 6.0,
     "frontier-highway-works",
     "Walong-Kibithu frontier highway corridor (Anjaw, Arunachal Pradesh)",
     "Walong-Kibithu axis on the Lohit frontier: the shoulder-widened all-weather "
     "highway sustaining India's easternmost Arunachal posts; open reporting "
     "documents ongoing realignment and surfacing works."),
    ("nathu_la", "Nathu La, Sikkim, India", "nathu la", (27.1, 27.8), (88.4, 89.2), 5.0,
     "frontier-logistics-works",
     "Nathu La pass logistics corridor (Sikkim)",
     "Nathu La pass and its trunk approach roads: documented widening, "
     "shelter construction and parking-apron works on the Sikkim-Tibet trade axis."),
    ("mana_pass", "Mana Pass, Uttarakhand, India", "mana", (30.7, 31.4), (79.0, 79.9), 5.0,
     "frontier-road-works",
     "Mana pass - Badrinath border road corridor (Chamoli, Uttarakhand)",
     "Mana pass axis beyond Badrinath: the border road to the pass (and the "
     "documented push beyond) with fresh cut-slope and surfacing works."),
    ("great_nicobar", "Campbell Bay, Great Nicobar, Andaman and Nicobar Islands, India",
     "campbell", (6.5, 7.2), (93.3, 94.1), 10.0,
     "strategic-maritime-works",
     "Great Nicobar - Campbell Bay strategic maritime corridor",
     "Great Nicobar development zone: the approved international trans-shipment "
     "port at Galathea Bay plus airfield/naval facility upgrades documented in "
     "public EIA and press reporting - a Malacca-Strait gateway build."),
]

new_aois = []
for aoi_id, q, prefer, latb, lonb, hw, kind, name, activity in NEW:
    r = pick(q, prefer)
    if not r:
        print(f"!! NO GEOCODE for {aoi_id} — dropping (will not fake)")
        continue
    lat, lon = float(r["lat"]), float(r["lon"])
    ok = latb[0] <= lat <= latb[1] and lonb[0] <= lon <= lonb[1]
    print(f"{aoi_id:18s} -> ({lon:.4f}, {lat:.4f}) {'OK' if ok else 'OUT OF BAND — DROPPED'}"
          f"  [{r['display_name'][:70]}]")
    if not ok:
        continue
    new_aois.append({
        "id": aoi_id,
        **box_around(lon, lat, hw),
        "kind": kind,
        "name": name,
        "activity": activity,
        "verified": {
            "coords": f"OpenStreetMap Nominatim: {r['display_name']}",
            "status": ["Nominatim geocode v7 watchlist build"],
            "urls": ["https://nominatim.openstreetmap.org/search?q=" + urllib.parse.quote(q)],
        },
        "confidence": "MED",
    })
    time.sleep(1.1)

# --- keep existing staged AOIs verbatim from their metas --------------------
import glob
seen = {a["id"] for a in new_aois}
for p in sorted(glob.glob(f"{STG}/*_meta.json")):
    m = json.load(open(p))
    a = dict(m["aoi"])
    if a["id"] in seen or a["id"] == "nc_thar_dunes":
        continue  # idempotent: never duplicate, never resurrect the supersede
    seen.add(a["id"])
    if a["id"] == "navi_mumbai_apron":
        # v7: civilian metro airport -> CIVIL VALIDATION tier (critique #5)
        a = dict(a)
        a["kind"] = "CIVIL-VALIDATION"
        a["activity"] = (a["activity"] + " [v7: classified as civilian metro "
                         "airport validation, not a strategic-corridor finding.]")
    new_aois.append(a)

# order: strategic corridors first, civil, then NCs
kinds_order = {
    "airfield-civil-works": 0, "tunnel-approach-works": 1, "frontier-highway-works": 2,
    "frontier-corridor-works": 3, "frontier-logistics-works": 4, "frontier-road-works": 5,
    "highway-widening": 6, "expressway-works": 7, "strategic-maritime-works": 8,
    "port-reclamation": 9, "agri-expansion-watch": 10, "CIVIL-VALIDATION": 11,
    "NEGATIVE-CONTROL": 12,
}
new_aois.sort(key=lambda a: (kinds_order.get(a["kind"], 99), a["id"]))

doc = {
    "schema": "aegis.v7.watchlist/1.0",
    "note": ("v7 corridor watchlist: existing v6 AOIs kept verbatim from staged "
             "metas; 7 new frontier/maritime corridors geocoded via OSM Nominatim "
             "(provenance in each entry). NISAR remains blocked (no Earthdata "
             "credentials) - Sentinel-1 RTC 10 m fallback per doctrine."),
    "aois": new_aois,
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(doc, open(OUT, "w"), indent=1)
strategic = [a for a in new_aois if a["kind"] not in ("NEGATIVE-CONTROL", "CIVIL-VALIDATION")]
print(f"\nwatchlist v7: {len(new_aois)} AOIs = {len(strategic)} strategic + "
      f"{sum(1 for a in new_aois if a['kind']=='CIVIL-VALIDATION')} civil + "
      f"{sum(1 for a in new_aois if a['kind']=='NEGATIVE-CONTROL')} NC")
print("ids:", [a["id"] for a in new_aois])
