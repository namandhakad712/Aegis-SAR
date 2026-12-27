#!/usr/bin/env python3
"""v8 mask fixer — repair the two staging defects before physics:
  1. GLO-30 slope failed everywhere (wrong S3 bucket in the v8 worker);
     re-read with the proven copernicus-dem-30m URL.
  2. WorldCover empty reads (0x0) on some AOIs; re-read + verify shape.
Rewrites masks/{aoi}_masks.npz in place with real rasters; honest failure
leaves NaN placeholders (gate treats them as absent)."""
import glob
import json

import numpy as np
from pyproj import Transformer

import rasterio

MASKS = "/home/z/my-project/v6cache/masks"
STG = "/home/z/my-project/v6cache/staged"
PX = 10.0


def read_geo(href, lon, lat, order=1):
    with rasterio.open(href) as ds:
        inv = ~ds.transform
        C, Rw = inv * (lon, lat)
        c0 = max(0, float(np.floor(C.min())) - 2)
        c1 = min(ds.width, float(np.ceil(C.max())) + 2)
        r0 = max(0, float(np.floor(Rw.min())) - 2)
        r1 = min(ds.height, float(np.ceil(Rw.max())) + 2)
        if c1 <= c0 or r1 <= r0:
            raise ValueError(f"window outside raster {href[-60:]}")
        w = rasterio.windows.Window(c0, r0, c1 - c0, r1 - r0)
        out_h = int(round((r1 - r0) * abs(ds.transform.e) / PX))
        out_w = int(round((c1 - c0) * abs(ds.transform.a) / PX))
        if out_h < 1 or out_w < 1:
            raise ValueError(f"degenerate out shape {out_h}x{out_w}")
        rs = rasterio.enums.Resampling.nearest if order == 0 else rasterio.enums.Resampling.bilinear
        arr = ds.read(1, window=w, out_shape=(out_h, out_w), resampling=rs)
        return arr.astype("float32")


def slope_deg(dem):
    gy, gx = np.gradient(dem, 30.0)
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def glo30_href(lon, lat):
    la = int(np.floor(lat)); lo = int(np.floor(lon))
    t = (f"{'N' if la >= 0 else 'S'}{abs(la):02d}_00_"
         f"{'E' if lo >= 0 else 'W'}{abs(lo):03d}_00")
    return ("https://copernicus-dem-30m.s3.amazonaws.com/"
            f"Copernicus_DSM_COG_10_{t}_DEM/Copernicus_DSM_COG_10_{t}_DEM.tif")


for mp in sorted(glob.glob(f"{MASKS}/*_masks.npz")):
    name = mp.split("/")[-1][: -len("_masks.npz")]
    meta = json.load(open(f"{STG}/{name}_meta.json"))
    rows, cols = meta["grid"]["rows"], meta["grid"]["cols"]
    epsg = meta["grid"]["epsg"]
    x0, y1 = meta["grid"]["x0"], meta["grid"]["y1"]
    gx = x0 + np.arange(cols) * PX
    gy = y1 - np.arange(rows) * PX
    TX, TY = np.meshgrid(gx, gy)
    inv_tr = Transformer.from_crs(f"EPSG:{epsg}", "EPSG:4326", always_xy=True)
    LON, LAT = inv_tr.transform(TX, TY)
    lon, lat = float(LON.mean()), float(LAT.mean())
    d = dict(np.load(mp, allow_pickle=True))
    wc, slope = d.get("worldcover"), d.get("slope")
    if wc is None or not isinstance(wc, np.ndarray) or wc.size != rows * cols:
        try:
            la = int(np.floor(lat)); lo = int(np.floor(lon))
            url = ("https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/"
                   f"ESA_WorldCover_10m_2021_v200_{'N' if la>=0 else 'S'}{abs(la)//3*3:02d}"
                   f"{'E' if lo>=0 else 'W'}{abs(lo)//3*3:03d}_Map.tif")
            wc = read_geo(url, LON, LAT, order=0).astype("int16")
            assert wc.shape == (rows, cols), f"wc shape {wc.shape}"
            print(f"{name}: WorldCover OK classes={sorted(np.unique(wc).tolist())[:8]}")
        except Exception as e:
            print(f"{name}: WorldCover FAIL {e!r} -> NaN")
            wc = np.full((rows, cols), np.nan, dtype="float32")
    if slope is None or not isinstance(slope, np.ndarray) or slope.size != rows * cols:
        try:
            dem = read_geo(glo30_href(lon, lat), LON, LAT)
            slope = slope_deg(dem)
            slope = np.asarray(np.nan_to_num(slope, nan=0.0), dtype="float32")
            if slope.shape != (rows, cols):
                from scipy.ndimage import zoom
                slope = zoom(slope, (rows / slope.shape[0], cols / slope.shape[1]), order=1)
                slope = np.asarray(slope, dtype="float32")[:rows, :cols]
            print(f"{name}: GLO-30 slope OK med={np.nanmedian(slope):.1f}deg")
        except Exception as e:
            print(f"{name}: GLO-30 FAIL {e!r} -> NaN")
            slope = np.full((rows, cols), np.nan, dtype="float32")
    np.savez_compressed(mp, worldcover=wc, slope=slope)
print("MASK FIX DONE")
