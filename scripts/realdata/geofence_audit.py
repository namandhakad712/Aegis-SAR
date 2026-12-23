#!/usr/bin/env python3
"""Gate 6 — Geofence audit of every published AEGIS case artifact against the
REAL national boundary of India.

ZERO FABRICATION: every verdict is computed geometry against a downloaded
geoBoundaries IND/ADM0 polygon (gbOpen). Labels are never trusted; they are
cross-checked against the verdict and flagged as mismatches when they disagree.

Provenance of the boundary is recorded (source URL, sha256, download time,
vertex count). If the boundary download fails, the script FALL BACK HONESTLY
to a bounding-box prefilter only and stamps method "bbox_prefilter_only".

Outputs: data/real/audit/geofence_audit_v4.json
  { boundary, method, cases[], zones[], summary }
Cases flagged with mismatch=true are P0 false-positive candidates for the
Orchestrator.

Write scope: this script + data/real/audit/. No git commands.
"""
from __future__ import annotations

import datetime
import hashlib
import json
import math
import re
import sys
import urllib.request
from pathlib import Path

REPO = Path("/home/z/my-project/aegis-push")
MANIFEST_JS = REPO / "gallery/data/manifest.js"
BORDER_JS = REPO / "gallery/data/border_layers.js"
AUDIT_DIR = REPO / "data/real/audit"
GEOJSON = AUDIT_DIR / "ind_adm0.geojson"
PROVENANCE = AUDIT_DIR / "ind_adm0.provenance.json"
OUT_JSON = AUDIT_DIR / "geofence_audit_v4.json"

API_URL = "https://www.geoboundaries.org/api/current/gbOpen/IND/ADM0/"
# Conservative India bounding box used ONLY in the honest fallback mode.
INDIA_BBOX_FALLBACK = (68.0, 6.0, 98.0, 37.5)  # lonmin, latmin, lonmax, latmax

# Banned labels from scripts/realdata/geo_proof.py — a region label that
# claims border/highlands geography is a factual claim that must survive
# this audit, not survive a glance at raw coordinates.
BANNED_LABELS = ["Indo-Myanmar border highlands", "border AOI", "highlands"]

EARTH_R_KM = 6371.0088


# ---------------------------------------------------------------- helpers
def hav_km(lat1, lon1, lat2, lon2):
    """Haversine great-circle distance, km."""
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * EARTH_R_KM * math.asin(math.sqrt(a))


def parse_js_json(path: Path):
    """manifest.js / border_layers.js are `window.X = {...};` — strip and parse.
    The bodies are pure JSON (verified); if they ever stop parsing, fail loudly
    rather than fabricate."""
    s = path.read_text(encoding="utf-8")
    i = s.index("{")
    return json.loads(s[i:].rstrip().rstrip(";"))


def utcnow():
    return datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds")


# ------------------------------------------------------------- boundary
def download_boundary() -> dict:
    """Download IND/ADM0 GeoJSON + provenance. Returns provenance dict.
    Raises on failure (caller decides the honest fallback)."""
    req = urllib.request.Request(API_URL, headers={"User-Agent": "aegis-geofence-audit/4.0"})
    meta = json.loads(urllib.request.urlopen(req, timeout=60).read())
    url = meta["gjDownloadURL"]
    req2 = urllib.request.Request(url, headers={"User-Agent": "aegis-geofence-audit/4.0"})
    data = urllib.request.urlopen(req2, timeout=300).read()
    GEOJSON.write_bytes(data)
    prov = {
        "source_url": url,
        "sha256": hashlib.sha256(data).hexdigest(),
        "bytes": len(data),
        "downloaded_at": utcnow(),
        "boundaryID": meta.get("boundaryID"),
        "license": meta.get("boundaryLicense"),
        "boundarySource": meta.get("boundarySource"),
        "boundarySourceURL": meta.get("boundarySourceURL"),
        "api_endpoint": API_URL,
    }
    PROVENANCE.write_text(json.dumps(prov, indent=1))
    return prov


