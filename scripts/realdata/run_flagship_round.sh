#!/bin/bash
# Flagship round driver: per zone — fetch 3 REAL epochs (history+pair),
# process the change pair with the authoritative physics, run the render
# factory (Gate-6 geofence + full render stack), delete H5s, next zone.
# Waits for render_stack.py to exist (decoupled start). All output logged.
set -u
REPO=/home/z/my-project/aegis-push
H5=/tmp/h5
CASES=$REPO/data/real/cases
mkdir -p "$H5" "$CASES"
LOG=/tmp/flagship_round.log
exec > >(tee -a "$LOG") 2>&1

# decouple: wait until the render factory exists
for i in $(seq 1 240); do
  [ -f "$REPO/scripts/realdata/render_stack.py" ] && break
  [ "$i" = 240 ] && { echo "render_stack.py never appeared — abort"; exit 1; }
  sleep 10
done
echo "=== flagship round start $(date -u +%FT%TZ) ==="

for Z in ladakh_leh thar_jaisalmer rann_kutch; do
  echo "--- ZONE $Z $(date -u +%FT%TZ)"
  python3 - "$Z" <<'PYEOF' > /tmp/plan_$Z.txt
import json, sys
z = sys.argv[1]
p = json.load(open(f"/home/z/my-project/aegis-push/data/real/pick/{z}_plan.json"))
eps = sorted(p["epochs"], key=lambda e: e["cycle"])
print(eps[-2]["granuleId"])
print(eps[-1]["granuleId"])
print(eps[0]["granuleId"])
print(f"{z}_c{eps[-2]['cycle']:03d}_c{eps[-1]['cycle']:03d}")
PYEOF
  G0=$(sed -n 1p /tmp/plan_$Z.txt); G1=$(sed -n 2p /tmp/plan_$Z.txt)
  GT=$(sed -n 3p /tmp/plan_$Z.txt); PREFIX=$(sed -n 4p /tmp/plan_$Z.txt)
  echo "pair $G0 -> $G1 | history $GT | prefix $PREFIX"

  T0=$H5/${Z}_t0.h5; T1=$H5/${Z}_t1.h5; TX=$H5/${Z}_tex.h5
  for pair in "$G0:$T0" "$G1:$T1" "$GT:$TX"; do
    gid="${pair%%:*}"; out="${pair##*:}"
    echo "fetch $gid"
    python3 "$REPO/scripts/realdata/fetch_granule.py" "$gid" "$out" || {
      echo "FETCH FAILED for $gid — zone $Z aborted"; continue 2; }
  done
  df -h / | tail -1

  echo "process_pair $PREFIX"
  python3 "$REPO/scripts/realdata/process_pair.py" --t0 "$T0" --t1 "$T1" \
    --prefix "$PREFIX" --outdir "$CASES" \
    --region "GEO-PENDING — Gate-6 audit in render_stack" --keep-h5 || {
    echo "PROCESS FAILED for $Z"; rm -f "$T0" "$T1" "$TX"; continue; }

  echo "render_stack $PREFIX"
  python3 "$REPO/scripts/realdata/render_stack.py" --t0 "$T0" --t1 "$T1" --tex "$TX" \
    --stats "$CASES/${PREFIX}_stats.json" --case-id "$PREFIX" --zone "$Z" || {
    echo "RENDER FAILED for $Z"; rm -f "$T0" "$T1" "$TX"; continue; }

  rm -f "$T0" "$T1" "$TX"
  echo "--- zone $Z DONE $(date -u +%FT%TZ)"
done
echo "=== flagship round complete $(date -u +%FT%TZ) ==="
df -h / | tail -1
