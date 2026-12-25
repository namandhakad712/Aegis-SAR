#!/bin/bash
# Deploy gallery/ (v4 Archive + v5 OPS console) to the gh-pages branch.
# gh-pages root = gallery content; .nojekyll kept; SHA-256 repo.
set -eu
REPO=/home/z/my-project/aegis-push
cd "$REPO"
export GIT_ASKPASS=/home/z/my-project/scripts/askpass.sh GIT_TERMINAL_PROMPT=0

git fetch origin gh-pages --quiet
git worktree add /tmp/ghpages-deploy origin/gh-pages 2>/dev/null || true
cd /tmp/ghpages-deploy
git rm -rf . >/dev/null 2>&1 || true
git clean -fdq
cp -r "$REPO"/gallery/* .
cp "$REPO"/gallery/.nojekyll . 2>/dev/null || touch .nojekyll
git add -A
if git diff --cached --quiet; then
  echo "gh-pages: no changes to deploy"
else
  git commit -q -m "OPS console v5 + military-4 taxonomy v2: 239 military findings (rann 143 / thar 42 / ladakh 54), 62 water-context demotions, per-finding crops + vision audit wired, v4 water-basin archive removed, military landing root"
  git push origin HEAD:gh-pages
  echo "gh-pages pushed: $(git rev-parse --short HEAD)"
fi
cd "$REPO"
git worktree remove /tmp/ghpages-deploy --force 2>/dev/null || true
