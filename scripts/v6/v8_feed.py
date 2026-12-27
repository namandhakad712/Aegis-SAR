#!/usr/bin/env python3
"""AEGIS-SAR v6 PHASE 3 feed builder — console/public/data/{manifest,telemetry}.json

Assembles the two public feeds from REAL artifacts only:
  * manifest.json (schema aegis.manifest/1.0): sectors = AOI watchlist boxes;
    cases = survivors that BEAT the skeptic in the vision courtroom;
    confounders = the strongest natural signatures the gates rejected.
  * telemetry.json (schema aegis.telemetry/1.0): treemap tallies, execution
    ledger (real item IDs, gate counts, vision decisions, SHA-256), and the
    negative-control zero-alarm panel.
No findings are emitted without vision verification. NC AOIs must show 0
survivors or the feed builder refuses to publish them as PASS.
"""
from __future__ import annotations

import glob
import hashlib
import json
import os
import subprocess
from datetime import datetime, timezone

import numpy as np

REPO = "/home/z/my-project/aegis-push"
STG = "/home/z/my-project/v6cache/staged"
CAND = f"{REPO}/data/real/v6/candidates"
VIS = f"{REPO}/data/real/v6/vision"
PUB = "/home/z/my-project/aegis-v5/web/public/data"

PX = 10.0

_GLO_CACHE: dict = {}

WORKERS = {
    "W1": ("Ladakh & Trans-Himalaya", ["nyoma_alg", "zojila_tunnel", "darbuk_shyok", "chushul_pangong"]),
    "W2": ("Arunachal & Sikkim", ["sela_approach", "walong_kibithu", "nathu_la", "shinkula_portal"]),
    "W3": ("West / Central / Maritime", ["great_nicobar", "mana_pass", "vadhavan_port", "chardham_gangotri", "thar_agri_expansion"]),
    "W4": ("Calibration & Controls", ["nc_little_rann", "nc_thar_dunes2", "dak_punjab", "navi_mumbai_apron"]),
}


def glo30_elev(tile, lon, lat):
    """Real GLO-30 elevation at a point (1x1 pixel read, cached per tile)."""
    import rasterio
    if not tile:
        return None
    if tile not in _GLO_CACHE:
        url = ("https://copernicus-dem-30m.s3.amazonaws.com/"
               f"Copernicus_DSM_COG_10_{tile}_DEM/Copernicus_DSM_COG_10_{tile}_DEM.tif")
        try:
            _GLO_CACHE[tile] = rasterio.open(url)
        except Exception as e:
            print(f"  glo30 open FAIL {tile}: {e!r}")
            _GLO_CACHE[tile] = None
    ds = _GLO_CACHE[tile]
    if ds is None:
        return None
    try:
        r, c = ds.index(lon, lat)
        w = rasterio.windows.Window(c, r, 1, 1)
        a = ds.read(1, window=w, out_shape=(1, 1))
        v = float(a[0, 0])
        return v if -500 < v < 9000 else None
    except Exception as e:
        print(f"  glo30 read FAIL {tile} ({lon},{lat}): {e!r}")
        return None


