#!/usr/bin/env bash
set -euo pipefail
out="$(cd "$(dirname "$0")" && pwd)"
root="${CT_WORKSPACE_ROOT:-$(cd "$out/../../.." && pwd)}"
cd "$root"
base="${CT_BASE_ROOT:-$root/ct-phase4-wave25-expo-hub-baseline}"
candidate="${CT_CANDIDATE_ROOT:-$root/ct-phase4-wave25-expo-hub}"
export CT_VITE="$root/ct-phase4-polish-20261203/frontend_web/node_modules/vite/bin/vite.js"
export CT_FIXTURE_FONTS="$out/public"
mobileModules="$candidate/frontend_mobile/node_modules"
mkdir -p "$out"/{public,before,after}
ln -sfn "$mobileModules" "$out/fixture/node_modules"
for family in inter outfit; do
  find -L "$mobileModules/@expo-google-fonts/$family" -maxdepth 2 -type f \
    \( -name 'Inter_400Regular.ttf' -o -name 'Inter_500Medium.ttf' -o -name 'Inter_600SemiBold.ttf' -o -name 'Outfit_500Medium.ttf' -o -name 'Outfit_600SemiBold.ttf' \) \
    -exec cp {} "$CT_FIXTURE_FONTS/" \;
done
cp "$mobileModules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/MaterialCommunityIcons.ttf" "$CT_FIXTURE_FONTS/"
# The existing marketing gallery photo supplies the test URI only, never a new Hub default.
cp "$candidate/frontend_web/landing_next/public/assets/personas/pharmacy-owner.webp" "$CT_FIXTURE_FONTS/cover.webp"
export CT_PLAYWRIGHT="$root/phase4-readiness/tools/web-qa/node_modules/playwright"
export CT_AXE="$root/phase4-readiness/tools/web-qa/node_modules/axe-core/axe.min.js"
export CT_PROBE_PORT=41825
for side in before after; do
  export CT_SOURCE_ROOT="$([[ "$side" == before ]] && echo "$base" || echo "$candidate")"
  export CT_EVIDENCE_OUT="$out/$side"
  bash "$out/fixture/run.sh" default:320:130 default:390 long:320:130 scope-menu:320:130 | tee "$out/$side-capture.log"
done
cmp "$out/before/default-390.png" "$out/after/default-390.png"
