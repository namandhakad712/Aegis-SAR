#!/usr/bin/env python3
"""Fetch a REAL NISAR granule from ASF with honest verification.

Verified flow (LEARNINGS #3): curl -L preserves the Authorization header
across the CloudFront redirect chain (urllib strips it -> 403). After any
download, assert size == content-length AND HDF5 magic — never trust exit
codes alone (we once treated a 27-byte 'HTTP Basic: Access denied.' body
as a granule).

Usage:
  python3 fetch_granule.py <GRANULE_ID> <out.h5>
  python3 fetch_granule.py --url <full-url> <out.h5>
"""
from __future__ import annotations

import os
import re
import subprocess
import sys
import time

def find_env() -> str:
    """Locate .env from cwd upward, then the canonical sandbox path."""
    import pathlib
    here = pathlib.Path.cwd()
    for cand in [here, *here.parents[:4]]:
        f = cand / ".env"
        if f.exists():
            return str(f)
    return "/home/z/my-project/aegis-sar/.env"


ENV = find_env()
BASE = "https://nisar.asf.earthdatacloud.nasa.gov/NISAR/NISAR_L2_GCOV_V1"
HDF5_MAGIC = b"\x89HDF\r\n\x1a\n"
PAT_GID = re.compile(
    r"^NISAR_L2_PR_GCOV_\d{3}_\d{3}_[AD]_\d{3}_\d{4}_[A-Z]+_[AD]_"
    r"\d{8}T\d{6}_\d{8}T\d{6}_[A-Z0-9]+_N_[FP]_J_001$")


def load_jwt() -> str:
    with open(ENV) as fh:
        for line in fh:
            if line.startswith("EARTHDATA_JWT="):
                return line.split("=", 1)[1].strip().strip('"')
    raise SystemExit("EARTHDATA_JWT missing from .env")


def curl_headers(jwt: str, url: str) -> tuple[int, int, str]:
    """HEAD via curl -IL; returns (status, content_length, final_host)."""
    out = subprocess.run(
        ["curl", "-sIL", "-H", f"Authorization: Bearer {jwt}", "--max-time", "60", url],
        capture_output=True, text=True, timeout=90)
    blocks = [b for b in out.stdout.split("\r\n\r\n") if b.strip()]
    if not blocks:
        return 0, 0, ""
    status = 0
    for line in blocks[-1].splitlines():
        m = re.match(r"HTTP/[\d.]+ (\d+)", line)
        if m:
            status = int(m.group(1))
    length = 0
    for line in blocks[-1].splitlines():
        if line.lower().startswith("content-length:"):
            length = int(line.split(":", 1)[1].strip())
    host = ""
    for b in blocks:
        for line in b.splitlines():
            if line.lower().startswith("location:"):
                host = line.split("//", 1)[-1].split("/", 1)[0]
    return status, length, host


def main() -> None:
    args = sys.argv[1:]
    if len(args) == 3 and args[0] == "--url":
        url, out = args[1], args[2]
    elif len(args) == 2:
        gid, out = args
        if not PAT_GID.match(gid):
            raise SystemExit(f"granule id fails NISAR naming contract: {gid[:60]}…")
        url = f"{BASE}/{gid}/{gid}.h5"
    else:
        raise SystemExit(__doc__)

    jwt = load_jwt()
    status, length, host = curl_headers(jwt, url)
    if status != 200 or length < 10_000_000:
        raise SystemExit(f"HEAD suspicious: status={status} content-length={length} host={host} — REFUSING")
    print(f"HEAD ok: {length:,} bytes ({length/2**30:.2f} GiB), final host: {host}", flush=True)

    t0 = time.time()
    r = subprocess.run(
        ["curl", "-sL", "--retry", "2", "--max-time", "1200",
         "-H", f"Authorization: Bearer {jwt}", "-o", out, url],
        timeout=1260)
    got = os.path.getsize(out) if os.path.exists(out) else 0
    with open(out, "rb") as fh:
        magic = fh.read(8)
    ok_size, ok_magic = got == length, magic == HDF5_MAGIC
    print(f"downloaded {got:,} bytes in {time.time()-t0:.0f}s (exit={r.returncode}) | "
          f"size==content-length: {ok_size} | HDF5 magic: {ok_magic}", flush=True)
    if not (ok_size and ok_magic and r.returncode == 0):
        os.remove(out)
        raise SystemExit("VERIFICATION FAILED — file deleted, not trusting it")
    print("VERIFIED", out, flush=True)


if __name__ == "__main__":
    main()