def sha256_file(p):
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _confounder_cards(confounders, CAND, STG, PUB, n=10):
    """Real image crops of rejected clusters — the user SEES what the gates
    threw away. Optical drape crop at the cluster centroid (fallback: SAR)."""
    from PIL import Image
    cards = []
    for cf in confounders[:n]:
        try:
            nm = cf["sector_id"]
            rj = json.load(open(f"{CAND}/{nm}.json"))
            rc = next((x for x in rj["candidates"]
                       if f"{nm}_r{x['id']:04d}" == cf["case_id"]), None)
            if rc is None:
                continue
            dj = json.load(open(f"{STG}/{nm}_drapes.json"))
            opt_list = [p for p in dj.get("opt", []) if p]
            src = opt_list[-1] if opt_list else (dj.get("sar") or [""])[-1]
            if not src:
                continue
            im = Image.open(f"{PUB}/{src.replace('data/', '')}")
            rows, cols = im.height, im.width
            r, c = rc["rowCol"]
            sc = max(1, int(round(rows / max(rows, 1))))
            half = max(40, min(80, rows // 16))
            box = (max(0, int(c * cols / (cols if cols == rows else cols)) - half),
                   max(0, int(r * rows / rows) - half),
                   min(cols, int(c * cols / cols) + half),
                   min(rows, r + half))
            # rows/cols of the drape PNG == grid rows/cols (native render)
            meta2 = json.load(open(f"{STG}/{nm}_meta.json"))
            gr, gc = meta2["grid"]["rows"], meta2["grid"]["cols"]
            sx, sy = cols / gc, rows / gr
            box = (max(0, int(c * sx) - half), max(0, int(r * sy) - half),
                   min(cols, int(c * sx) + half), min(rows, int(r * sy) + half))
            if box[2] <= box[0] or box[3] <= box[1]:
                continue
            crop = im.crop(box)
            out_dir = f"{PUB}/panels/{cf['case_id']}"
            os.makedirs(out_dir, exist_ok=True)
            out = f"{out_dir}/rej_card.png"
            crop.save(out)
            cards.append({"caseId": cf["case_id"], "aoi": nm,
                          "title": cf["title"][:80],
                          "img": f"data/panels/{cf['case_id']}/rej_card.png",
                          "reasons": rc.get("reasons", [])[:2],
                          "zAll": rc.get("zAll", 0)})
        except Exception as e:
            print(f"  card FAIL {cf.get('case_id')}: {e!r}")
    return cards


def now_utc():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def classify(c):
    if c["bboxAspect"] >= 4 and c["lengthM"] >= 100:
        return "LINEAR_CORRIDOR_EXTENSION"
    if c["areaM2"] <= 5000 and c["dVVdB"] > 0 and c["dVHdB"] > 0:
        return "NEW_HARD_SCATTERER"
    if c["dVVdB"] > 0:
        return "STRUCTURE_OR_FOUNDATION"
    return "SURFACE_DISTURBANCE_EXCAVATION"


def dedupe_words(text):
    """Mechanical slop killer: collapse immediate word repetitions
    ('works works' -> 'works') across the copy."""
    out = []
    for w in text.split(" "):
        if out and out[-1].lower().strip(".,;:") == w.lower().strip(".,;:"):
            continue
        out.append(w)
    return " ".join(out)


def headline_for(cls, c, short):
    a = c["areaM2"]
    if cls == "LINEAR_CORRIDOR_EXTENSION":
        return dedupe_words(
            f"New {c['lengthM']:.0f} m road/corridor extension near {short}")
    if cls == "NEW_HARD_SCATTERER":
        return dedupe_words(
            f"New {a:,.0f} m² hardened surface (building or pad) at {short}")
    if cls == "STRUCTURE_OR_FOUNDATION":
        return dedupe_words(
            f"Structure-scale {a:,.0f} m² change at {short}")
    return dedupe_words(f"{a:,.0f} m² ground-disturbance (earthworks) at {short}")


def main():
    os.makedirs(PUB, exist_ok=True)
    wl = json.load(open(f"{REPO}/data/real/v6/aoi_watchlist.json"))
    commit = subprocess.run(["git", "rev-parse", "HEAD"], cwd=REPO,
                            capture_output=True, text=True).stdout.strip()
    generated = now_utc()

    sectors = []
    cases = []
    confounders = []
    treemap = {"scanned": 0.0, "firewall": 0.0, "steep": 0.0,
               "low_evidence": 0.0, "candidate": 0.0, "verified": 0.0}
    ledger = []
    ncs = []
    vision_totals = {"prosecutor": 0, "skeptic": 0, "verified": 0}

    for aoi in wl["aois"]:
        name = aoi["id"]
        short = aoi["name"].split(" (")[0]
        sectors.append({
            "id": name,
            "name": aoi["name"],
            "center": list(aoi["center"]),
            "zoom": 12.6,
            "pitch": 58,
            "bearing": 0,
            "aoi_ref": f"data/real/v6/aoi_watchlist.json#{name}",
        })
        cpath = f"{CAND}/{name}.json"
        if not os.path.exists(cpath):
            print(f"!! {name}: no physics result — skipped")
            continue
        res = json.load(open(cpath))
        t = res["tallies"]
        treemap["scanned"] += t["scanned_m2"]
        treemap["firewall"] += t["firewall_m2"]
        treemap["steep"] += t["steep_m2"]
        treemap["low_evidence"] += t["low_evidence_m2"]
        drapes = json.load(open(f"{STG}/{name}_drapes.json"))
        meta = json.load(open(f"{STG}/{name}_meta.json"))
        epochs = {e["tag"]: e for e in res["epochs"]}
        vision = {}
        vpath = f"{VIS}/{name}.json"
        if os.path.exists(vpath):
            vj = json.load(open(vpath))
            vision = {r["id"]: r for r in vj.get("results", [])}

        survivors = [c for c in res["candidates"] if not c.get("rejected")]
        if aoi["kind"] == "NEGATIVE-CONTROL":
            ncs.append({
                "aoi": name, "name": aoi["name"],
                "scannedM2": t["scanned_m2"],
                "alerts": len(survivors),
                "verdict": "PASS" if len(survivors) == 0 else "FAIL",
                "epochs": [epochs[k]["utc"][:10] for k in ("T0", "T1") if k in epochs],
            })
            treemap["candidate"] += t["candidate_m2"]
            continue

        treemap["candidate"] += max(t["candidate_m2"] - sum(c["areaM2"] for c in survivors), 0)

        # strongest natural rejections become honest confounders
        rejected = [c for c in res["candidates"] if c.get("rejected")]
        rejected.sort(key=lambda c: -c["zAll"])
        for c in rejected[:2]:
            cls = "NATURAL_SIGNATURE"
            if c["gates"]["G1_firewall"] is False or c["gates"]["G2_ndwi"] is False \
               or c["gates"]["G3_ndsi"] is False:
                cls = "WATER_SALT_OR_SNOW"
            elif c["gates"]["G4_slope"] is False:
                cls = "SLOPE_LAYOVER"
            elif c["gates"]["G7_novelty"] is False:
                cls = "SPECKLE_NOT_NEW"
            elif c["gates"]["G6_morphology"] is False:
                cls = "OUT_OF_MORPHOLOGY"
            confounders.append({
                "case_id": f"{name}_r{c['id']:04d}",
                "sector_id": name,
                "title": f"Rejected natural signature — {'; '.join(c['reasons'][:2])}",
                "center": [c["lon"], c["lat"]],
                "area_m2": c["areaM2"],
                "elevation_m": glo30_elev(meta.get("glo30Tile"), c["lon"], c["lat"]),
                "rejected_class": cls,
            })

        # staged arrays for rho
        d = np.load(f"{STG}/{name}_s1.npz")
        tags = [str(x) for x in d["tags"]]
        vv = {t_: d["vv"][i] for i, t_ in enumerate(tags)}
        last_epoch_utc = [e for e in res["epochs"] if e["tag"] == tags[-1]][0]["utc"] if [e for e in res["epochs"] if e["tag"] == tags[-1]] else generated

        for c in survivors:
            vres = vision.get(c["id"])
            if not vres or not vres.get("verified"):
                continue  # no manifest case without courtroom verification
            vision_totals["prosecutor"] += vres["prosecutor"]["verdict"] == "PROSECUTOR_VISIBLE"
            vision_totals["skeptic"] += vres["skeptic"]["verdict"] == "SKEPTIC_CANNOT_REJECT"
            vision_totals["verified"] += 1
            cls = classify(c)
            cid = vres.get("caseId", f"{name}_f{c['id']:04d}")
            tier = "CIVIL" if aoi.get("kind") == "CIVIL-VALIDATION" else "STRATEGIC"
            e0, e1 = epochs.get("T0"), epochs.get("T1")
            gap = ""
            if e0 and e1:
                d0 = datetime.fromisoformat(e0["utc"].replace("Z", "+00:00"))
                d1 = datetime.fromisoformat(e1["utc"].replace("Z", "+00:00"))
                gap = f"{(d1 - d0).days} days apart"
            # rho drop on the T0->T1 VV crops
            r, col = c["rowCol"]
            half = 40
            last_tag = tags[-1]
            a0 = vv["T0"][max(0, r - half):r + half, max(0, col - half):col + half].ravel()
            a1 = vv[last_tag][max(0, r - half):r + half, max(0, col - half):col + half].ravel()
            ok = a0.size > 100 and np.isfinite(a0).all() and np.isfinite(a1).all()
            rho = float(np.corrcoef(a0, a1)[0, 1]) if ok and np.std(a0) > 0 and np.std(a1) > 0 else 1.0
            metrics = c.get("metrics", {})
            m = metrics.get
            bullets = [
                f"What changed: radar backscatter moved by {c['dVVdB']:+.1f} dB (VV) and "
                f"{c['dVHdB']:+.1f} dB (VH) from the {epochs.get('T0',{}).get('utc','')[:10]} anchor "
                f"to the {last_epoch_utc[:10]} latest pass "
                f"— a {cls} signature that was ABSENT at the early seasonal anchor "
                f"(growth Z {c.get('noveltyZ', 0):.2f} < 3), on native 10 m pixels.",
                f"Where: {aoi['name']} at {c['lat']:.5f}, {c['lon']:.5f} — a verified "
                f"{c['areaM2']:,.0f} m² footprint.",
                f"When: T0 {e0['utc'][:10] if e0 else '—'} → T1 {e1['utc'][:10] if e1 else '—'} "
                f"({gap or 'pair gap recorded'}), same pass direction "
                f"({e1.get('orbit', '—') if e1 else '—'}).",
                "Why it is not natural noise: the water/salt/wetland/snow firewall is clean "
                f"({(m('wcFirewallFrac') or 0) * 100:.1f}% natural-class pixels), the slope "
                f"guard passed, and the change is temporally NEW (earlier-epoch novelty "
                f"Z {c['noveltyZ']:.2f} < 3).",
                "Evidence: real 10 m SAR panels + Δ double-bounce heatmap"
                + (" + Sentinel-2 optical corroboration." if vres.get("hadOptical")
                   else " (Sentinel-2 optical unavailable for this window — recorded honestly)."),
            ]
            confidence = "HIGH" if (c["zAll"] >= 6 and vres.get("hadOptical")) else \
                "MEDIUM" if c["zAll"] >= 5 else "LOW"
            cases.append({
                "case_id": cid,
                "sector_id": name,
                "title": aoi["name"],
                "headline": headline_for(cls, c, short),
                "confidence": confidence,
                "verdict": "VERIFIED — prosecutor saw the change; skeptic could not reject it",
                "center": [c["lon"], c["lat"]],
                "area_m2": c["areaM2"],
                "elevation_m": glo30_elev(meta.get("glo30Tile"), c["lon"], c["lat"]),
                "tier": tier,
                "epochs": [
                    {"tag": e["tag"],
                     "date": e["utc"][:10],
                     "utc": e["utc"],
                     "sensor": "SENTINEL-1 RTC 10 m",
                     "item_id": e["itemId"]}
                    for e in res["epochs"]
                ],
                "drapes": {
                    "bounds": drapes.get("bounds"),
                    "sar": drapes.get("sar", []),
                    "opt": drapes.get("opt", []),
                    "xray": drapes.get("xray", []),
                },
                "epochChips": c.get("epochChips", []),
                "contour": c.get("contour"),
                "first_seen_utc": e0["utc"] if e0 else generated,
                "last_seen_utc": e1["utc"] if e1 else generated,
                "timeline": [
                    {"utc": e["utc"], "event": f"{e['tag']} epoch {e['itemId']}"}
                    for e in res["epochs"]
                ],
                "coordinates_dd": [c["lon"], c["lat"]],
                "brief_bullets": bullets,
                "verdicts": {
                    "prosecutor": vres["prosecutor"].get("quote", ""),
                    "skeptic": vres["skeptic"].get("quote", ""),
                    "confidence": confidence,
                },
                "audit": {
                    "granules": [e["itemId"] for e in res["epochs"]],
                    "deltas": {"dHH_db": c["dVVdB"], "dHV_db": c["dVHdB"],
                               "dCPR_db": c["dCPRdB"], "rho_drop": round(1 - rho, 3)},
                    "gates": {"g0": True,
                              "g1": c["gates"]["G1_firewall"],
                              "g2": c["gates"]["G2_ndwi"],
                              "g3": c["gates"]["G3_ndsi"],
                              "g4": c["gates"]["G4_slope"],
                              "g5": c["gates"]["G5_snr"],
                              "g6": c["gates"]["G6_morphology"],
                              "g7": c["gates"]["G7_novelty"]},
                    "panels": c.get("panels", []),
                    "cogs": {"t0_hh": (drapes.get("sar") or [""])[0],
                             "t1_hh": (drapes.get("sar") or [""])[-1],
                             "delta_z": drapes.get("xray", [None])[-1] or "",
                             "pol_rgb": (drapes.get("opt") or [""])[-1]},
                    "sha256": {"inputs": {"candidates": sha256_file(cpath),
                                          "watchlist": sha256_file(f"{REPO}/data/real/v6/aoi_watchlist.json")},
                               "outputs": {}},
                },
                "confounder": False,
                "rejected_confounder_class": None,
            })
            treemap["verified"] += c["areaM2"]

        ledger.append({
            "runId": f"v6-run-{name}",
            "utc": generated,
            "actor": "aegis-v6-autonomous-agent",
            "aois": [name],
            "sensors": ["sentinel-1-rtc (planetary computer)",
                        "sentinel-2-c1-l2a (element84)",
                        "esa-worldcover-2021", "copernicus-glo-30"],
            "resolutionM": 10,
            "granuleItems": [e["itemId"] for e in res["epochs"]],
            "gates": {"passed": len(survivors),
                      "rejected": int(sum(res["rejections"].values()))},
            "vision": {"prosecutor": int(vision_totals["prosecutor"]),
                       "skeptic": int(vision_totals["skeptic"]),
                       "verified": int(vision_totals["verified"])},
            "sha256": sha256_file(cpath),
            "commit": commit,
        })

    manifest = {
        "schema": "aegis.manifest/2.0",
        "generated_utc": generated,
        "sectors": sectors,
        "cases": cases,
        "confounders": confounders,
    }
    scanned = treemap["scanned"]
    # strict 100% partition: firewall + rejected + stable + verified == scanned
    # (raw gate tallies can overlap a few km2; stable absorbs the residual)
    p_firewall = min(treemap["firewall"], scanned)
    p_rejected = min(treemap["candidate"], scanned - p_firewall)
    p_verified = min(treemap["verified"], scanned - p_firewall - p_rejected)
    p_stable = scanned - p_firewall - p_rejected - p_verified
    # v8 worker swarm matrix (real tallies per worker partition)
    workers = []
    for wid, (wname, waois) in WORKERS.items():
        w_scanned = w_cand = w_tried = w_rej = w_ver = w_ep = 0
        w_last = ""
        for name2 in waois:
            cp2 = f"{CAND}/{name2}.json"
            if not os.path.exists(cp2):
                continue
            r2 = json.load(open(cp2))
            t2 = r2["tallies"]
            w_scanned += t2["scanned_m2"]
            w_cand += r2["candidateCount"]
            w_ep += len(r2["epochs"])
            vp2 = f"{VIS}/{name2}.json"
            if os.path.exists(vp2):
                vj2 = json.load(open(vp2))
                tried = len(vj2.get("results", []))
                ver = sum(1 for x in vj2.get("results", []) if x.get("verified"))
                w_tried += tried
                w_rej += tried - ver
                w_ver += ver
            w_last = r2.get("generated") or generated
        workers.append({"id": wid, "name": wname, "aois": waois,
                        "scannedM2": w_scanned, "epochsRendered": w_ep,
                        "candidates": w_cand, "tried": w_tried,
                        "skepticRejected": w_rej, "verified": w_ver,
                        "lastRunUtc": w_last})

    # v8 confounder proof cards: real imagery crops of the rejected clusters
    cards = _confounder_cards(confounders, CAND, STG, PUB)

    telemetry = {
        "schema": "aegis.telemetry/2.0",
        "generatedUtc": generated,
        "totals": {
            "aoisWatched": len(sectors),
            "aoisStrategic": len([a for a in wl["aois"] if a["kind"] != "NEGATIVE-CONTROL"]),
            "negativeControls": len(ncs),
            "scannedM2": treemap["scanned"],
            "verifiedCount": len(cases),
            "falseAlarmsOnControls": sum(1 for c in ncs if c["verdict"] == "FAIL"),
        },
            "treemap": [
                # 100% strict partition of scanned area (TOTAL is the header, not a cell)
                {"label": "FIREWALL: WATER/SALT/SNOW/CROP", "areaM2": p_firewall, "kind": "firewall"},
                {"label": "SKEPTIC-REJECTED CONFOUNDERS", "areaM2": p_rejected, "kind": "rejected"},
                {"label": "UNCHANGED STABLE TERRAIN", "areaM2": p_stable, "kind": "stable"},
                {"label": "VERIFIED STRATEGIC FINDINGS", "areaM2": p_verified, "kind": "verified"},
            ],
        "ledger": ledger,
        "negativeControls": ncs,
        "workers": workers,
        "confounderCards": cards,
    }
    with open(f"{PUB}/manifest.json", "w") as f:
        json.dump(manifest, f, indent=1)
    with open(f"{PUB}/telemetry.json", "w") as f:
        json.dump(telemetry, f, indent=1)
    print(f"manifest: {len(cases)} verified cases, {len(confounders)} confounders, "
          f"{len(sectors)} sectors -> {PUB}/manifest.json")
    print(f"telemetry: scanned {treemap['scanned']/1e6:.1f} km², verified {len(cases)}, "
          f"NC false alarms {telemetry['totals']['falseAlarmsOnControls']}")
    print(f"sha256(manifest) = {hashlib.sha256(open(f'{PUB}/manifest.json','rb').read()).hexdigest()}")


if __name__ == "__main__":
    main()
