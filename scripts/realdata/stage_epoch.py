#!/usr/bin/env python3
"""Stage ONE full-frame NISAR GCOV epoch into a compact feature grid (npz).

Full-frame products run 4.4-7 GiB and two cannot share the sandbox disk at
once, so the pair math runs on STAGED block grids: this script downloads one
granule (via fetch_granule.py — Bearer flow + size/magic verification), then
streams it in row chunks to produce:

  hh_blk, hv_blk, cpr_blk : block-mean gamma0 dB grids (block = 10x20m = 200 m)
  valid_blk               : fraction of valid pixels per block
  looks_blk               : mean numberOfLooks per block
  acquired_rows           : (first, last) acquired full-res row
  xc, yc, px, epsg        : georeferencing (full-res arrays)
  ident                   : granuleId, crid, orbit, track, start time, ...

Row chunking: read 2500 rows x acquired cols per chunk, convert to dB, block
sum. Peak memory ~120 MB. The H5 is DELETED after staging unless --keep-h5.

Physics notes: block fields are DETERMINISTIC transformations of the H5
pixels (same block_mean_nan, same constants as process_pair.py); the pair
math (annulus -> MAD Z -> difference field) is applied LATER on the window
intersection by pair_from_staged.py — identical sequence, staged input.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import process_pair as pp

REPO = "/home/z/my-project/aegis-push"

CHUNK_ROWS = 2500
CHUNK_COLS = 4000


CORRIDOR_KM_GATE = 25.0


def corridor_gate(epsg: int, xc0: float, yc0: float, corners_m: list) -> float:
    """Min distance (km) of strip corners to the India boundary (cKDTree)."""
    import json as _json
    import numpy as _np
    from pyproj import Transformer as _T
    from scipy.spatial import cKDTree as _KT
    gj = _json.load(open(f"{REPO}/data/real/audit/ind_adm0.geojson"))
    geom = gj["features"][0]["geometry"]
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]]
    bv = _np.vstack([_np.array(p[0]) for p in polys])
    tr = _T.from_crs(4326, epsg, always_xy=True)
    bx, by = tr.transform(bv[:, 0], bv[:, 1])
    tree = _KT(_np.column_stack([bx, by]))
    dmin = min(tree.query([cx, cy])[0] for cx, cy in corners_m)
    return float(dmin) / 1000.0


def stage(h5_path: str, out_npz: str) -> dict:
    f = pp.open_h5(h5_path)
    ident = pp.ident_block(f)
    g = f[pp.FREQ]
    xc = g["xCoordinates"][:]
    yc = g["yCoordinates"][:]
    px = float(g["xCoordinateSpacing"][()])
    epsg = int(g["projection"][()])
    ny, nx = g["HHHH"].shape
    print(f"{ident['granuleId'][:60]}… | grid {ny}x{nx} px {px}m epsg {epsg}")
    # EARLY CORRIDOR GATE (before the heavy staging pass): strip corners vs
    # the real India boundary — out-of-corridor strips abort here so the
    # disk budget is not spent on frames Gate-6 will reject anyway.
    _corners = [(float(xc[0]), float(yc[-1])), (float(xc[-1]), float(yc[-1])),
                (float(xc[0]), float(yc[0])), (float(xc[-1]), float(yc[0]))]
    _dmin = corridor_gate(epsg, float(xc[0]), float(yc[0]), _corners)
    print(f"corridor gate: strip corners min distance to India boundary = {_dmin:.1f} km")
    if _dmin > CORRIDOR_KM_GATE:
        f.close()
        raise SystemExit(f"STRIP_OUT_OF_CORRIDOR ({_dmin:.1f} km > {CORRIDOR_KM_GATE} km) — staging aborted honestly")

    # acquired rows via strided probe (local file, cheap)
    step = 16
    live = (g["HHHH"][::step, ::step] > 0)
    rows_live = live.any(axis=1).nonzero()[0] * step
    cols_live = live.any(axis=0).nonzero()[0] * step
    if len(rows_live) == 0:
        raise SystemExit("no acquired rows")
    r_first, r_last = int(rows_live.min()), int(rows_live.min()) + 1
    # contiguous acquired band: use min/max of live rows (lead-in/out trim)
    r_first, r_last = int(rows_live.min()), int(rows_live.max()) + 1
    c_first, c_last = int(cols_live.min()), int(cols_live.max()) + 1
    print(f"acquired rows {r_first}..{r_last}, cols {c_first}..{c_last}")

    f_blk = pp.DOWNSAMPLE
    nb_r = (r_last - r_first + f_blk - 1) // f_blk
    nb_c = (c_last - c_first + f_blk - 1) // f_blk
    hh_blk = np.full((nb_r, nb_c), np.nan, dtype=np.float32)
    hv_blk = np.full((nb_r, nb_c), np.nan, dtype=np.float32)
    valid_blk = np.zeros((nb_r, nb_c), dtype=np.float32)
    looks_blk = np.full((nb_r, nb_c), np.nan, dtype=np.float32)

    for r0 in range(r_first, r_last, CHUNK_ROWS):
        r1 = min(r0 + CHUNK_ROWS, r_last)
        # column slabs keep the chunk footprint bounded on wide frames
        for cA in range(c_first, c_last, CHUNK_COLS):
            cB = min(cA + CHUNK_COLS, c_last)
            hh = g["HHHH"][r0:r1, cA:cB]
            hv = g["HVHV"][r0:r1, cA:cB]
            mk = (g["mask"][r0:r1, cA:cB] != 0) & (hh > 0) & (hv > 0)
            lk = g["numberOfLooks"][r0:r1, cA:cB]
            with np.errstate(divide="ignore", invalid="ignore"):
                g_hh = 10.0 * np.log10(np.where(mk, hh, np.nan))
                g_hv = 10.0 * np.log10(np.where(mk, hv, np.nan))
            cpr = g_hv - g_hh
            # block sums for this chunk (aligned to global block index)
            br0 = (r0 - r_first) // f_blk
            bc0 = (cA - c_first) // f_blk
            span = r1 - r0
            pad_r = (-span) % f_blk
            if pad_r:
                g_hh = np.pad(g_hh, ((0, pad_r), (0, 0)), constant_values=np.nan)
                g_hv = np.pad(g_hv, ((0, pad_r), (0, 0)), constant_values=np.nan)
                cpr = np.pad(cpr, ((0, pad_r), (0, 0)), constant_values=np.nan)
                mk = np.pad(mk, ((0, pad_r), (0, 0)), constant_values=False)
                lk = np.pad(lk, ((0, pad_r), (0, 0)), constant_values=np.nan)
            n_r = (span + pad_r) // f_blk
            span_c = cB - cA
            pad_c = (-span_c) % f_blk
            if pad_c:
                g_hh = np.pad(g_hh, ((0, 0), (0, pad_c)), constant_values=np.nan)
                g_hv = np.pad(g_hv, ((0, 0), (0, pad_c)), constant_values=np.nan)
                cpr = np.pad(cpr, ((0, 0), (0, pad_c)), constant_values=np.nan)
                mk = np.pad(mk, ((0, 0), (0, pad_c)), constant_values=False)
                lk = np.pad(lk, ((0, 0), (0, pad_c)), constant_values=np.nan)
            n_c = (span_c + pad_c) // f_blk
            hh_blk[br0:br0 + n_r, bc0:bc0 + n_c] = pp.block_mean_nan(g_hh, f_blk)
            hv_blk[br0:br0 + n_r, bc0:bc0 + n_c] = pp.block_mean_nan(g_hv, f_blk)
            valid_blk[br0:br0 + n_r, bc0:bc0 + n_c] = pp.block_mean_nan(mk.astype(np.float32), f_blk)
            looks_blk[br0:br0 + n_r, bc0:bc0 + n_c] = pp.block_mean_nan(lk.astype(np.float32), f_blk)
        print(f"  rows {r0}..{r1} staged", flush=True)

    looks_mean = float(np.nanmean(looks_blk[valid_blk > 0.5])) if (valid_blk > 0.5).any() else None
    np.savez_compressed(
        out_npz, hh_blk=hh_blk, hv_blk=hv_blk, valid_blk=valid_blk,
        looks_blk=looks_blk, xc=np.asarray([float(xc[0]), float(xc[-1]), float(len(xc))]),
        yc=np.asarray([float(yc[0]), float(yc[-1]), float(len(yc))]),
        px=px, epsg=epsg, r_first=r_first, c_first=c_first, f_blk=f_blk,
    )
    f.close()
    meta = {
        "granuleId": ident["granuleId"], "crid": ident["compositeReleaseId"],
        "orbitPassDirection": ident["orbitPassDirection"],
        "trackNumber": int(ident["trackNumber"]),
        "zeroDopplerStartTime": ident["zeroDopplerStartTime"],
        "grid": {"rows": int(ny), "cols": int(nx), "px": float(px), "epsg": int(epsg)},
        "acquired": {"r_first": int(r_first), "r_last": int(r_last),
                     "c_first": int(c_first), "c_last": int(c_last)},
        "meanLooksStrip": round(looks_mean, 3) if looks_mean else None,
        "bytes": int(os.path.getsize(h5_path)),
        "npz": out_npz,
    }
    with open(os.path.splitext(out_npz)[0] + "_meta.json", "w") as fh:
        json.dump(meta, fh, indent=1)
    return meta


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--granule-id", required=True)
    ap.add_argument("--h5", required=True, help="path for the downloaded H5")
    ap.add_argument("--out", required=True, help="output npz path")
    ap.add_argument("--keep-h5", action="store_true")
    a = ap.parse_args()

    reuse = False
    if os.path.exists(a.h5) and os.path.getsize(a.h5) > 1_000_000:
        with open(a.h5, "rb") as fh:
            reuse = fh.read(8) == pp.HDF_SIG
        if not reuse:
            os.remove(a.h5)  # preallocated/partial garbage — re-download
    if not reuse:
        repo = "/home/z/my-project/aegis-push"
        rc = subprocess.run([sys.executable, f"{repo}/scripts/realdata/fetch_granule_fast.py",
                             a.granule_id, a.h5])
        if rc.returncode != 0:
            raise SystemExit(f"fetch failed rc={rc.returncode}")
    meta = stage(a.h5, a.out)
    if not a.keep_h5 and os.path.exists(a.h5):
        os.remove(a.h5)
        print("H5 removed (disk budget)")
    print("STAGED:", json.dumps(meta, indent=1)[:800])


if __name__ == "__main__":
    main()
