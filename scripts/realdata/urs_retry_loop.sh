#!/bin/bash
# Probe URS token validity every ~10 min; when the token validates, fetch seg009
# c034+c036 (verified flow). URS reported invalid_token for the operator JWT
# after its 2026-12-23 outage — likely server-side key rotation. All outcomes
# logged honestly; nothing faked.
cd /home/z/my-project
LOG=/tmp/fetch_seg009.log
JWT=$(sed -n 's/^EARTHDATA_JWT=//p' aegis-sar/.env | tr -d '"')
for i in $(seq 1 30); do
  code=$(curl -s -o /tmp/urs_tok.json --max-time 15 -w "%{http_code}" -H "Authorization: Bearer $JWT" https://urs.earthdata.nasa.gov/api/users/me 2>/dev/null)
  echo "[loop] attempt $i: token validation code=$code $(head -c 120 /tmp/urs_tok.json 2>/dev/null)" >> "$LOG"
  if [ "$code" = "200" ]; then
    echo "[loop] TOKEN VALID AGAIN — starting downloads" >> "$LOG"
    G034="NISAR_L2_PR_GCOV_034_141_A_009_4005_DHDH_A_20261102T231055_20261102T231059_P05036_N_P_J_001"
    G036="NISAR_L2_PR_GCOV_036_141_A_009_4005_DHDH_A_20261126T231056_20261126T231100_P05036_N_P_J_001"
    python3 scripts/fetch_granule.py "$G034" data/real/h5/gcov_034_seg009.h5 >> "$LOG" 2>&1 && \
    python3 scripts/fetch_granule.py "$G036" data/real/h5/gcov_036_seg009.h5 >> "$LOG" 2>&1
    rc=$?
    if [ $rc -eq 0 ]; then
      echo "[loop] DOWNLOADS COMPLETE" >> "$LOG"
      exit 0
    fi
    echo "[loop] fetch failed (rc=$rc), continuing probe loop" >> "$LOG"
  fi
  sleep 600
done
echo "[loop] token never validated within budget" >> "$LOG"