def load_boundary():
    """Returns (geom, provenance, vertex_count, geom_type) or (None, prov, 0, None)
    on honest fallback. Uses shapely when available."""
    try:
        import shapely
        from shapely.geometry import shape
    except ImportError:
        print("FALLBACK: shapely unavailable -> bbox_prefilter_only", file=sys.stderr)
        return None, {"reason": "shapely unavailable"}, 0, None

    prov = {}
    if GEOJSON.exists() and PROVENANCE.exists():
        prov = json.loads(PROVENANCE.read_text())
        data = GEOJSON.read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        if sha != prov.get("sha256"):
            print(f"WARNING: cached geojson sha {sha} != provenance {prov.get('sha256')}; "
                  "re-recording hash of the file actually audited", file=sys.stderr)
            prov["sha256"] = sha
        prov["reused_existing_download"] = True
    else:
        try:
            prov = download_boundary()
        except Exception as e:  # noqa: BLE001 — honest fallback path
            print(f"FALLBACK: boundary download blocked ({e}) -> bbox_prefilter_only",
                  file=sys.stderr)
            return None, {"reason": f"download blocked: {e}", "api_endpoint": API_URL}, 0, None

    gj = json.loads(GEOJSON.read_text(encoding="utf-8"))
    feats = gj.get("features", [])
    if not feats:
        raise RuntimeError("boundary geojson has no features")
    geom = shape(feats[0]["geometry"])
    gtype = feats[0]["geometry"]["type"]
    vc = 0
    polys = geom.geoms if gtype == "MultiPolygon" else [geom]
    for poly in polys:
        vc += len(poly.exterior.coords) + sum(len(h.coords) for h in poly.interiors)
    prov.setdefault("api_endpoint", API_URL)
    return geom, prov, vc, gtype


def mainland_polygon(geom):
    """Largest-area ring = Indian mainland; used for the mainland-border
    cross-check against the manifest geoVerdict (727.4 km for seg009)."""
    polys = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    return max(polys, key=lambda p: p.area)


# ------------------------------------------------------------- auditing
def verdict_for_point(geom, mainland, lat, lon, method_ok):
    """(verdict, distance_km, vertex_km, mainland_km) for one point."""
    from shapely.geometry import Point
    from shapely.ops import nearest_points

    pt = Point(lon, lat)
    inside = bool(geom.covers(pt))
    verdict = "IN_INDIA" if inside else "OUT_OF_COUNTRY"
    if not method_ok:
        return verdict, None, None, None
    nb = nearest_points(pt, geom.boundary)[1]
    d_km = hav_km(lat, lon, nb.y, nb.x)
    return verdict, round(d_km, 2), None, None


def distance_breakdown(geom, mainland, lat, lon):
    """Full distances: nearest boundary point (any Indian territory incl.
    islands) and nearest mainland-boundary point. Vertex-sampled haversine
    is included as an independent lower-fidelity cross-check."""
    import numpy as np
    from shapely.geometry import Point
    from shapely.ops import nearest_points

    pt = Point(lon, lat)
    nb = nearest_points(pt, geom.boundary)[1]
    d_any = hav_km(lat, lon, nb.y, nb.x)
    nm = nearest_points(pt, mainland.boundary)[1]
    d_main = hav_km(lat, lon, nm.y, nm.x)
    # vertex-sampled haversine cross-check (upper bound of polyline distance)
    best = float("inf")
    polys = list(geom.geoms) if geom.geom_type == "MultiPolygon" else [geom]
    for poly in polys:
        b = poly.bounds  # lonmin latmin lonmax latmax — cheap pruning
        if b[0] > lon + 4 or b[2] < lon - 4 or b[1] > lat + 4 or b[3] < lat - 4:
            continue
        for ring in (poly.exterior, *poly.interiors):
            arr = np.asarray(ring.coords)
            la = np.radians(arr[:, 1]); lo = np.radians(arr[:, 0])
            p1, p2 = math.radians(lat), math.radians(lon)
            a = (np.sin((la - p1) / 2) ** 2
                 + math.cos(p1) * np.cos(la) * np.sin((lo - p2) / 2) ** 2)
            best = min(best, float((2 * EARTH_R_KM * np.arcsin(np.sqrt(a))).min()))
    return round(d_any, 2), round(d_main, 2), (round(best, 2) if best < float("inf") else None)


def label_claim(case) -> dict:
    """Extract the manifest's own published geography claim + banned-label hits."""
    region = case.get("region", "") or ""
    gv = case.get("geoVerdict") or {}
    claim = gv.get("in_country")
    banned_hits = [b for b in BANNED_LABELS if b.lower() in region.lower()]
    if claim:
        claim_in_india = str(claim).strip().upper() == "INDIA"
        source = "manifest.geoVerdict.in_country"
    elif region:
        # fall back: does the label itself claim India?
        claim_in_india = bool(re.search(r"\bin India\b|\bIndia\b", region)) and not banned_hits
        source = "region-string scan (no geoVerdict present)"
    else:
        claim_in_india = None
        source = "none"
    return {
        "label_in_manifest": region or None,
        "manifest_geo_claim": claim,
        "manifest_geo_claim_source": source,
        "claim_in_india": claim_in_india,
        "banned_label_hits": banned_hits,
    }


