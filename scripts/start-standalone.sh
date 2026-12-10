#!/usr/bin/env bash
# Runs the production build exactly as the Cloud Run image does: `node server.js` from .next/standalone.
# Usage: PORT=3000 bash scripts/start-standalone.sh   (run `npm run build` first)
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf .next/standalone/.next/static .next/standalone/public
mkdir -p .next/standalone/.next
cp -R .next/static .next/standalone/.next/static
cp -R public .next/standalone/public
cd .next/standalone
HOSTNAME="${HOSTNAME_BIND:-127.0.0.1}" PORT="${PORT:-3000}" exec node server.js
