#!/usr/bin/env python3
"""v7 — re-apply the nc_thar_dunes supersede (sandbox recycle restored the
old staged bundle). Moves staged/nc_thar_dunes* to superseded/, deletes its
candidates/vision artifacts + published drapes/panels, then the watchlist
rebuild (v7_watchlist.py) is re-run by the caller."""
import glob
import json
import os
import shutil

V6 = "/home/z/my-project/v6cache"
STG = f"{V6}/staged"
SUP = f"{V6}/superseded"
CAND = "/home/z/my-project/aegis-push/data/real/v6/candidates"
VIS = "/home/z/my-project/aegis-push/data/real/v6/vision"
PUB = "/home/z/my-project/aegis-v5/web/public/data"

os.makedirs(SUP, exist_ok=True)
moved = 0
for p in glob.glob(f"{STG}/nc_thar_dunes_*"):
    dst = os.path.join(SUP, os.path.basename(p))
    if not os.path.exists(dst):
        shutil.move(p, dst)
    moved += 1
print(f"moved {moved} nc_thar_dunes staged files -> superseded/")

# identical-bundle sanity: staged copy must match thar_agri_expansion (sha256)
import hashlib
h = lambda f: hashlib.sha256(open(f, "rb").read()).hexdigest()
if os.path.exists(f"{SUP}/nc_thar_dunes_s1.npz") and os.path.exists(f"{STG}/thar_agri_expansion_s1.npz"):
    same = h(f"{SUP}/nc_thar_dunes_s1.npz") == h(f"{STG}/thar_agri_expansion_s1.npz")
    print("byte-identical to thar_agri_expansion:", same)
    assert same, "superseded bundle differs from thar_agri_expansion — investigate!"

for d in (CAND, VIS):
    p = f"{d}/nc_thar_dunes.json"
    if os.path.exists(p):
        os.remove(p)
        print("removed", p)
for d in (f"{PUB}/drapes/nc_thar_dunes", f"{PUB}/panels",):
    for p in glob.glob(f"{PUB}/panels/nc_thar_dunes_f*"):
        shutil.rmtree(p, ignore_errors=True)
        print("removed", p)
shutil.rmtree(f"{PUB}/drapes/nc_thar_dunes", ignore_errors=True)
print("cleaned published nc_thar_dunes artifacts")

# drop it from the current watchlist immediately (v7_watchlist re-run follows)
WL = "/home/z/my-project/aegis-push/data/real/v6/aoi_watchlist.json"
wl = json.load(open(WL))
before = len(wl["aois"])
wl["aois"] = [a for a in wl["aois"] if a["id"] != "nc_thar_dunes"]
json.dump(wl, open(WL, "w"), indent=1)
print(f"watchlist: {before} -> {len(wl['aois'])} AOIs (nc_thar_dunes removed)")
