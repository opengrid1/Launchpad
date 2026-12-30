#!/usr/bin/env bash
# Builds Reservo's site and deploys it to its own Vercel project. The site reads Reservo's contract on X Layer
# (src/deployments/reservo.json); the server functions in api/ go with the pages.
#   reservo-web/deploy.sh
# Needs: node, npm, and credentials for api.vercel.com (here: the session's proxy).
set -euo pipefail
cd "$(dirname "$0")"
TEAM=team_lk1ckVdpYplOMlYBlWsSZ5u2
PROJECT=prj_HVeVKMJqmfsuNqSWeJPLS3XszHz2   # Vercel project "reservo": https://reservo-bay.vercel.app

[ -d node_modules ] || npm install --no-audit --no-fund >/dev/null
VITE_SITE_URL="${SITE_URL:-https://reservo-bay.vercel.app}" npm run build
if grep -rqi "dokex" dist --include=*.js --include=*.html --include=*.css; then echo "the build names Dokex"; exit 1; fi

mkdir -p dist/api && cp api/*.js dist/api/
echo '{ "name": "reservo-site", "private": true, "dependencies": { "@vercel/blob": "^0.27.0" } }' > dist/package.json
echo '{ "rewrites": [{ "source": "/((?!api/|assets/|.*\\..*).*)", "destination": "/index.html" }] }' > dist/vercel.json
VERCEL_TELEMETRY_DISABLED=1 VERCEL_ORG_ID=$TEAM VERCEL_PROJECT_ID=$PROJECT npx --yes vercel@latest deploy dist --prod --yes --token "${VERCEL_TOKEN:-vcp_dummy_token_replaced_by_proxy}"
