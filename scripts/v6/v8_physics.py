#!/usr/bin/env python3
"""AEGIS-SAR v8 PHASE 2c — multi-season detection physics.

Per AOI staged bundle (v8_stage_worker.py): Sentinel-1 RTC gamma0 VV/VH,
epochs T0..T5 spanning mid-2025 -> Dec 2026 (snow-free seasonal anchors),
plus WorldCover, GLO-30 slope and per-epoch S2 median composites.

Detection chain (v8, anti-snow doctrine):
  1. dB domain + 3x3 median speckle filter (unchanged).
  2. EVENT field: latest epoch vs the snow-free 2025 anchor:
     dVV/dVH/dCPR = E[last] - E[T0].
  3. Robust Z per field; zAll = re-standardized z(dVV)+z(dVH).
  4. Candidate pixels zAll >= 6; connected clusters at native 10 m.
  5. GATES:
       G1..G6  unchanged (firewall / NDWI / NDSI / slope / SNR+dual-pol /
               morphology window).
       G7 v8   TEMPORAL GROWTH: the change must be ABSENT at the early
               anchor (mean |z(T1-T0)| < 3) and PRESENT late — the multi-
               season equivalent of the novelty gate. Winter-snow pairs
               cannot fake this: a seasonal snowpack that exists in the
               latest epoch also existed at the previous winter anchor and
               is absent in BOTH summer anchors.
  6. Per-epoch centroid z recorded (epochZ) for the timeline UI.
  7. Survivors -> data/real/v6/candidates/{aoi}.json (schema-compatible).
"""
from __future__ import annotations

import glob
import json
import os

import numpy as np
from pyproj import Transformer
from scipy import ndimage

STG = "/home/z/my-project/v6cache/staged"
MASKS = "/home/z/my-project/v6cache/masks"
OPT = "/home/z/my-project/v6cache/opt"
OUT = "/home/z/my-project/aegis-push/data/real/v6/candidates"

Z_MIN = 6.0
AREA_MIN, AREA_MAX = 600.0, 50000.0
AR_MIN, LEN_MIN_M = 4.0, 100.0
PX = 10.0

os.makedirs(OUT, exist_ok=True)


def to_db(p):
    return 10.0 * np.log10(np.maximum(p, 1e-4))


def med3(a):
    return ndimage.median_filter(a, size=3)


def rz(x):
    m = np.nanmedian(x)
    mad = np.nanmedian(np.abs(x - m))
    s = 1.4826 * mad if mad > 1e-9 else np.nanstd(x) or 1.0
    return (x - m) / s


def rstd(x):
    m = np.nanmedian(x)
    mad = np.nanmedian(np.abs(x - m))
    s = 1.4826 * mad if mad > 1e-9 else np.nanstd(x) or 1.0
    return (x - m) / s


def pyify(o):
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


