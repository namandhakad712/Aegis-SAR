#!/bin/bash
# AEGIS-SAR v6 PHASE 1 — TOTAL DATA FLUSH (archive branch + main tree + gh-pages)
# Archive branch archive/v5-legacy-200m preserves the old v4/v5 world at 266b146.
# main tree loses ALL 200 m-grid findings, staged npz, render stacks, browse
# strips, old zone picks, seg009 outputs, and the entire v4 Archive + v5 Leaflet
# OPS console. gh-pages loses everything (zero old findings live) and gets an
# honest holding page until the v6 console is built.
set -eu
GT=$(sed -n 's/^GITHUB_TOKEN=//p' /home/z/my-project/.env | tr -d '"')
export GIT_ASKPASS=/home/z/my-project/scripts/askpass.sh GIT_TERMINAL_PROMPT=0
REPO=/home/z/my-project/aegis-push
SHA=266b14672105b5bf6c6eefd0adb3d0a16892470ccf1f82877199d49bfb664897
cd "$REPO"
R="https://x-access-token:${GT}@github.com/namandhakad712/Aegis-SAR.git"

echo "== 1. archive branch + tag at $SHA =="
git push "$R" "${SHA}:refs/heads/archive/v5-legacy-200m" 2>&1 | tail -2
git tag -f archive/v5-legacy-200m "$SHA" 2>/dev/null || true
git push -f "$R" "refs/tags/archive/v5-legacy-200m" 2>&1 | tail -1 || true

echo "== 2. flush main tree =="
git rm -r -q data/real/cases data/real/staged public/real/renders public/real/browse \
  data/real/nisar_browse data/real/pick gallery 2>/dev/null || true
git rm -q data/real/out/seg009_geo_verdict.json data/real/out/real_seg009_stats.json \
  data/real/out/real_seg009_maps.png 2>/dev/null || true
git add -A
if git diff --cached --quiet; then echo "nothing to flush on main"; else
  git commit -q -m "v6 PHASE 1 flush: archive/v5-legacy-200m created; ALL 200 m-grid findings (rann/thar/ladakh/seg009), staged npz grids, render stacks, browse strips, v4 Archive + v5 Leaflet OPS console removed from main — zero old findings remain"
  git push "$R" HEAD:main 2>&1 | tail -2
fi

echo "== 3. flush gh-pages + holding page =="
git fetch "$R" gh-pages --quiet
git worktree remove /tmp/ghpages-deploy --force 2>/dev/null || true
rm -rf /tmp/ghpages-deploy
git worktree add /tmp/ghpages-deploy origin/gh-pages 2>&1 | tail -1
cd /tmp/ghpages-deploy
git rm -rf . >/dev/null 2>&1 || true
git clean -fdq
cat > index.html <<'EOF'
<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>AEGIS v6 — Console Rebuild In Progress</title>
<style>
  html,body{margin:0;height:100%;background:#020617;color:#e2e8f0;font:16px/1.6 ui-monospace,Menlo,Consolas,monospace}
  .wrap{max-width:720px;margin:0 auto;padding:12vh 24px}
  h1{font-size:clamp(1.4rem,4vw,2.2rem);color:#10B981;letter-spacing:.08em;margin:0 0 1rem}
  p{color:#94a3b8} .st{color:#FACC15}
</style></head><body><div class="wrap">
<h1>AEGIS v6 — CONSOLE REBUILD IN PROGRESS</h1>
<p>The v4/v5 findings consoles have been withdrawn. Every prior finding (200 m-grid products) is archived at branch <span class="st">archive/v5-legacy-200m</span> and no longer shown, pending native-resolution re-verification.</p>
<p><span class="st">ACTIVE WORK:</span> rebuilding on native 10–20 m physics over targeted infrastructure AOIs, with an adversarial vision verdict on every candidate. Zero findings will be displayed until they pass the new gates.</p>
<p>Verification sensors: Sentinel-1 RTC 10 m · Sentinel-2 L2A 10 m · Copernicus GLO-30 DEM · ESA WorldCover / JRC water masks. The NISAR branch is blocked on Earthdata credentials in this environment and is reported unreachable, never faked.</p>
</div></body></html>
EOF
touch .nojekyll
git add -A
git commit -q -m "v6 flush: v4/v5 findings consoles removed from live site — honest holding state, zero findings shown until native-resolution re-verification lands" || echo "gh-pages unchanged"
git push "$R" HEAD:gh-pages 2>&1 | tail -2
cd "$REPO"
git worktree remove /tmp/ghpages-deploy --force 2>/dev/null || true
echo "== FLUSH COMPLETE =="
git log --oneline -2 main; git status --short | head -5
