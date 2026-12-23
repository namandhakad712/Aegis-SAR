#!/usr/bin/env python3
"""Build tests/fixtures/real_gcov_frame141.json from real ASF CMR captures.

Subset rule (per discovery workorder): keep every entry whose title contains
"_141_A_" (frame 141, ascending pass) from the real India-bbox GCOV capture
at data/real/gcov_india_all.json. Output keeps the raw catalog fields
(title + time) verbatim — no normalization, no fabrication.
"""

import json
import pathlib

SRC = pathlib.Path("/home/z/my-project/data/real/gcov_india_all.json")
OUT = pathlib.Path(
    "/home/z/my-project/aegis-sar/tests/fixtures/real_gcov_frame141.json"
)

entries = json.loads(SRC.read_text())
subset = [e for e in entries if "_141_A_" in e["title"]]

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text(json.dumps(subset, indent=2) + "\n")
print(f"source entries: {len(entries)} -> frame-141-A fixture entries: {len(subset)}")
