#!/bin/bash
# Finish the flagship round: rann renders, thar T1 stage + pair, ladakh T1
# stage + pair. Runs AFTER run_staged_round.sh released the lock.
set -u
REPO=/home/z/my-project/aegis-push
cd "$REPO"
LOG=/tmp/finish_round.log
exec > >(tee -a "$LOG") 2>&1
if ! mkdir /tmp/aegis_round.lock 2>/dev/null; then
  echo "lock held — exiting"; exit 1
fi
trap 'rmdir /tmp/aegis_round.lock 2>/dev/null' EXIT
echo "=== finish round start $(date -u +%FT%TZ) ==="

# 1) rann full render stack (staged npzs, CPU-bound)
python3 scripts/realdata/pair_from_staged.py --t0 data/real/staged/rann_kutch_c035.npz \
  --t1 data/real/staged/rann_kutch_c037.npz --case-id rann_kutch_c035_c037 \
  --zone rann_kutch || echo "RANN FULL FAILED"

# 2) thar T1 (c037) stage
python3 scripts/realdata/stage_epoch.py \
  --granule-id "$(python3 -c "import json;print([e['granuleId'] for e in json.load(open('data/real/pick/thar_jaisalmer_plan.json'))['epochs'] if e['cycle']==37][0])")" \
  --h5 /tmp/h5/thar_t1.h5 --out data/real/staged/thar_jaisalmer_c037.npz \
  || echo "THAR T1 STAGE FAILED"

# 3) thar pair (full)
python3 scripts/realdata/pair_from_staged.py --t0 data/real/staged/thar_jaisalmer_c035.npz \
  --t1 data/real/staged/thar_jaisalmer_c037.npz --case-id thar_jaisalmer_c035_c037 \
  --zone thar_jaisalmer || echo "THAR PAIR FAILED"

# 4) ladakh T1 (c038) stage
python3 scripts/realdata/stage_epoch.py \
  --granule-id "$(python3 -c "import json;print([e['granuleId'] for e in json.load(open('data/real/pick/ladakh_leh_plan.json'))['epochs'] if e['cycle']==38][0])")" \
  --h5 /tmp/h5/ladakh_t1.h5 --out data/real/staged/ladakh_leh_c038.npz \
  || echo "LADAKH T1 STAGE FAILED"

# 5) ladakh pair (full)
python3 scripts/realdata/pair_from_staged.py --t0 data/real/staged/ladakh_leh_c036.npz \
  --t1 data/real/staged/ladakh_leh_c038.npz --case-id ladakh_leh_c036_c038 \
  --zone ladakh_leh || echo "LADAKH PAIR FAILED"

echo "=== finish round complete $(date -u +%FT%TZ) ==="
ls data/real/cases/
