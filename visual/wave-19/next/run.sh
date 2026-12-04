#!/usr/bin/env bash
set -eu
e="$(cd "$(dirname "$0")" && pwd)"
root="$(realpath "$e/../../..")"
app="$root/ct-wave19-next-goods/frontend_web/landing_next"
if [[ "$1" == before* ]]; then app="$root/ct-wave19-next-goods-baseline/frontend_web/landing_next"; fi
server="$app/.next/standalone/frontend_web/landing_next"
mkdir -p "$server/.next"
[ -e "$server/.next/static" ] || ln -s "$app/.next/static" "$server/.next/static"
[ -e "$server/public" ] || ln -s "$app/public" "$server/public"
PORT=44319 HOSTNAME=127.0.0.1 NEXT_TELEMETRY_DISABLED=1 node "$server/server.js" > "$e/$1-server.log" 2>&1 &
pid=$!; trap 'kill "$pid" 2>/dev/null || true' EXIT
for i in $(seq 1 60); do if curl -fsS http://127.0.0.1:44319/marketplace >/dev/null 2>&1; then break; fi; sleep .25; done
if [[ "$1" == test ]]; then
 export CT_RUN_MARKETPLACE_BUYER=1 CT_MARKETPLACE_BUYER_ORIGIN=http://127.0.0.1:44319 CT_MARKETPLACE_BUYER_AXE="$root/phase4-readiness/tools/web-qa/node_modules/axe-core/axe.min.js"
 cd "$root/ct-wave19-next-goods/frontend_web/e2e"
 for q in 320px 390px 768px 1440px "real photo" "503 stays" "withdrawal offers"; do
   node node_modules/@playwright/test/cli.js test -c "$e/playwright.mjs" frontend-marketplace-buyer-appearance.spec.mjs --grep "$q" --output "$e/test-${q// /-}"
 done
 exit
fi
if [[ "$1" == *-photo ]]; then node "$e/capture.mjs" "${1%-photo}" 390 photo; exit; fi
for dim in '390 missing' '320 missing' '1440 missing' '390 photo'; do node "$e/capture.mjs" "$1" $dim; done
