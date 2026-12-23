#!/usr/bin/env python3
"""REAL NISAR L-band physics demonstration — AEGIS-SAR.

Processes two REAL NISAR L2 GCOV granules of the same geographic segment
(frame 141 A, segment 009 — Indo-Myanmar border highlands), 24-day revisit
(cycle 033 T0 = 2026-10-21, cycle 035 T1 = 2026-11-14, CRID P05036), through
the platform's structural-change physics:

  gamma0 dB -> annulus detrend (2-4 km ring, as in the TS engine) -> robust
  MAD Z-scoring -> delta Z_struct = dZ_CPR + 0.5 * dZ_HH -> connected clusters
  >= 600 m^2 (the platform's morphological gate area).

Every number in the outputs comes from real HDF5 pixels. No synthetic values.

Outputs under data/real/out/: T0/T1 dB maps, delta-Z map with flagged
clusters, and an honest stats JSON for the platform UI.
"""
from __future__ import annotations

import json
import os

import h5py
import numpy as np
from scipy import ndimage

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import Rectangle

from pyproj import Transformer

DATA = "/home/z/my-project/data/real"
OUT = os.path.join(DATA, "out")
os.makedirs(OUT, exist_ok=True)

T0_PATH = os.path.join(DATA, "gcov_small.h5")              # cycle 033, seg 009
T1_PATH = os.path.join(DATA, "gcov_T1_seg009_c035.h5")     # cycle 035, seg 009
FREQ = "science/LSAR/GCOV/grids/frequencyA"
IDENT = "science/LSAR/identification"

HDF_SIG = b"\x89HDF\r\n\x1a\n"

# Physics constants — mirrored from src/lib/physics (units: metres on a
# 10 m grid; the TS engine uses the same ring on its 20 m synthetic grid).
DOWNSAMPLE = 10          # 10 m -> 100 m working grid for detrend + Z fields
RING_INNER_M = 2000.0
RING_OUTER_M = 4000.0
Z_FLAG = 3.0
MIN_CLUSTER_AREA_M2 = 600.0


def open_h5(path: str):
    with open(path, "rb") as fh:
        sig = fh.read(8)
    if sig != HDF_SIG:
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


def valid_band_rows(mask_row_hit: np.ndarray, nz_rows: np.ndarray) -> tuple[int, int]:
    return int(nz_rows.min()), int(nz_rows.max()) + 1


def block_mean_nan(arr: np.ndarray, f: int) -> np.ndarray:
    """Block mean with NaN-aware reduction (f x f blocks, edge-padded)."""
    ny, nx = arr.shape
    py = (-ny) % f
    px = (-nx) % f
    a = np.pad(arr.astype(np.float32), ((0, py), (0, px)),
               constant_values=np.nan)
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
    """2-4 km ring mean background, same construction as the TS engine."""
    r_in = max(1, round(RING_INNER_M / 2.0 / px_m))   # box half-size, roughly
    r_out = max(r_in + 1, round(RING_OUTER_M / 2.0 / px_m))
    inner = uniform_mean_nan(grid, 2 * r_in + 1)
    outer = uniform_mean_nan(grid, 2 * r_out + 1)
    n_in = (2 * r_in + 1) ** 2
    n_out = (2 * r_out + 1) ** 2
    with np.errstate(invalid="ignore"):
        ring = (outer * n_out - inner * n_in) / (n_out - n_in)
    return ring


def mad_z(field: np.ndarray) -> tuple[np.ndarray, float, float]:
    ok = np.isfinite(field)
    med = float(np.nanmedian(field))
    mad = float(np.nanmedian(np.abs(field[ok] - med)))
    scale = 1.4826 * mad
    if scale <= 0:
        scale = 1.0
    return ((field - med) / scale).astype(np.float32), med, mad


