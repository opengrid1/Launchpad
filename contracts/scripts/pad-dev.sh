#!/usr/bin/env bash
# Starts a local chain for the website and seeds it. Leaves the node running on :8545.
#   bash scripts/pad-dev.sh        then, in pad-web:  npm run dev
set -euo pipefail
cd "$(dirname "$0")/.."
if curl -s -m 2 -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:8545 >/dev/null 2>&1; then
  echo "a node is already running on :8545; stop it first for a fresh chain"; exit 1
fi
npx hardhat --config hardhat.config.pad.ts node > "${PAD_NODE_LOG:-/tmp/pad-node.log}" 2>&1 &
echo $! > "${PAD_NODE_PID:-/tmp/pad-node.pid}"
for i in $(seq 1 60); do
  curl -s -m 2 -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:8545 >/dev/null 2>&1 && break
  sleep 1
done
npx hardhat --config hardhat.config.pad.ts run scripts/pad-dev.ts --network localhost
