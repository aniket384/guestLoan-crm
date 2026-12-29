#!/usr/bin/env bash
# Runs inside `firebase emulators:exec`. Builds the app against the emulators, seeds an admin,
# starts the production server and runs unit, API and Playwright suites.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; . ./.env.emulator; set +a
npm run build
SEED_ADMIN_EMAIL=admin@test.com SEED_ADMIN_PASSWORD='Passw0rd!123' SEED_ADMIN_NAME='Test Admin' npx tsx --conditions=react-server scripts/seed.ts
export MAIL_TRANSPORT=json
PORT=${SUITE_PORT:-3100}
export API_BASE="http://127.0.0.1:$PORT"
PORT=$PORT bash scripts/start-standalone.sh >/tmp/loancrm-server.log 2>&1 &
SERVER_PID=$!
trap 'kill $SERVER_PID 2>/dev/null || true' EXIT
for i in $(seq 1 60); do curl -sf "$API_BASE/login" >/dev/null && break; sleep 1; done
# Optional focus while iterating: PW_ONLY=e2e/csp.spec.ts npm run test:ci (skips Vitest, runs only those Playwright specs)
if [ -n "${PW_ONLY:-}" ]; then npx playwright test ${PW_ONLY}; exit $?; fi
# Optional focus: VITEST_ONLY="tests/api/bank.test.ts" npm run test:ci
if [ -n "${VITEST_ONLY:-}" ]; then npx vitest run ${VITEST_ONLY}; exit $?; fi
npx vitest run tests/unit tests/api
npx playwright test
