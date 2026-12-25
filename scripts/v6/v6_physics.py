#!/usr/bin/env python3
"""AEGIS-SAR v6 PHASE 2c — native 10 m detection physics + falsification gates.

Per AOI staged bundle (v6_pair_watchlist.py): Sentinel-1 RTC gamma0 VV/VH on a
common 10 m grid, epochs T2<T0<T1, plus WorldCover classes, GLO-30 slope and
Sentinel-2 optical windows.

Detection chain (documented, deterministic):
  1. dB domain: 10*log10(max(gamma0,1e-4)); mild 3x3 median speckle filter.
  2. Change fields between co-registered epochs: dVV, dVH (T1-T0),
     dCPR = (VH/VV)_dB(T1)-(VH/VV)_dB(T0).
  3. Robust Z per field: (x - median)/1.4826*MAD over the AOI window.
     zAll = re-standardized sum of z(dVV)+z(dVH)  (Z-difference doctrine).
  4. Candidate pixels: zAll >= Z_MIN. Connected clusters at native 10 m.
  5. GATES (reject with reason, tallied for the telemetry treemap):
       G1 firewall      WorldCover snow(70)/water(80)/wetland(90) >10% of px
       G2 ndwi          Sentinel-2 NDWI > 0.15 on >10% of px  (T1)
       G3 ndsi          Sentinel-2 NDSI > 0.30 on >10% of px  (T1)
       G4 slope         GLO-30 slope > 30 deg on >30% of px (layover/shadow)
       G5 snr           mean T1 VV dB < -18 (noise blob)
       G6 morphology    compact 400..50000 m2 OR linear AR>=4 & length>=100 m
       G7 novelty       change must be NEW: mean |z(T2->T0)| < 3 over cluster
  6. Survivors -> data/real/v6/candidates/{aoi}.json with full audit numbers.

Output also tallies: area scanned, firewall-rejected area, low-evidence area,
morphology-rejected area, candidate area — the treemap telemetry.
"""
from __future__ import annotations

import json
import os
import sys
from datetime import datetime

import numpy as np
from pyproj import Transformer
from scipy import ndimage

STG = "/home/z/my-project/v6cache/staged"
MASKS = "/home/z/my-project/v6cache/masks"
OPT = "/home/z/my-project/v6cache/opt"
OUT = "/home/z/my-project/aegis-push/data/real/v6/candidates"

Z_MIN = 6.0   # calibrated: NC survivors sit at z<=6.8 with single-pol dominance
AREA_MIN, AREA_MAX = 600.0, 50000.0
AR_MIN, LEN_MIN_M = 4.0, 100.0
PX = 10.0  # native posting

os.makedirs(OUT, exist_ok=True)


def to_db(p):
    return 10.0 * np.log10(np.maximum(p, 1e-4))


def med3(a):
    return ndimage.median_filter(a, size=3)


def rz(x):
    """Robust Z (MAD)."""
    m = np.nanmedian(x)
    mad = np.nanmedian(np.abs(x - m))
    s = 1.4826 * mad if mad > 1e-9 else np.nanstd(x) or 1.0
    return (x - m) / s


def rstd(x):
    """Re-standardize a summed Z field by its own MAD (Z-difference doctrine)."""
    m = np.nanmedian(x)
    mad = np.nanmedian(np.abs(x - m))
    s = 1.4826 * mad if mad > 1e-9 else np.nanstd(x) or 1.0
    return (x - m) / s


