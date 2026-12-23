#!/usr/bin/env python3
"""AEGIS-SAR parametrized REAL pair processor.

Identical physics to scripts/real_physics_demo.py (the verified seg-009 demo):
gamma0 dB -> 2-4 km annulus detrend -> MAD Z-scoring -> difference-field
re-standardization (real-look adaptation) -> Z>3 clusters -> SNZ-zone /
regime / low-SNR separation. Parametrized so the agent swarm can batch REAL
pairs without touching physics code.

Every number comes from real HDF5 pixels. No synthetic values.

Usage:
  python3 process_pair.py --t0 a.h5 --t1 b.h5 --prefix seg009_034036 \
      --outdir data/real/cases --band L --region "<verified region>" [--keep-h5]
"""
from __future__ import annotations

import argparse
import json
import os
from datetime import datetime

import h5py
import numpy as np
from scipy import ndimage

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from pyproj import Transformer

HDF_SIG = b"\x89HDF\r\n\x1a\n"
FREQ = "science/LSAR/GCOV/grids/frequencyA"
IDENT = "science/LSAR/identification"

DOWNSAMPLE = 10
RING_INNER_M = 2000.0
RING_OUTER_M = 4000.0
Z_FLAG = 3.0
MIN_CLUSTER_AREA_M2 = 600.0
SNR_FLOOR_DB = -12.0
DISCRETE_MAX_M2 = 50_000.0
MAX_ROWS = 3000
MAX_COLS = 3600


def open_h5(path: str):
    with open(path, "rb") as fh:
        if fh.read(8) != HDF_SIG:
            raise SystemExit(f"not a valid HDF5 signature: {path}")
    return h5py.File(path, "r")


def ident_block(f) -> dict:
    idg = f[IDENT]
    out = {}
    for k in ("granuleId", "compositeReleaseId", "radarBand",
              "orbitPassDirection", "trackNumber", "isJointObservation",
              "productSpecificationVersion", "zeroDopplerStartTime"):
        v = idg[k][()]
        out[k] = v.decode() if isinstance(v, bytes) else v
    return out


