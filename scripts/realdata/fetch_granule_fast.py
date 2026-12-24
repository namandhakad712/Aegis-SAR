#!/usr/bin/env python3
"""Parallel-range granule fetcher: same verification contract as
fetch_granule.py (HEAD content-length + HDF5 magic + exact size match, delete
on any failure) but splits the file into N byte ranges fetched concurrently
via curl. CloudFront signed URLs accept Range requests; the single-stream
sandbox egress caps ~3.4 MB/s, N streams multiply throughput.

Usage: python3 fetch_granule_fast.py <GRANULE_ID> <out.h5> [--parts 16]
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

BASE = "https://nisar.asf.earthdatacloud.nasa.gov/NISAR/NISAR_L2_GCOV_V1"
HDF5_MAGIC = b"\x89HDF\r\n\x1a\n"
PAT_GID = re.compile(
    r"^NISAR_L2_PR_GCOV_\d{3}_\d{3}_[AD]_\d{3}_\d{4}_[A-Z]+_[AD]_"
    r"\d{8}T\d{6}_\d{8}T\d{6}_[A-Z0-9]+_N_[FP]_J_001$")


def load_jwt() -> str:
    for cand in ("/home/z/my-project/.env",):
        with open(cand) as fh:
            for line in fh:
                if line.startswith("EARTHDATA_JWT="):
                    return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit("EARTHDATA_JWT missing")


def curl_headers(jwt: str, url: str):
    out = subprocess.run(["curl", "-sIL", "-H", f"Authorization: Bearer {jwt}",
                          "--max-time", "60", url], capture_output=True, text=True)
    status, length = 0, 0
    for line in out.stdout.splitlines():
        m = re.match(r"HTTP/[\d.]+ (\d+)", line)
        if m:
            status = int(m.group(1))
        if line.lower().startswith("content-length:"):
            length = int(line.split(":", 1)[1].strip())
    return status, length


def fetch_range(jwt: str, url: str, start: int, end: int, part: str) -> bool:
    r = subprocess.run(["curl", "-sSL", "--max-time", "3600", "--retry", "4",
                        "--retry-delay", "3", "--retry-all-errors",
                        "-H", f"Authorization: Bearer {jwt}",
                        "-r", f"{start}-{end}", "-o", part, url],
                       capture_output=True, text=True)
    ok = r.returncode == 0 and os.path.getsize(part) == (end - start + 1)
    if not ok:
        print(f"  part {part} FAILED rc={r.returncode} size={os.path.getsize(part) if os.path.exists(part) else 0}",
              flush=True)
    return ok


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    parts_n = 16
    if "--parts" in sys.argv:
        parts_n = int(sys.argv[sys.argv.index("--parts") + 1])
    if len(args) != 2:
        raise SystemExit(__doc__)
    gid, out = args
    if not PAT_GID.match(gid):
        raise SystemExit(f"granule id fails NISAR naming contract: {gid[:60]}…")
    url = f"{BASE}/{gid}/{gid}.h5"
    jwt = load_jwt()
    status, length = curl_headers(jwt, url)
    if status != 200 or length < 100_000_000:
        raise SystemExit(f"HEAD suspicious: status={status} content-length={length} — REFUSING")
    print(f"HEAD ok: {length:,} bytes ({length/2**30:.2f} GiB) — {parts_n} parallel parts", flush=True)

    # preallocate to keep part writes contiguous
    with open(out, "wb") as fh:
        fh.truncate(length)
    step = (length + parts_n - 1) // parts_n
    jobs = []
    t0 = time.time()
    with ThreadPoolExecutor(max_workers=parts_n) as ex:
        for i in range(parts_n):
            s = i * step
            e = min(length - 1, s + step - 1)
            if s > e:
                continue
            part = f"{out}.part{i:02d}"
            jobs.append((s, e, part))
            ex.submit(fetch_range, jwt, url, s, e, part)
    pending = [j for j in jobs]
    # ThreadPoolExecutor context manager joins on exit; verify all parts now
    failed = [p for (_s, _e, p) in pending if not os.path.exists(p)
              or os.path.getsize(p) != (_e - _s + 1)]
    if failed:
        for p in failed:
            if os.path.exists(p):
                os.remove(p)
        os.remove(out)
        raise SystemExit(f"PARTS FAILED: {failed[:4]} — file deleted, not trusting it")
    # assemble in order
    with open(out, "r+b") as dst:
        for (s, e, part) in sorted(pending, key=lambda j: j[0]):
            with open(part, "rb") as src:
                dst.seek(s)
                dst.write(src.read())
            os.remove(part)
    got = os.path.getsize(out)
    with open(out, "rb") as fh:
        magic = fh.read(8)
    ok_size, ok_magic = got == length, magic == HDF5_MAGIC
    dt = time.time() - t0
    print(f"downloaded {got:,} bytes in {dt:.0f}s ({got/2**20/max(dt,1):.1f} MiB/s) | "
          f"size==content-length: {ok_size} | HDF5 magic: {ok_magic}", flush=True)
    if not (ok_size and ok_magic):
        os.remove(out)
        raise SystemExit("VERIFICATION FAILED — file deleted, not trusting it")
    print("VERIFIED", out, flush=True)


if __name__ == "__main__":
    main()
