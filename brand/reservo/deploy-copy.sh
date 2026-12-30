#!/usr/bin/env bash
# Reservo: a separate copy of the Dokex site (X Layer) under another name, on its own Vercel project. Dokex's own
# project and domain are not touched. The site's code is pad-web on the branch named below; this script checks that
# commit out into a scratch folder, puts Reservo's pictures in place of the Dokex ones, builds with the name set,
# and deploys the result.
#   brand/reservo/deploy-copy.sh <scratch folder> [site url]
# Needs: node, npm, and credentials for api.vercel.com (here: the session's proxy).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
WORK="${1:?a scratch folder for the checkout}"
SITE="${2:-https://reservo-bay.vercel.app}"
SOURCE_BRANCH=origin/claude/bold-davinci-0i0zds   # where Dokex's site lives
SOURCE_COMMIT=75342e0c                             # the commit this copy was first built from
TEAM=team_lk1ckVdpYplOMlYBlWsSZ5u2
PROJECT=prj_HVeVKMJqmfsuNqSWeJPLS3XszHz2           # Vercel project "reservo"

git -C "$ROOT" fetch -q origin "${SOURCE_BRANCH#origin/}"
[ -d "$WORK/pad-web" ] || git -C "$ROOT" worktree add -q --detach "$WORK" "${SOURCE_REF:-$SOURCE_COMMIT}"
cd "$WORK/pad-web"
npm install --no-audit --no-fund >/dev/null

# The "okpad" skin reads these five files: Reservo's take their place.
B="$ROOT/brand/reservo"
cp "$B/reservo-icon-256.png" public/icon-ok.png
cp "$B/reservo-mark-192.png" public/brand/okpad-mark.png
cp "$B/reservo-mark.svg" public/brand/okpad-mark.svg
cp "$B/reservo-og-1200x630.png" public/brand/okpad-og.png
cp "$B/reservo-pfp-800.png" public/brand/okpad-pfp.png
# A site under another name must not name Dokex's X account in its link-preview tags.
python3 -I - <<'PY'
p = "vite.config.ts"; s = open(p).read()
a = "...(handle ? { x: `@${handle}` } : {}) };"
b = "...(handle ? { x: `@${handle}` } : process.env.VITE_BRAND_NAME ? { x: \"\" } : {}) };"
if a in s: open(p, "w").write(s.replace(a, b))
PY

# The bar was drawn for a five-letter name: Reservo's own rules for it go after the skin's.
git checkout -q src/skins/okpad.css && cat "$B/header.css" >> src/skins/okpad.css

# The same contracts as Dokex (src/deployments/okpad-floor.json); only the name differs. VITE_BRAND_X is empty until
# Reservo has an X account. The licensed TradingView library is not in the repository, so the chart is the built-in one.
VITE_SKIN=okpad VITE_DEPLOYMENT=okpad-floor VITE_BRAND_NAME=Reservo VITE_BRAND_X="${RESERVO_X:-}" VITE_SITE_URL="$SITE" npm run build
if grep -rqi "dokex" dist --include=*.js --include=*.html --include=*.css; then echo "the build still names Dokex"; exit 1; fi

# The server functions (event history, RPC relay, picture upload) go with the pages.
mkdir -p dist/api && cp api/*.js dist/api/
echo '{ "name": "reservo-site", "private": true, "dependencies": { "@vercel/blob": "^0.27.0" } }' > dist/package.json
echo '{ "rewrites": [{ "source": "/((?!api/|assets/|.*\\..*).*)", "destination": "/index.html" }] }' > dist/vercel.json
VERCEL_TELEMETRY_DISABLED=1 VERCEL_ORG_ID=$TEAM VERCEL_PROJECT_ID=$PROJECT npx --yes vercel@latest deploy dist --prod --yes --token "${VERCEL_TOKEN:-vcp_dummy_token_replaced_by_proxy}"