def main():
    totals = []
    for meta_path in sorted(glob.glob(f"{STG}/*_meta.json")):
        name = os.path.basename(meta_path)[: -len("_meta.json")]
        meta = json.load(open(meta_path))
        d = np.load(f"{STG}/{name}_s1.npz")
        m = np.load(f"{MASKS}/{name}_masks.npz")
        rows, cols = meta["grid"]["rows"], meta["grid"]["cols"]
        epsg = meta["grid"]["epsg"]
        x0, y1 = meta["grid"]["x0"], meta["grid"]["y1"]
        tags = [str(t) for t in d["tags"]]
        if "T0" not in tags or len(tags) < 3:
            print(f"SKIP {name}: epochs {tags} insufficient for v8 multi-season", flush=True)
            continue
        last_tag = tags[-1]  # chronological stack: last = latest
        vv = {t: med3(to_db(d["vv"][i])) for i, t in enumerate(tags)}
        vh = {t: med3(to_db(d["vh"][i])) for i, t in enumerate(tags)}
        cpr = {t: vh[t] - vv[t] for t in tags}

        dVV = vv[last_tag] - vv["T0"]
        dVH = vh[last_tag] - vh["T0"]
        dCPR = cpr[last_tag] - cpr["T0"]
        zVV, zVH, zCP = rz(dVV), rz(dVH), rz(dCPR)
        zAll = rstd(np.nan_to_num(zVV, 0) + np.nan_to_num(zVH, 0))
        # v8 growth check: change magnitude at the EARLY anchor (T1 vs T0)
        dE1 = vv["T1"] - vv["T0"]
        dE2 = vh["T1"] - vh["T0"]
        zEarly = rstd(np.nan_to_num(rz(dE1), 0) + np.nan_to_num(rz(dE2), 0))

        wc = m["worldcover"] if "worldcover" in m else None
        slope = m["slope"] if "slope" in m else None
        if wc is None or not isinstance(wc, np.ndarray) or wc.shape != (rows, cols):
            wc = None
        if slope is None or not isinstance(slope, np.ndarray) or slope.shape != (rows, cols):
            slope = None

        ndwi = ndsi = None
        try:
            o5 = np.load(f"{OPT}/{name}_{last_tag.lower()}_opt.npz")
            g = o5["green"].astype("float32")
            n = o5["nir"].astype("float32")
            s = o5["swir16"].astype("float32")
            ndwi = (g - n) / np.maximum(g + n, 1e-6)
            ndsi = (g - s) / np.maximum(g + s, 1e-6)
        except Exception as e:
            pass

        cand = np.isfinite(zAll) & (zAll >= Z_MIN)
        valid = np.isfinite(zAll)
        lab, nlab = ndimage.label(cand)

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
            "low_evidence_m2": int((valid & ~firewall_px & ~steep & (zAll < Z_MIN)).sum()) * PX * PX,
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
            snr = float(np.nanmean(vv[last_tag][sel]))
            early = float(np.nanmean(np.abs(zEarly[sel])))
            if wc_frac > 0.10:
                rej["G1_firewall"] += 1; reasons.append(f"firewall wc_frac={wc_frac:.2f}")
            if ndwi is not None and ndwi_frac > 0.10:
                rej["G2_ndwi"] += 1; reasons.append(f"ndwi_frac={ndwi_frac:.2f}")
            if ndsi is not None and ndsi_frac > 0.10:
                rej["G3_ndsi"] += 1; reasons.append(f"ndsi_frac={ndsi_frac:.2f}")
            if slope is not None and slope_frac > 0.30:
                rej["G4_slope"] += 1; reasons.append(f"slope_frac={slope_frac:.2f}")
            dual = min(abs(float(np.nanmean(zVV[sel]))), abs(float(np.nanmean(zVH[sel]))))
            if snr < -18:
                rej["G5_snr"] += 1; reasons.append(f"snr={snr:.1f}dB")
            elif dual < 4.0:
                rej["G5_snr"] += 1; reasons.append(f"dual-pol min={dual:.1f}<4")
            ys, xs = np.where(sel)
            bh = (ys.max() - ys.min() + 1) * PX
            bw = (xs.max() - xs.min() + 1) * PX
            ar = max(bh, bw) / max(min(bh, bw), 1.0)
            length = max(bh, bw)
            compact = AREA_MIN <= area <= AREA_MAX
            linear = (ar >= AR_MIN and length >= LEN_MIN_M and area <= AREA_MAX)
            if not (compact or linear):
                rej["G6_morphology"] += 1
                reasons.append(f"area={area:.0f}m2 ar={ar:.1f} len={length:.0f}m")
            if early >= 3.0:
                rej["G7_novelty"] += 1
                reasons.append(f"earlyChangeZ={early:.2f} (already changed at early anchor)")
            cyi, cxi = ys.mean(), xs.mean()
            lon, lat = tr.transform(float(gx[int(round(cyi)), int(round(cxi))]),
                                    float(gy[int(round(cyi)), int(round(cxi))]))
            # per-epoch centroid z vs T0 (timeline UI)
            epoch_z = []
            for t in tags:
                if t == "T0":
                    epoch_z.append(0.0)
                    continue
                dzv = vv[t] - vv["T0"]
                dzh = vh[t] - vh["T0"]
                zt = rstd(np.nan_to_num(rz(dzv), 0) + np.nan_to_num(rz(dzh), 0))
                epoch_z.append(round(float(np.nanmean(zt[sel])), 2))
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
                "snrT1dB": round(snr, 2), "noveltyZ": round(early, 2),
                "epochZ": epoch_z,
                "rowCol": [int(round(cyi)), int(round(cxi))],
                "bboxRC": [int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())],
                "gates": {"G1_firewall": wc_frac <= 0.10,
                          "G2_ndwi": ndwi is None or ndwi_frac <= 0.10,
                          "G3_ndsi": ndsi is None or ndsi_frac <= 0.10,
                          "G4_slope": slope is None or slope_frac <= 0.30,
                          "G5_snr": snr >= -18 and dual >= 4.0,
                          "G6_morphology": compact or linear,
                          "G7_novelty": early < 3.0},
                "metrics": {"wcFirewallFrac": round(wc_frac, 4),
                            "ndwiFrac": round(ndwi_frac, 4) if ndwi is not None else None,
                            "ndsiFrac": round(ndsi_frac, 4) if ndsi is not None else None,
                            "slopeFrac": round(slope_frac, 4) if slope is not None else None,
                            "snrT1dB": round(snr, 2), "noveltyZ": round(early, 2),
                            "dualPolMin": round(float(dual), 2)},
                "rejected": bool(reasons), "reasons": reasons,
            })

        survivors = [c for c in cands if not c["rejected"]]
        survivors.sort(key=lambda c: -c["zAll"])
        tallies["candidate_m2"] = sum(c["areaM2"] for c in cands)
        tallies["survivor_m2"] = sum(c["areaM2"] for c in survivors)
        out = {"aoi": name, "grid": meta["grid"], "epochs": meta["epochs"],
               "sentinel2": meta.get("sentinel2"), "params": {
                   "zMin": Z_MIN, "areaMinM2": AREA_MIN, "areaMaxM2": AREA_MAX,
                   "arMin": AR_MIN, "lenMinM": LEN_MIN_M, "postingM": PX,
                   "eventEpoch": last_tag, "anchorEpoch": "T0",
                   "gate7": "earlyChangeZ<3 (absent at early seasonal anchor)"},
               "fieldStats": {"median_dVV": float(np.nanmedian(dVV)),
                              "mad_dVV": float(np.nanmedian(np.abs(dVV - np.nanmedian(dVV)))),
                              "median_dVH": float(np.nanmedian(dVH)),
                              "mad_dVH": float(np.nanmedian(np.abs(dVH - np.nanmedian(dVH))))},
               "rejections": rej, "tallies": tallies,
               "survivorCount": len(survivors), "candidateCount": len(cands),
               "candidates": cands, "log": {"aoi": name}}
        json.dump(pyify(out), open(f"{OUT}/{name}.json", "w"), indent=1)
        totals.append(name)
        print(f"{name}: cand={len(cands)} survivors={len(survivors)} "
              f"rej={rej} tags={tags}", flush=True)
    print(f"PHYSICS v8 DONE over {len(totals)} AOIs")


if __name__ == "__main__":
    main()
