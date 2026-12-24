#!/bin/bash
# Staged flagship round v2: per zone — stage the pair epochs one at a time
# (full-frame 6.6 GiB products cannot co-exist on disk), then run the pair
# engine (Gate-6 geofence + classification + render stack) on staged grids.
set -u
REPO=/home/z/my-project/aegis-push
H5=/tmp/h5
STAGED=$REPO/data/real/staged
mkdir -p "$H5" "$STAGED"
LOG=/tmp/staged_round.log
exec > >(tee -a "$LOG") 2>&1
# single-instance lock — two drivers racing on the same H5 paths corrupt files
if ! mkdir /tmp/aegis_round.lock 2>/dev/null; then
  echo "another staged-round driver already holds the lock — exiting"
  exit 1
fi
trap 'rmdir /tmp/aegis_round.lock 2>/dev/null' EXIT
echo "=== staged round start $(date -u +%FT%TZ) ==="

for Z in thar_jaisalmer ladakh_leh rann_kutch; do
  echo "--- ZONE $Z $(date -u +%FT%TZ)"
  python3 - "$Z" <<'PYEOF' > /tmp/plan2_$Z.txt
import json, sys
z = sys.argv[1]
p = json.load(open(f"/home/z/my-project/aegis-push/data/real/pick/{z}_plan.json"))
pr = p["pair"]
def gid(c):
    for e in p["epochs"]:
        if e["cycle"] == c:
            return e["granuleId"]
    raise SystemExit(f"cycle {c} not in plan epochs")
print(gid(pr["t0_cycle"]))
print(gid(pr["t1_cycle"]))
print(f"{z}_c{pr['t0_cycle']:03d}_c{pr['t1_cycle']:03d}")
PYEOF
  G0=$(sed -n 1p /tmp/plan2_$Z.txt); G1=$(sed -n 2p /tmp/plan2_$Z.txt)
  CASE=$(sed -n 3p /tmp/plan2_$Z.txt)
  CY0=$(echo "$G0" | cut -d_ -f5); CY1=$(echo "$G1" | cut -d_ -f5)
  echo "pair $CY0 -> $CY1 | case $CASE"
  T0=$STAGED/${Z}_c${CY0}.npz; T1=$STAGED/${Z}_c${CY1}.npz

  if [ ! -f "$T0" ]; then
    echo "stage T0 $CY0 $(date -u +%FT%TZ)"
    python3 "$REPO/scripts/realdata/stage_epoch.py" --granule-id "$G0" \
      --h5 "$H5/${Z}_t0.h5" --out "$T0" || { echo "STAGE0 FAILED $Z"; rm -f "$H5/${Z}_t0.h5"; continue; }
  fi
  df -h / | tail -1
  if [ ! -f "$T1" ]; then
    echo "stage T1 $CY1 $(date -u +%FT%TZ)"
    python3 "$REPO/scripts/realdata/stage_epoch.py" --granule-id "$G1" \
      --h5 "$H5/${Z}_t1.h5" --out "$T1" || { echo "STAGE1 FAILED $Z"; rm -f "$H5/${Z}_t1.h5"; continue; }
  fi
  df -h / | tail -1

  echo "pair engine $CASE $(date -u +%FT%TZ)"
  python3 "$REPO/scripts/realdata/pair_from_staged.py" --t0 "$T0" --t1 "$T1" \
    --case-id "$CASE" --zone "$Z" || { echo "PAIR ENGINE FAILED $Z"; continue; }
  echo "--- zone $Z DONE $(date -u +%FT%TZ)"
done
echo "=== staged round complete $(date -u +%FT%TZ) ==="
df -h / | tail -1
