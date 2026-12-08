# Phase 4 W216: close the local Expo script sweep

Source `d984847260a8ab8b1e620785d569d051a01eb61a`, tree `afaa56fcb1c07f0d1de691a594c1becb9bd72309`; parent `376a0aef24276106889ca846834546b188aaec42`, tree `c11c852eb1582053b77178d6957d8cdaf21f7fb6`. The recovery patch replays exactly.

- **1,677 of 1,677 local Expo script checks passed, zero skips**, using project-isolated Node resolution (`env -u NODE_PATH node --no-global-search-paths --test scripts/*.test.cjs`). At W215 four cases remained; this checkpoint also adds one cross-account case for all three public hub wrappers. Focused suite: 68 passed.
- Actual AuthGate logic was exercised for guest Explore, verified accounts, mobile verification with the safe original return context, and incomplete versus completed owner setup. The tests no longer require obsolete implementation text.
- Actual index, category and post wrappers now exercise the existing browser handoff with a pending prior-account launch, stale callback rejection and a working current-account retry. These public wrappers no longer own private permission snapshots; the article-detail scope and lifecycle assertions remain.
- The sign-in return test covers the existing restricted editor and team paths. The backend still authorizes edits per pharmacy (including rechecking during the update). The timesheets fixture uses the live button label and continues to check filtered options and that a held save cannot be retargeted.
- All 18 Chromium pharmacy editor fixture checks passed at 320 px and 140% text: the real role screens open only after a matching permitted read; denial, no permission, scope changes and login recovery were verified with synthetic reads. No actual save, provider, or credentials.
- Six test files changed. No new route coverage or shipping code; mobile bundle evidence is unchanged. These local script and browser results do not close integrated journey, real Android, iOS, installed Windows or staging acceptance.
