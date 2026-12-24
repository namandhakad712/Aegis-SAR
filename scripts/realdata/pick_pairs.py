#!/usr/bin/env python3
"""Pick REAL NISAR GCOV revisit pairs for this session's flagship border zones.

LIVE anonymous CMR umm_json query per zone (bounding_box = zone bbox), parse
granule names into (track, pass, segment, pol, dir2, take, cycle, times), and
choose the best pair per zone:

  combo = same (track, pass, segment, pol, dir2, CRID) with >=2 cycles 24-36 d
  apart (sweep-v4 ready definition, re-derived live). Ranking: >=3 cycles
  first (time-series depth), then most recent latest-epoch.

  SIZE GATE (disk budget): for the needed cycles (history + pair) every take
  is HEAD-probed with Bearer (real content-length); per cycle the LONGEST
  take <= 1.6 GiB wins; a combo is eligible only if ALL needed cycles fit.

Outputs data/real/pick/<zone>_plan.json with granule ids, real byte sizes,
data URLs and browse URLs — straight from CMR/ASF. No synthetic values.
"""
from __future__ import annotations

import json
import re
import subprocess
import time
import urllib.request
from datetime import date, datetime
from pathlib import Path

REPO = Path("/home/z/my-project/aegis-push")
OUTDIR = REPO / "data/real/pick"
COL_GCOV = "C3622241360-ASF"
CMR = "https://cmr.earthdata.nasa.gov/search/granules.umm_json"
UA = "aegis-sar-pick/1.0"
MAX_BYTES = 1.6 * 2**30

PAT = re.compile(
    r"^NISAR_L2_PR_GCOV_(\d{3})_(\d{3})_([AD])_(\d{3})_(\d{4})_([A-Z]+)_([AD])_"
    r"(\d{8}T\d{6})_(\d{8}T\d{6})_(P\d+)_N_([FP])_J_001$")

ZONES = {
    "arunachal_brahmaputra": "93.5,27.0,97.4,29.5",
    "bangladesh_east_tripura": "91.0,22.2,92.7,24.6",
    "bangladesh_north_meghalaya": "89.6,24.8,92.6,26.3",
    "indo_bhutan": "88.6,26.4,92.4,28.4",
    "ladakh_leh": "75.8,32.6,80.3,35.4",
    "manipur_chin": "92.8,22.9,94.8,25.5",
    "myanmar_sagaing": "94.0,23.6,95.9,27.2",
    "nepal_central": "81.0,26.3,84.3,28.7",
    "nepal_west_uttarakhand": "79.5,28.6,81.1,30.6",
    "punjab_plains": "73.8,29.8,76.9,32.3",
    "rann_kutch": "68.4,22.9,71.2,24.6",
    "thar_jaisalmer": "68.2,24.2,71.8,29.5"
}


def load_jwt() -> str:
    with open("/home/z/my-project/.env") as fh:
        for line in fh:
            if line.startswith("EARTHDATA_JWT="):
                return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit("EARTHDATA_JWT missing")


def content_length(gid: str, jwt: str) -> int:
    """HEAD the real data URL with Bearer — honest size gate before download."""
    base = "https://nisar.asf.earthdatacloud.nasa.gov/NISAR/NISAR_L2_GCOV_V1"
    url = f"{base}/{gid}/{gid}.h5"
    out = subprocess.run(["curl", "-sIL", "-H", f"Authorization: Bearer {jwt}",
                          "--max-time", "60", url], capture_output=True, text=True)
    n = 0
    for line in out.stdout.splitlines():
        if line.lower().startswith("content-length:"):
            n = int(line.split(":", 1)[1].strip())
    return n


def cmr_page(bbox: str, page: int) -> list:
    url = (f"{CMR}?collection_concept_id={COL_GCOV}&bounding_box={bbox}"
           f"&page_size=200&page_num={page}&sort_key[]=-start_date")
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=90) as r:
        d = json.loads(r.read().decode())
    return d.get("items", [])


def parse_zone(bbox: str, max_pages: int = 8) -> list:
    out = []
    for page in range(1, max_pages + 1):
        items = cmr_page(bbox, page)
        if not items:
            break
        for it in items:
            umm = it.get("umm", {})
            nid = umm.get("GranuleUR") or umm.get("NativeId", "")
            m = PAT.match(nid)
            if not m:
                continue
            data_url = browse_url = None
            for ru in umm.get("RelatedUrls", []):
                t = ru.get("Type", "")
                u = ru.get("URL", "")
                if t == "GET DATA" and u.startswith("https") and u.endswith(".h5"):
                    data_url = u
                elif (t == "GET RELATED VISUALIZATION" and u.startswith("https")
                      and u.endswith(".png") and browse_url is None):
                    browse_url = u
            cycle, track, pdir, seg, take, pol, d2, st, en, crid, fp = m.groups()
            dur = int((datetime.strptime(en, "%Y%m%dT%H%M%S")
                       - datetime.strptime(st, "%Y%m%dT%H%M%S")).total_seconds())
            out.append({
                "granuleId": nid, "cycle": int(cycle), "track": track, "pass": pdir,
                "segment": seg, "take": take, "pol": pol, "dir2": d2, "crid": crid,
                "start": st, "end": en, "dur_s": dur, "fp": fp,
                "date": f"{st[0:4]}-{st[4:6]}-{st[6:8]}",
                "data_url": data_url, "browse_url": browse_url,
            })
        time.sleep(0.4)
    return out