def audit_case(case, geom, mainland, vertex_count, method_ok) -> dict:
    clusters = case.get("flaggedClusters") or []
    if clusters:
        lats = [c["lat"] for c in clusters]
        lons = [c["lon"] for c in clusters]
        clat, clon = sum(lats) / len(lats), sum(lons) / len(lons)
        bbox = [round(min(lons), 5), round(min(lats), 5),
                round(max(lons), 5), round(max(lats), 5)]
        centroid_src = f"mean of {len(clusters)} real flaggedClusters (manifest)"
    else:
        raise RuntimeError(f"case {case.get('id')}: no flaggedClusters and no centroid field")

    if geom is not None:
        verdict, d_any, _, _ = verdict_for_point(geom, mainland, clat, clon, True)
        d_any, d_main, d_vert = distance_breakdown(geom, mainland, clat, clon)
    else:
        verdict = ("IN_INDIA_BBOX" if
                   (INDIA_BBOX_FALLBACK[0] <= clon <= INDIA_BBOX_FALLBACK[2]
                    and INDIA_BBOX_FALLBACK[1] <= clat <= INDIA_BBOX_FALLBACK[3])
                   else "OUT_OF_BBOX")
        d_any = d_main = d_vert = None

    lab = label_claim(case)
    matches = (lab["claim_in_india"] is None) or \
              (lab["claim_in_india"] == (verdict == "IN_INDIA" or verdict == "IN_INDIA_BBOX"))
    banned_hit = bool(lab["banned_label_hits"])

    out = {
        "case_id": case.get("id"),
        "centroid": {"lat": round(clat, 5), "lon": round(clon, 5)},
        "centroid_source": centroid_src,
        "bbox": bbox,
        "verdict": verdict,
        "distance_km": d_any,  # spec alias of distance_km_to_boundary
        "distance_km_to_boundary": d_any,
        "distance_km_to_mainland_boundary": d_main,
        "distance_km_vertex_sample_crosscheck": d_vert,
        "label_in_manifest": lab["label_in_manifest"],
        "manifest_geo_claim": lab["manifest_geo_claim"],
        "caseClass": case.get("caseClass"),
        "VERDICT_MATCHES_LABEL": bool(matches and not banned_hit),
        "mismatch": bool((not matches) or banned_hit),
        "mismatch_reasons": [],
        "known_confounder": case.get("caseClass") == "RIVERINE_CONFOUNDER_LIBRARY",
    }
    if not matches:
        out["mismatch_reasons"].append(
            f"manifest claims in_country={lab['manifest_geo_claim']} but computed verdict={verdict}")
    if banned_hit:
        out["mismatch_reasons"].append(f"banned label present: {lab['banned_label_hits']}")
    return out


def audit_zone(z, geom, mainland) -> dict:
    parts = [float(x) for x in z["bbox"].split(",")]
    lonmin, latmin, lonmax, latmax = parts
    clat, clon = (latmin + latmax) / 2, (lonmin + lonmax) / 2
    if geom is not None:
        verdict, d_any, _, _ = verdict_for_point(geom, mainland, clat, clon, True)
        d_any, d_main, _ = distance_breakdown(geom, mainland, clat, clon)
    else:
        inside = (INDIA_BBOX_FALLBACK[0] <= clon <= INDIA_BBOX_FALLBACK[2]
                  and INDIA_BBOX_FALLBACK[1] <= clat <= INDIA_BBOX_FALLBACK[3])
        verdict = "IN_INDIA_BBOX" if inside else "OUT_OF_BBOX"
        d_any = d_main = None
    return {
        "zone_id": z["name"],
        "desc": z.get("desc"),
        "bbox": z["bbox"],
        "bbox_center": {"lat": round(clat, 5), "lon": round(clon, 5)},
        "verdict": verdict,
        "distance_km_to_boundary": d_any,
        "distance_km_to_mainland_boundary": d_main,
        "informational": True,  # tasking areas, not findings
    }


def boundary_selftest(geom, mainland) -> list:
    """Prove the downloaded polygon is sane: known Indian territory must be
    inside, known foreign cities outside. Guards against corrupt downloads."""
    from shapely.geometry import Point
    pts = [
        ("New Delhi (IN)", 28.6139, 77.2090, True),
        ("Mumbai (IN)", 19.0760, 72.8777, True),
        ("Port Blair, Andaman (IN)", 11.6234, 92.7265, True),
        ("Moreh, Manipur border town (IN)", 24.3011, 94.2849, True),
        ("Yangon (MM)", 16.8661, 96.1951, False),
        ("Mandalay (MM)", 21.9588, 96.0891, False),
        ("Lahore (PK)", 31.5497, 74.3436, False),
        ("Beijing (CN)", 39.9042, 116.4074, False),
    ]
    res = []
    for name, la, lo, expect_in in pts:
        got_in = bool(geom.covers(Point(lo, la)))
        res.append({"point": name, "lat": la, "lon": lo,
                    "inside": got_in, "expected_inside": expect_in,
                    "ok": got_in == expect_in})
    return res


