#!/bin/bash
# Deploy console/dist (v6 tactical console + real evidence data) to gh-pages.
set -eu
REPO=/home/z/my-project/aegis-push
cd "$REPO"
export GIT_TERMINAL_PROMPT=0
git fetch origin gh-pages --quiet
git worktree add /tmp/ghpages-v6 origin/gh-pages 2>/dev/null || true
cd /tmp/ghpages-v6
git rm -rf . >/dev/null 2>&1 || true
git clean -fdq
cp -r "$REPO"/console/dist/* .
touch .nojekyll
git add -A
if git diff --cached --quiet; then
  echo "gh-pages: no changes to deploy"
else
  git commit -q -m "v6 console: 5 courtroom-verified findings, 3-view tactical UI (globe/gallery/telemetry), NC 0 false alarms, SHA-256 ledger"
  git push origin HEAD:gh-pages
  echo "gh-pages pushed: $(git rev-parse --short HEAD)"
fi
cd "$REPO"
git worktree remove /tmp/ghpages-v6 --force 2>/dev/null || true