def block_mean_nan(arr: np.ndarray, f: int) -> np.ndarray:
    ny, nx = arr.shape
    py, px = (-ny) % f, (-nx) % f
    a = np.pad(arr.astype(np.float32), ((0, py), (0, px)), constant_values=np.nan)
    ny2, nx2 = a.shape
    v = a.reshape(ny2 // f, f, nx2 // f, f)
    with np.errstate(invalid="ignore"):
        m = np.nanmean(v, axis=(1, 3), dtype=np.float64)
    return m.astype(np.float32)


def uniform_mean_nan(arr: np.ndarray, size: int) -> np.ndarray:
    ok = np.isfinite(arr)
    filled = np.where(ok, arr, 0.0)
    s = ndimage.uniform_filter(filled, size=size)
    c = ndimage.uniform_filter(ok.astype(np.float32), size=size)
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(c > 1e-6, s / np.maximum(c, 1e-6), np.nan).astype(np.float32)


def annulus_background(grid: np.ndarray, px_m: float) -> np.ndarray:
    r_in = max(1, round(RING_INNER_M / 2.0 / px_m))
    r_out = max(r_in + 1, round(RING_OUTER_M / 2.0 / px_m))
    inner = uniform_mean_nan(grid, 2 * r_in + 1)
    outer = uniform_mean_nan(grid, 2 * r_out + 1)
    n_in, n_out = (2 * r_in + 1) ** 2, (2 * r_out + 1) ** 2
    with np.errstate(invalid="ignore"):
        return (outer * n_out - inner * n_in) / (n_out - n_in)


def mad_z(field: np.ndarray):
    ok = np.isfinite(field)
    med = float(np.nanmedian(field))
    mad = float(np.nanmedian(np.abs(field[ok] - med)))
    scale = 1.4826 * mad
    if scale <= 0:
        scale = 1.0
    return ((field - med) / scale).astype(np.float32), med, mad


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--t0", required=True)
    ap.add_argument("--t1", required=True)
    ap.add_argument("--prefix", required=True)
    ap.add_argument("--outdir", default="data/real/cases")
    ap.add_argument("--band", default="L")
    ap.add_argument("--region", default=None,
                   help="factual region name; REQUIRED — verify with geo_proof.py first")
    ap.add_argument("--keep-h5", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.outdir, exist_ok=True)

    f0, f1 = open_h5(a.t0), open_h5(a.t1)
    i0, i1 = ident_block(f0), ident_block(f1)
    print("T0:", i0["granuleId"])
    print("T1:", i1["granuleId"])
    assert i0["compositeReleaseId"] == i1["compositeReleaseId"], "CRID mismatch — ingestion rule 2"
    assert i0["granuleId"].split("_")[2:5] == i1["granuleId"].split("_")[2:5], \
        "frame/segment mismatch — not a co-located revisit (ingestion rule 4)"

    g0, g1 = f0[FREQ], f1[FREQ]
    xc = g0["xCoordinates"][:]
    yc = g0["yCoordinates"][:]
    px = float(g0["xCoordinateSpacing"][()])
    epsg = int(g0["projection"][()])
    tr = Transformer.from_crs(epsg, 4326, always_xy=True)

    step = 8
    rows0 = np.where((g0["HHHH"][::step, ::step] > 0).any(axis=1))[0] * step
    rows1 = np.where((g1["HHHH"][::step, ::step] > 0).any(axis=1))[0] * step
    r0 = max(int(rows0.min()), int(rows1.min()))
    r1 = min(int(rows0.max()) + 1, int(rows1.max()) + 1)  # intersection (LEARNINGS #14)
    if r1 <= r0:
        raise SystemExit("no common acquired strip between epochs")
    print(f"common strip rows {r0}..{r1}")

    xc1 = g1["xCoordinates"][:]
    yc1 = g1["yCoordinates"][:]
    shift_r = int(round((float(yc[0]) - float(yc1[0])) / px))
    shift_c = int(round((float(xc[0]) - float(xc1[0])) / px))
    print(f"T1 grid offset vs T0: rows {shift_r:+d}, cols {shift_c:+d}")

    r0w, r1w = r0, min(r1, r0 + MAX_ROWS)
    hh0b = g0["HHHH"][r0w:r1w, ::step]
    hh1b = g1["HHHH"][r0w + shift_r:r1w + shift_r, ::step]
    cols_band = np.where((hh0b > 0).any(axis=0) & (hh1b > 0).any(axis=0))[0] * step
    if len(cols_band) == 0:
        raise SystemExit("no common acquired columns inside the row band")
    c0, c1 = int(cols_band.min()), int(cols_band.max()) + step
    if c1 - c0 > MAX_COLS:
        mid = (c0 + c1) // 2
        c0, c1 = mid - MAX_COLS // 2, mid + MAX_COLS // 2
    print(f"window rows {r0w}..{r1w} cols {c0}..{c1}")

    hh0 = g0["HHHH"][r0w:r1w, c0:c1]
    hv0 = g0["HVHV"][r0w:r1w, c0:c1]
    r1a, r1b = r0w + shift_r, r1w + shift_r
    c1a, c1b = c0 + shift_c, c1 + shift_c
    hh1 = g1["HHHH"][r1a:r1b, c1a:c1b]
    hv1 = g1["HVHV"][r1a:r1b, c1a:c1b]
    msk = (g0["mask"][r0w:r1w, c0:c1] != 0) & (g1["mask"][r1a:r1b, c1a:c1b] != 0)
    looks0 = float(np.nanmean(g0["numberOfLooks"][r0w:r1w, c0:c1][msk]))
    print("valid px:", int(msk.sum()), "| mean looks:", round(looks0, 2))

    with np.errstate(divide="ignore", invalid="ignore"):
        g_hh0 = 10.0 * np.log10(np.where(msk & (hh0 > 0), hh0, np.nan))
        g_hv0 = 10.0 * np.log10(np.where(msk & (hv0 > 0), hv0, np.nan))
        g_hh1 = 10.0 * np.log10(np.where(msk & (hh1 > 0), hh1, np.nan))
        g_hv1 = 10.0 * np.log10(np.where(msk & (hv1 > 0), hv1, np.nan))
        cpr0 = g_hv0 - g_hh0
        cpr1 = g_hv1 - g_hh1

    f = DOWNSAMPLE
    w_hh0, w_hh1 = block_mean_nan(g_hh0, f), block_mean_nan(g_hh1, f)
    w_cp0, w_cp1 = block_mean_nan(cpr0, f), block_mean_nan(cpr1, f)
    bg_hh0 = annulus_background(w_hh0, px * f)
    bg_hh1 = annulus_background(w_hh1, px * f)
    bg_cp0 = annulus_background(w_cp0, px * f)
    bg_cp1 = annulus_background(w_cp1, px * f)
    z_hh0, med_hh0, mad_hh0 = mad_z(w_hh0 - bg_hh0)
    z_hh1, med_hh1, mad_hh1 = mad_z(w_hh1 - bg_hh1)
    z_cp0, med_cp0, mad_cp0 = mad_z(w_cp0 - bg_cp0)
    z_cp1, med_cp1, mad_cp1 = mad_z(w_cp1 - bg_cp1)
    dz_hh = z_hh1 - z_hh0
    dz_cp = z_cp1 - z_cp0
    z_struct = dz_cp + 0.5 * dz_hh
    z_struct_s, med_s, mad_s = mad_z(z_struct)  # real-look adaptation
    print(f"diff-field robust stats: median {med_s:.3f} Z, MAD {mad_s:.3f} Z")

    flag = np.isfinite(z_struct_s) & (z_struct_s > Z_FLAG)
    lab, nlab = ndimage.label(flag)
    snr_zone = np.isfinite(w_hh0) & np.isfinite(w_hh1) & \
        (w_hh0 > SNR_FLOOR_DB) & (w_hh1 > SNR_FLOOR_DB)
    px_area = (px * f) ** 2

    clusters, regime_patches = [], []
    lowsnr_count = 0
    lowsnr_area = 0.0
    for ci in range(1, nlab + 1):
        sel = lab == ci
        n = int(sel.sum())
        area = n * px_area
        if area < MIN_CLUSTER_AREA_M2:
            continue
        rows_i, cols_i = np.where(sel)
        cr, cc = float(rows_i.mean()), float(cols_i.mean())
        lon, lat = tr.transform(float(xc[c0 + int(cc * f)]), float(yc[r0w + int(cr * f)]))
        xk = (float(xc[c0 + int(cc * f)]) - float(xc[c0])) / 1000.0
        yk = (float(yc[r0w + int(cr * f)]) - float(yc[r0w])) / 1000.0
        entry = {
            "id": ci, "area_m2": round(area, 1), "pixels_100m": n,
            "lat": round(lat, 5), "lon": round(lon, 5),
            "x_km": round(xk, 3), "y_km": round(yk, 3),
            "mean_dHH_dB": round(float(np.nanmean(dz_hh[sel])), 3),
            "mean_dCPR_dB": round(float(np.nanmean(dz_cp[sel])), 3),
            "mean_Zstruct_std": round(float(np.nanmean(z_struct_s[sel])), 2),
        }
        if not bool(snr_zone[int(cr), int(cc)]):
            lowsnr_count += 1
            lowsnr_area += area
        elif area > DISCRETE_MAX_M2:
            regime_patches.append(entry)
        else:
            clusters.append(entry)
    clusters.sort(key=lambda d: -d["mean_Zstruct_std"])
    regime_patches.sort(key=lambda d: -d["area_m2"])
    print(f"discrete candidates: {len(clusters)} | regime patches: {len(regime_patches)} | low-SNR excluded: {lowsnr_count}")

    stats = {
        "source": "REAL NASA-ISRO NISAR L2 GCOV (ASF distribution, CMR C3622241360-ASF)",
        "region": a.region or "UNVERIFIED — run geo_proof.py", "band": a.band,
        "t0": {"granuleId": i0["granuleId"], "utc": i0["zeroDopplerStartTime"]},
        "t1": {"granuleId": i1["granuleId"], "utc": i1["zeroDopplerStartTime"]},
        "crid": i0["compositeReleaseId"],
        "revisitDays": round(
            (datetime.fromisoformat(i1["zeroDopplerStartTime"].split(".")[0])
             - datetime.fromisoformat(i0["zeroDopplerStartTime"].split(".")[0])).total_seconds() / 86400.0, 2),
        "jointObservation": bool(i0["isJointObservation"]),
        "grid": {"rows": int(r1w - r0w), "cols": int(c1 - c0), "pixelM": px, "epsg": epsg},
        "validPixels": int(msk.sum()),
        "meanNumberOfLooks": round(looks0, 2),
        "robustStats": {
            "t0_hh_resid_median_dB": round(med_hh0, 4), "t0_hh_mad_dB": round(mad_hh0, 4),
            "t1_hh_resid_median_dB": round(med_hh1, 4), "t1_hh_mad_dB": round(mad_hh1, 4),
            "t0_cpr_resid_median_dB": round(med_cp0, 4), "t0_cpr_mad_dB": round(mad_cp0, 4),
            "t1_cpr_resid_median_dB": round(med_cp1, 4), "t1_cpr_mad_dB": round(mad_cp1, 4),
        },
        "physics": {
            "zStruct": "dZ_CPR + 0.5*dZ_HH, re-standardized by the difference field's own MAD (real-look adaptation)",
            "diffFieldMedianZ": round(med_s, 4), "diffFieldMadZ": round(mad_s, 4),
            "annulus_m": [RING_INNER_M, RING_OUTER_M], "zFlag": Z_FLAG,
            "minClusterArea_m2": MIN_CLUSTER_AREA_M2,
        },
        "flaggedClusters": clusters,
        "flaggedCount": len(clusters),
        "flaggedAreaTotal_m2": round(sum(c["area_m2"] for c in clusters), 1),
        "regimeSeparation": {
            "median_dCPR_dB": round(float(np.nanmedian(dz_cp)), 3),
            "median_dHH_dB": round(float(np.nanmedian(dz_hh)), 3),
            "broadPatchCount": len(regime_patches),
            "broadPatchAreaTotal_m2": round(sum(p["area_m2"] for p in regime_patches), 1),
            "lowSnrFlagCount": lowsnr_count,
            "lowSnrFlagArea_m2": round(lowsnr_area, 1),
            "snrFloorDb": SNR_FLOOR_DB, "discreteMax_m2": DISCRETE_MAX_M2,
            "interpretation": "broad regional CPR patches = surface-state shift "
                             "between epochs; discrete small-area candidates are "
                             "tip-and-cue targets",
        },
    }
    sj = os.path.join(a.outdir, f"{a.prefix}_stats.json")
    with open(sj, "w") as fh:
        json.dump(stats, fh, indent=1)
    print("saved", sj)

    x_km = (xc[c0:c1] - xc[c0]) / 1000.0
    y_km = (yc[r0w:r1w] - yc[r0w]) / 1000.0
    extent = [float(x_km[0]), float(x_km[-1]), float(y_km[-1]), float(y_km[0])]
    fig, axes = plt.subplots(1, 3, figsize=(16, 5.6), constrained_layout=True)
    v0 = np.nanpercentile(g_hh0, [2, 98])
    im0 = axes[0].imshow(g_hh0, cmap="inferno", extent=extent, vmin=v0[0], vmax=v0[1])
    axes[0].set_title(f"REAL T0 $\\gamma_{{HH}}$ [dB]\n{i0['granuleId'][18:58]}…", fontsize=9)
    im1 = axes[1].imshow(g_hh1, cmap="inferno", extent=extent, vmin=v0[0], vmax=v0[1])
    axes[1].set_title(f"REAL T1 $\\gamma_{{HH}}$ [dB]\n{i1['granuleId'][18:58]}…", fontsize=9)
    vmax = max(4.0, float(np.nanpercentile(np.abs(z_struct_s), 99)))
    im2 = axes[2].imshow(z_struct_s, cmap="RdBu_r", extent=extent, vmin=-vmax, vmax=vmax)
    gx, gy = np.meshgrid(np.linspace(extent[0], extent[1], z_struct_s.shape[1]),
                         np.linspace(extent[3], extent[2], z_struct_s.shape[0]))
    discrete_mask = np.isin(lab, [c["id"] for c in clusters]) if clusters else np.zeros_like(flag)
    axes[2].contour(gx, gy, np.where(np.isfinite(z_struct_s) & discrete_mask, 1.0, np.nan),
                    levels=[0.5], colors="lime", linewidths=0.9)
    # visible marker overlay: 100 m clusters are sub-pixel at full-strip scale,
    # so thin contours alone are invisible (audit P0). Draw lime square
    # markers at every discrete candidate centroid so they read at any scale.
    if clusters:
        axes[2].scatter([c["x_km"] for c in clusters], [c["y_km"] for c in clusters],
                        s=14, facecolors="none", edgecolors="lime",
                        linewidths=1.0, zorder=5)
    axes[2].set_title("REAL $\\Delta Z_{struct}$ — discrete candidates (lime)\n"
                      f"SNR zone, {MIN_CLUSTER_AREA_M2:.0f}–{DISCRETE_MAX_M2:.0f} m², Z>{Z_FLAG}", fontsize=9)
    for ax, im in zip(axes, (im0, im1, im2)):
        ax.set_xlabel("E-W [km]"); ax.set_ylabel("N-S [km]")
        fig.colorbar(im, ax=ax, shrink=0.85)
    fig.suptitle(
        f"AEGIS-SAR on REAL NISAR L-band GCOV — {a.region or "UNVERIFIED"} · pair {a.prefix} · "
        f"CRID {i0['compositeReleaseId']} · joint-observation strip", fontsize=10)
    p_png = os.path.join(a.outdir, f"{a.prefix}_maps.png")
    fig.savefig(p_png, dpi=110)
    plt.close(fig)
    print("saved", p_png)

    f0.close(); f1.close()
    if not a.keep_h5:
        os.remove(a.t0); os.remove(a.t1)
        print("removed H5 inputs (disk budget)")


if __name__ == "__main__":
    main()