def main():
    manifest = parse_js_json(MANIFEST_JS)
    border = parse_js_json(BORDER_JS)

    geom, prov, vertex_count, gtype = load_boundary()
    mainland = mainland_polygon(geom) if geom is not None else None
    selftest = boundary_selftest(geom, mainland) if geom is not None else []
    if selftest and not all(r["ok"] for r in selftest):
        print("BOUNDARY SELFTEST FAILED — polygon does not match known geography; "
              "refusing to publish a geometry-derived audit from it.", file=sys.stderr)
        sys.exit(3)
    if geom is None:
        method = "bbox_prefilter_only"
    else:
        method = ("shapely_point_in_polygon(covers) against geoBoundaries IND/ADM0 MultiPolygon; "
                  "distance_km = haversine to shapely-nearest point on boundary polyline; "
                  "independent vertex-sampled haversine crosscheck included")

    cases = [audit_case(c, geom, mainland, vertex_count, geom is not None)
             for c in manifest.get("cases", [])]
    zones = [audit_zone(z, geom, mainland) for z in border.get("zones", [])]

    # Ground-truth cross-check (Gate 6 contract): seg009 must be OUT_OF_COUNTRY,
    # hundreds of km out. If this fails, the audit is wrong — abort loudly.
    s9 = next((c for c in cases if str(c["case_id"]).startswith("seg009")), None)
    if s9:
        ok = (s9["verdict"] == "OUT_OF_COUNTRY"
              and s9["distance_km_to_mainland_boundary"] is not None
              and s9["distance_km_to_mainland_boundary"] > 100)
        print(f"seg009 ground truth check: verdict={s9['verdict']} "
              f"mainland_km={s9['distance_km_to_mainland_boundary']} ok={ok}")
        if not ok:
            print("AUDIT DISAGREES WITH GROUND TRUTH — refusing to publish. Fix geometry.",
                  file=sys.stderr)
            sys.exit(2)
        if abs((s9["distance_km_to_mainland_boundary"] or 0) - 727.4) > 50:
            print(f"WARNING: mainland border distance {s9['distance_km_to_mainland_boundary']} km "
                  f"differs from manifest geoVerdict 727.4 km by >50 km (boundary source "
                  f"resolution / nearest-point definition may differ)", file=sys.stderr)

    mismatches = [c for c in cases if c["mismatch"]]
    out = {
        "gate": "G6_GEOFENCE_AUDIT",
        "generated_utc": utcnow(),
        "boundary": {
            "source_url": prov.get("source_url"),
            "api_endpoint": prov.get("api_endpoint", API_URL),
            "sha256": prov.get("sha256"),
            "downloaded_at": prov.get("downloaded_at"),
            "features_geometry_type": gtype,
            "vertex_count": vertex_count,
            "boundaryID": prov.get("boundaryID"),
            "license": prov.get("license"),
            "boundarySource": prov.get("boundarySource"),
            "reused_existing_download": prov.get("reused_existing_download", False),
            "fallback_reason": prov.get("reason") if geom is None else None,
        },
        "method": method,
        "boundary_selftest": selftest,
        "cases": cases,
        "zones": zones,
        "summary": {
            "total": len(cases),  # spec field
            "total_cases": len(cases),
            "in_india": sum(c["verdict"].startswith("IN_INDIA") for c in cases),
            "out_of_country": sum(c["verdict"].startswith("OUT_OF") for c in cases),
            "mismatches": len(mismatches),
            "mismatch_case_ids": [c["case_id"] for c in mismatches],
            "zones_total": len(zones),
            "zones_in_india": sum(z["verdict"].startswith("IN_INDIA") for z in zones),
            "zones_outside": sum(z["verdict"].startswith("OUT_OF") for z in zones),
        },
    }
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(out, indent=1))
    print(f"written: {OUT_JSON}")
    print(json.dumps(out["summary"], indent=1))
    for c in cases:
        print(f"  {c['case_id']}: {c['verdict']} "
              f"boundary={c['distance_km_to_boundary']}km mainland={c['distance_km_to_mainland_boundary']}km "
              f"match={c['VERDICT_MATCHES_LABEL']} confounder={c['known_confounder']}")
    for z in zones:
        print(f"  zone {z['zone_id']}: {z['verdict']} ({z['distance_km_to_mainland_boundary']} km)")


if __name__ == "__main__":
    main()