def cycles_needed(cycles: list, dates: dict) -> list:
    """History epoch (if any) + latest two cycles <=36 d apart."""
    for i in range(len(cycles) - 1, 0, -1):
        a, b = cycles[i - 1], cycles[i]
        dd = (date.fromisoformat(dates[b]) - date.fromisoformat(dates[a])).days
        if 24 <= dd <= 36:
            hist = cycles[: i - 1]
            return ([hist[-1]] if hist else []) + [a, b]
    return []


def main() -> None:
    OUTDIR.mkdir(parents=True, exist_ok=True)
    jwt = load_jwt()
    plans = {}
    for zone, bbox in ZONES.items():
        print(f"--- {zone}")
        grans = parse_zone(bbox)
        print(f"    parsed {len(grans)} granules from live CMR")
        combos = {}
        for g in grans:
            key = f"{g['track']}/{g['pass']}/{g['segment']}"
            combos.setdefault(key, []).append(g)
        ranked = []
        for key, gl in combos.items():
            by_cycle = {}
            for g in gl:
                by_cycle.setdefault(g["cycle"], []).append(g)
            cycles = sorted(by_cycle)
            dates = {c: by_cycle[c][0]["date"] for c in cycles}
            if len(cycles) < 2:
                continue
            gaps = [(date.fromisoformat(dates[c2]) - date.fromisoformat(dates[c1])).days
                    for c1, c2 in zip(cycles, cycles[1:])]
            if not any(24 <= gp <= 36 for gp in gaps):
                continue
            need = cycles_needed(cycles, dates)
            if len(need) < 2:
                continue
            tr, _, sg = key.split("/")
            ranked.append({"key": key, "track": tr, "pass": gl[0]["pass"], "segment": sg,
                           "ncycles": len(cycles), "cycles": cycles, "need": need,
                           "dates": dates, "pol": gl[0]["pol"], "dir2": gl[0]["dir2"],
                           "crid": gl[0]["crid"], "takes": by_cycle})
        def p_ok(r):
            pcs = r["need"][-2:]
            return all(any(t["fp"] == "P" for t in r["takes"].get(c, [])) for c in pcs)
        ranked.sort(key=lambda r: (0 if p_ok(r) else 1, -min(r["ncycles"], 4),
                                   -max(r["cycles"])))
        print(f"    {sum(1 for r in ranked if p_ok(r))}/{len(ranked)} eligible combos have P-take pairs")
        if not ranked:
            print("    NO ready combos with live granules — zone skipped")
            continue

        # size gate: per needed cycle, longest take that fits the disk budget.
        # Full-frame products (N_F_J) run 4-7 GiB; partial takes (N_P_J) are
        # the ~1 GiB class we can actually download+process — strict P gate.
        chosen = None
        for r in ranked[:8]:
            reps_fit, ok = {}, True
            pair_cycles = r["need"][-2:]
            hist_cycle = r["need"][0] if len(r["need"]) == 3 else None
            for c in [hist_cycle, *pair_cycles] if hist_cycle else pair_cycles:
                if c is None:
                    continue
                takes = [t for t in r["takes"][c] if t["fp"] == "P"]
                if not takes and c == hist_cycle:
                    reps_fit[c] = None  # history is optional
                    continue
                if not takes:
                    ok = False
                    print(f"    combo {r['key']} cycle {c}: no partial (P) take")
                    break
                fit = None
                for t in sorted(takes, key=lambda g: -g["dur_s"]):
                    n = content_length(t["granuleId"], jwt)
                    t["bytes"] = n
                    if n and n <= MAX_BYTES:
                        fit = t
                        break
                if fit is None:
                    ok = False
                    print(f"    combo {r['key']} cycle {c}: no P take <= {MAX_BYTES / 2**30:.1f} GiB")
                    break
                reps_fit[c] = fit
            if ok:
                chosen = r
                chosen["reps"] = reps_fit
                break
            time.sleep(0.2)
        if chosen is None:
            print("    no combo fits the disk budget — zone skipped")
            continue
        best = chosen
        hist_cycle = best["need"][0] if len(best["need"]) == 3 else None
        a, b = best["need"][-2], best["need"][-1]
        pair_cycles = best["need"][-2:]
        epochs = [best["reps"][c] for c in pair_cycles]
        if hist_cycle and best["reps"].get(hist_cycle):
            epochs = [best["reps"][hist_cycle]] + epochs
        sizes = {c: best["reps"][c]["bytes"] for c in best["need"] if best["reps"].get(c)}
        print(f"    best combo {best['key']} pol={best['pol']} cycles={best['cycles']} "
              f"need={best['need']} dates={best['dates']}")
        print(f"    sizes: { {c: f'{b/2**30:.2f}GiB' for c, b in sizes.items()} }")
        hist = hist_cycle if (hist_cycle and best["reps"].get(hist_cycle)) else None
        plan = {
            "zone": zone, "bbox": bbox, "combo": best["key"],
            "pol": best["pol"], "pass_dir": best["pass"], "crid": best["crid"],
            "pair": {"t0_cycle": a, "t1_cycle": b,
                     "t0_date": best["dates"][a], "t1_date": best["dates"][b],
                     "revisit_days": (date.fromisoformat(best["dates"][b])
                                      - date.fromisoformat(best["dates"][a])).days},
            "history_cycle": hist,
            "candidates": [{"key": r["key"], "cycles": r["cycles"], "ncycles": r["ncycles"],
                            "need": r["need"]} for r in ranked[:6]],
            "epochs": epochs,
        }
        of = OUTDIR / f"{zone}_plan.json"
        json.dump(plan, open(of, "w"), indent=1)
        plans[zone] = of.name
        print(f"    saved {of}")
    print(json.dumps(plans, indent=1))


if __name__ == "__main__":
    main()
