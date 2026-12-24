#!/bin/bash
# Bangladesh-East attempt: 163/D/078 c35 -> c37 (24 d), corridor early-gate on.
set -u
REPO=/home/z/my-project/aegis-push
cd "$REPO"
LOG=/tmp/bangladesh_attempt.log
exec > >(tee -a "$LOG") 2>&1
if ! mkdir /tmp/aegis_round.lock 2>/dev/null; then echo "lock held"; exit 1; fi
trap 'rmdir /tmp/aegis_round.lock 2>/dev/null' EXIT
echo "=== bangladesh attempt start $(date -u +%FT%TZ) ==="
python3 scripts/realdata/stage_epoch.py --granule-id "$(python3 -c "import json;print([e['granuleId'] for e in json.load(open('data/real/pick/bangladesh_east_tripura_plan.json'))['epochs'] if e['cycle']==35][0])")" --h5 /tmp/h5/bd_t0.h5 --out data/real/staged/bangladesh_east_tripura_c035.npz || { echo "T0 GATED/FAILED"; exit 0; }
python3 scripts/realdata/stage_epoch.py --granule-id "$(python3 -c "import json;print([e['granuleId'] for e in json.load(open('data/real/pick/bangladesh_east_tripura_plan.json'))['epochs'] if e['cycle']==37][0])")" --h5 /tmp/h5/bd_t1.h5 --out data/real/staged/bangladesh_east_tripura_c037.npz || { echo "T1 GATED/FAILED"; exit 0; }
python3 scripts/realdata/pair_from_staged.py --t0 data/real/staged/bangladesh_east_tripura_c035.npz --t1 data/real/staged/bangladesh_east_tripura_c037.npz --case-id bangladesh_east_tripura_c035_c037 --zone bangladesh_east_tripura || echo "PAIR FAILED"
echo "=== bangladesh attempt done $(date -u +%FT%TZ) ==="