def pyify(o):
    """numpy -> plain python for strict JSON."""
    if isinstance(o, dict):
        return {k: pyify(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [pyify(v) for v in o]
    if isinstance(o, (bool, np.bool_)):
        return bool(o)
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, np.floating):
        return float(o)
    return o


def label_stats(mask):
    lab, n = ndimage.label(mask)
    if n == 0:
        return lab, 0
    return lab, n


def main():
    import glob
    totals = []
    for meta_path in sorted(glob.glob(f"{STG}/*_meta.json")):
        name = os.path.basename(meta_path)[: -len("_meta.json")]
        meta = json.load(open(meta_path))
        d = np.load(f"{STG}/{name}_s1.npz")
        m = np.load(f"{MASKS}/{name}_masks.npz")
        rows, cols = meta["grid"]["rows"], meta["grid"]["cols"]
        epsg = meta["grid"]["epsg"]
        x0, y1 = meta["grid"]["x0"], meta["grid"]["y1"]
        tags = list(d["tags"]) if "tags" in d else ["T2", "T0", "T1"]
        vv = {t: to_db(d["vv"][i]) for i, t in enumerate(tags)}
        vh = {t: to_db(d["vh"][i]) for i, t in enumerate(tags)}
        vv = {t: med3(a) for t, a in vv.items()}
        vh = {t: med3(a) for t, a in vh.items()}
        cpr = {t: vh[t] - vv[t] for t in tags}
        log_meta = {"aoi": name}

        # change fields
        if not all(t in tags for t in ("T2", "T0", "T1")):
            print(f"SKIP {name}: epochs {tags} insufficient", flush=True)
            continue
        dVV = vv["T1"] - vv["T0"]
        dVH = vh["T1"] - vh["T0"]
        dCPR = cpr["T1"] - cpr["T0"]
        zVV, zVH, zCP = rz(dVV), rz(dVH), rz(dCPR)
        zAll = rstd(np.nan_to_num(zVV, 0) + np.nan_to_num(zVH, 0))
        # novelty field (T2->T0): how much the same pixels changed before
        dVV2 = vv["T0"] - vv["T2"]
        dVH2 = vh["T0"] - vh["T2"]
        zNov = rstd(np.nan_to_num(rz(dVV2), 0) + np.nan_to_num(rz(dVH2), 0))

        wc = m["worldcover"] if "worldcover" in m else None
        slope = m["slope"] if "slope" in m else None

        # optical masks
        ndwi = ndsi = None
        try:
            o1 = np.load(f"{OPT}/{name}_t1_opt.npz")
            g = o1["green"].astype("float32")
            n = o1["nir"].astype("float32")
            s = o1["swir16"].astype("float32")
            ndwi = (g - n) / np.maximum(g + n, 1e-6)
            ndsi = (g - s) / np.maximum(g + s, 1e-6)
        except Exception as e:
            log_meta["ndwiError"] = repr(e)

        cand = np.isfinite(zAll) & (zAll >= Z_MIN)
        valid = np.isfinite(zAll)
        lab, nlab = label_stats(cand)

        # gate area tallies (telemetry)
        firewall_px = np.zeros_like(cand)
        if wc is not None:
            firewall_px |= np.isin(wc, [70, 80, 90])
        if ndwi is not None:
            firewall_px |= (ndwi > 0.15)
        if ndsi is not None:
            firewall_px |= (ndsi > 0.30)
        steep = (slope > 30) if slope is not None else np.zeros_like(cand)
        total_px = int(valid.sum())
        tallies = {
            "scanned_m2": total_px * PX * PX,
            "firewall_m2": int((valid & firewall_px).sum()) * PX * PX,
            "steep_m2": int((valid & steep).sum()) * PX * PX,
            "low_evidence_m2": int((valid & ~firewall_px & ~steep
                                    & (zAll < Z_MIN)).sum()) * PX * PX,
        }

        cands = []
        rej = {"G1_firewall": 0, "G2_ndwi": 0, "G3_ndsi": 0, "G4_slope": 0,
               "G5_snr": 0, "G6_morphology": 0, "G7_novelty": 0}
        tr = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
        yy, xx = np.mgrid[0:rows, 0:cols]
        gx = x0 + xx * PX
        gy = y1 - yy * PX

        for i in range(1, nlab + 1):
            sel = lab == i
            npx = int(sel.sum())
            area = npx * PX * PX
            reasons = []
            vals = zAll[sel]
            wc_frac = float(np.isin(wc[sel], [70, 80, 90]).mean()) if wc is not None else 0.0
            ndwi_frac = float((ndwi[sel] > 0.15).mean()) if ndwi is not None else 0.0
            ndsi_frac = float((ndsi[sel] > 0.30).mean()) if ndsi is not None else 0.0
            slope_frac = float((slope[sel] > 30).mean()) if slope is not None else 0.0
            snr = float(np.nanmean(vv["T1"][sel]))
            nov = float(np.nanmean(np.abs(zNov[sel])))
            if wc_frac > 0.10:
                rej["G1_firewall"] += 1; reasons.append(f"firewall wc_frac={wc_frac:.2f}")
            if ndwi is not None and ndwi_frac > 0.10:
                rej["G2_ndwi"] += 1; reasons.append(f"ndwi_frac={ndwi_frac:.2f}")
            if ndsi is not None and ndsi_frac > 0.10:
                rej["G3_ndsi"] += 1; reasons.append(f"ndsi_frac={ndsi_frac:.2f}")
            if slope is not None and slope_frac > 0.30:
                rej["G4_slope"] += 1; reasons.append(f"slope_frac={slope_frac:.2f}")
            dual = min(abs(np.nanmean(zVV[sel])), abs(np.nanmean(zVH[sel])))
            if snr < -18:
                rej["G5_snr"] += 1; reasons.append(f"snr={snr:.1f}dB")
            elif dual < 4.0:
                # G5b dual-pol lock: real structures change BOTH channels;
                # salt-flat moisture and dune speckle are single-pol dominant
                rej["G5_snr"] += 1; reasons.append(f"dual-pol min={dual:.1f}<4")
            ys, xs = np.where(sel)
            bh = (ys.max() - ys.min() + 1) * PX
            bw = (xs.max() - xs.min() + 1) * PX
            ar = max(bh, bw) / max(min(bh, bw), 1.0)
            length = max(bh, bw)
            compact = AREA_MIN <= area <= AREA_MAX
            linear = (ar >= AR_MIN and length >= LEN_MIN_M
                      and area <= AREA_MAX)
            if not (compact or linear):
                rej["G6_morphology"] += 1
                reasons.append(f"area={area:.0f}m2 ar={ar:.1f} len={length:.0f}m")
            if nov >= 3.0:
                rej["G7_novelty"] += 1; reasons.append(f"noveltyZ={nov:.2f}")
            cyi, cxi = ys.mean(), xs.mean()
            lon, lat = tr.transform(float(gx[int(round(cyi)), int(round(cxi))]),
                                    float(gy[int(round(cyi)), int(round(cxi))]))
            cands.append({
                "id": i, "lat": round(lat, 6), "lon": round(lon, 6),
                "areaM2": round(area, 1), "pixels": npx,
                "bboxAspect": round(ar, 2), "lengthM": round(length, 1),
                "zAll": round(float(np.nanmean(vals)), 2),
                "zVV": round(float(np.nanmean(zVV[sel])), 2),
                "zVH": round(float(np.nanmean(zVH[sel])), 2),
                "zCPR": round(float(np.nanmean(zCP[sel])), 2),
                "dVVdB": round(float(np.nanmean(dVV[sel])), 2),
                "dVHdB": round(float(np.nanmean(dVH[sel])), 2),
                "dCPRdB": round(float(np.nanmean(dCPR[sel])), 2),
                "snrT1dB": round(snr, 2), "noveltyZ": round(nov, 2),
                "rowCol": [int(round(cyi)), int(round(cxi))],
                "bboxRC": [int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())],
                "gates": {"G1_firewall": wc_frac <= 0.10,
                          "G2_ndwi": ndwi is None or ndwi_frac <= 0.10,
                          "G3_ndsi": ndsi is None or ndsi_frac <= 0.10,
                          "G4_slope": slope is None or slope_frac <= 0.30,
                          "G5_snr": snr >= -18 and min(abs(np.nanmean(zVV[sel])), abs(np.nanmean(zVH[sel]))) >= 4.0,
                          "G6_morphology": compact or linear,
                          "G7_novelty": nov < 3.0},
                "metrics": {"wcFirewallFrac": round(wc_frac, 4),
                            "ndwiFrac": round(ndwi_frac, 4) if ndwi is not None else None,
                            "ndsiFrac": round(ndsi_frac, 4) if ndsi is not None else None,
                            "slopeFrac": round(slope_frac, 4) if slope is not None else None,
                            "snrT1dB": round(snr, 2), "noveltyZ": round(nov, 2),
                            "dualPolMin": round(float(min(abs(np.nanmean(zVV[sel])), abs(np.nanmean(zVH[sel])))), 2)},
                "rejected": bool(reasons), "reasons": reasons,
            })

        survivors = [c for c in cands if not c["rejected"]]
        survivors.sort(key=lambda c: -c["zAll"])
        tallies["candidate_m2"] = sum(c["areaM2"] for c in cands)
        tallies["survivor_m2"] = sum(c["areaM2"] for c in survivors)
        out = {"aoi": name, "grid": meta["grid"], "epochs": meta["epochs"],
               "sentinel2": meta.get("sentinel2"), "params": {
                   "zMin": Z_MIN, "areaMinM2": AREA_MIN, "areaMaxM2": AREA_MAX,
                   "arMin": AR_MIN, "lenMinM": LEN_MIN_M, "postingM": PX},
               "fieldStats": {"median_dVV": float(np.nanmedian(dVV)),
                              "mad_dVV": float(np.nanmedian(np.abs(dVV - np.nanmedian(dVV)))),
                              "median_dVH": float(np.nanmedian(dVH)),
                              "mad_dVH": float(np.nanmedian(np.abs(dVH - np.nanmedian(dVH))))},
               "rejections": rej, "tallies": tallies,
               "survivorCount": len(survivors), "candidateCount": len(cands),
               "candidates": cands, "log": log_meta}
        json.dump(pyify(out), open(f"{OUT}/{name}.json", "w"), indent=1)
        totals.append(name)
        print(f"{name}: cand={len(cands)} survivors={len(survivors)} "
              f"rej={rej} tallies_km2="
              f"{ {k: round(v/1e6, 1) for k, v in tallies.items()} }", flush=True)
    print(f"PHYSICS DONE over {len(totals)} AOIs")


if __name__ == "__main__":
    main()