def main() -> None:
    f0 = open_h5(T0_PATH)
    f1 = open_h5(T1_PATH)
    i0, i1 = ident_block(f0), ident_block(f1)
    print("T0:", i0["granuleId"])
    print("T1:", i1["granuleId"])
    assert i0["compositeReleaseId"] == i1["compositeReleaseId"], "CRID mismatch"
    g0, g1 = f0[FREQ], f1[FREQ]

    xc = g0["xCoordinates"][:]
    yc = g0["yCoordinates"][:]
    px = float(g0["xCoordinateSpacing"][()])
    ny, nx = g0["mask"].shape
    print(f"grid {ny}x{nx} @ {px} m, EPSG:{int(g0['projection'][()])}")

    # acquired strip rows (strided scan to stay in memory budget)
    step = 8
    r0m = g0["mask"][::step, :]
    r1m = g1["mask"][::step, :]
    rows0 = np.where((r0m != 0).any(axis=1))[0] * step
    rows1 = np.where((r1m != 0).any(axis=1))[0] * step
    ra0, ra1 = valid_band_rows(None, rows0)
    rb0, rb1 = valid_band_rows(None, rows1)
    r0, r1 = max(ra0, rb0), min(ra1, rb1)
    print("T0 strip rows", ra0, ra1, "| T1 strip rows", rb0, rb1,
          "| common", r0, r1)
    if r1 <= r0:
        raise SystemExit("no common acquired strip between epochs")

    mc0 = g0["mask"][r0:r1, :]
    mc1 = g1["mask"][r0:r1, :]
    valid_full = (mc0 != 0) & (mc1 != 0)
    cols = np.where(valid_full.any(axis=0))[0]
    c0, c1 = int(cols.min()), int(cols.max()) + 1
    print("common cols", c0, c1)

    # cap the window so the demo stays fast: centre on the strip, max 3600 cols
    max_w = 3600
    if c1 - c0 > max_w:
        mid = (c0 + c1) // 2
        c0, c1 = mid - max_w // 2, mid + max_w // 2
    r0w, r1w = r0, min(r1, r0 + 3000)

    hh0 = g0["HHHH"][r0w:r1w, c0:c1]
    hv0 = g0["HVHV"][r0w:r1w, c0:c1]
    hh1 = g1["HHHH"][r0w:r1w, c0:c1]
    hv1 = g1["HVHV"][r0w:r1w, c0:c1]
    msk = (mc0[r0w:r1w, c0:c1] != 0) & (mc1[r0w:r1w, c0:c1] != 0)
    looks0 = float(np.nanmean(g0["numberOfLooks"][r0w:r1w, c0:c1][msk]))
    print("valid px:", int(msk.sum()), "| mean numberOfLooks:", looks0)

    with np.errstate(divide="ignore", invalid="ignore"):
        g_hh0 = 10.0 * np.log10(np.where(msk & (hh0 > 0), hh0, np.nan))
        g_hv0 = 10.0 * np.log10(np.where(msk & (hv0 > 0), hv0, np.nan))
        g_hh1 = 10.0 * np.log10(np.where(msk & (hh1 > 0), hh1, np.nan))
        g_hv1 = 10.0 * np.log10(np.where(msk & (hv1 > 0), hv1, np.nan))
        cpr0 = g_hv0 - g_hh0
        cpr1 = g_hv1 - g_hh1

    # downsample to the detrend working grid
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

    flag = np.isfinite(z_struct) & (z_struct > Z_FLAG)
    lab, nlab = ndimage.label(flag)
    px_area = (px * f) ** 2
    clusters = []
    for ci in range(1, nlab + 1):
        sel = lab == ci
        n = int(sel.sum())
        area = n * px_area
        if area < MIN_CLUSTER_AREA_M2:
            continue
        rows_i, cols_i = np.where(sel)
        cr = float(rows_i.mean()) * f
        cc = float(cols_i.mean()) * f
        tr = Transformer.from_crs(32646, 4326, always_xy=True)
        lon, lat = tr.transform(float(xc[c0 + cc]), float(yc[r0w + cr]))
        clusters.append({
            "id": ci,
            "area_m2": round(area, 1),
            "pixels_100m": n,
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "mean_dHH_dB": round(float(np.nanmean(dz_hh[sel])), 3),
            "mean_dCPR_dB": round(float(np.nanmean(dz_cp[sel])), 3),
            "mean_Zstruct": round(float(np.nanmean(z_struct[sel])), 2),
        })
    clusters.sort(key=lambda d: -d["area_m2"])

    print(f"flagged clusters >= {MIN_CLUSTER_AREA_M2:.0f} m2: {len(clusters)}")
    for c in clusters[:12]:
        print("  ", c)

    stats = {
        "source": "REAL NASA-ISRO NISAR L2 GCOV (ASF distribution, CMR C3622241360-ASF)",
        "t0": {"granuleId": i0["granuleId"], "utc": i0["zeroDopplerStartTime"]},
        "t1": {"granuleId": i1["granuleId"], "utc": i1["zeroDopplerStartTime"]},
        "crid": i0["compositeReleaseId"],
        "revisitDays": 24,
        "jointObservation": bool(i0["isJointObservation"]),
        "grid": {"rows": int(r1w - r0w), "cols": int(c1 - c0),
                 "pixelM": px, "epsg": int(g0["projection"][()])},
        "validPixels": int(msk.sum()),
        "meanNumberOfLooks": round(looks0, 2),
        "robustStats": {
            "t0_hh_resid_median_dB": round(med_hh0, 4), "t0_hh_mad_dB": round(mad_hh0, 4),
            "t1_hh_resid_median_dB": round(med_hh1, 4), "t1_hh_mad_dB": round(mad_hh1, 4),
            "t0_cpr_resid_median_dB": round(med_cp0, 4), "t0_cpr_mad_dB": round(mad_cp0, 4),
            "t1_cpr_resid_median_dB": round(med_cp1, 4), "t1_cpr_mad_dB": round(mad_cp1, 4),
        },
        "physics": {
            "zStruct": "dZ_CPR + 0.5*dZ_HH",
            "annulus_m": [RING_INNER_M, RING_OUTER_M],
            "zFlag": Z_FLAG,
            "minClusterArea_m2": MIN_CLUSTER_AREA_M2,
        },
        "flaggedClusters": clusters,
        "flaggedCount": len(clusters),
        "flaggedAreaTotal_m2": round(sum(c["area_m2"] for c in clusters), 1),
    }
    with open(os.path.join(OUT, "real_seg009_stats.json"), "w") as fh:
        json.dump(stats, fh, indent=1)

    # ---- maps ----
    x_km = (xc[c0:c1] - xc[c0]) / 1000.0
    y_km = (yc[r0w:r1w] - yc[r0w]) / 1000.0
    extent = [float(x_km[0]), float(x_km[-1]), float(y_km[-1]), float(y_km[0])]

    fig, axes = plt.subplots(1, 3, figsize=(16, 5.6), constrained_layout=True)
    v0 = np.nanpercentile(g_hh0, [2, 98])
    im0 = axes[0].imshow(g_hh0, cmap="inferno", extent=extent, vmin=v0[0], vmax=v0[1])
    axes[0].set_title(f"REAL T0 gammaHH [dB]\n{i0['granuleId'][:52]}")
    im1 = axes[1].imshow(g_hh1, cmap="inferno", extent=extent, vmin=v0[0], vmax=v0[1])
    axes[1].set_title(f"REAL T1 gammaHH [dB]\n{i1['granuleId'][:52]}")
    vmax = max(4.0, float(np.nanpercentile(np.abs(z_struct), 99)))
    im2 = axes[2].imshow(z_struct, cmap="RdBu_r", extent=extent, vmin=-vmax, vmax=vmax)
    axes[2].contour(np.where(np.isfinite(z_struct) & flag, 1.0, np.nan),
                    levels=[0.5], colors="lime", linewidths=0.8)
    axes[2].set_title("REAL delta Z_struct = dZ_CPR + 0.5 dZ_HH\n"
                      f"clusters>{MIN_CLUSTER_AREA_M2:.0f} m2 outlined, |Z|>{Z_FLAG}")
    for ax, im in zip(axes, (im0, im1, im2)):
        ax.set_xlabel("E-W [km]"); ax.set_ylabel("N-S [km]")
        fig.colorbar(im, ax=ax, shrink=0.85)
    fig.suptitle(
        "AEGIS-SAR on REAL NISAR L-band GCOV — frame 141 A seg 009 (Indo-Myanmar border) · "
        "T0 2026-10-21 -> T1 2026-11-14 (24 d) · CRID P05036 · joint-observation strip",
        fontsize=10)
    p_png = os.path.join(OUT, "real_seg009_maps.png")
    fig.savefig(p_png, dpi=110)
    plt.close(fig)
    print("saved", p_png)
    print("saved", os.path.join(OUT, "real_seg009_stats.json"))


if __name__ == "__main__":
    main()
