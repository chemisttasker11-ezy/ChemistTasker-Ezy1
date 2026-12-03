# Phase 4 Wave 13 — Expo delegated Home read recovery

**Actual scope:** the `frontend_mobile/app/admin/index.tsx` route component, with a synthetic delegated Manager of the selected pharmacy, mounted with React Native Web at 390px and at 320px / 130% browser zoom; separate communications-only control. Baseline source `965cdf93f5748151341aca1e73de03e5c6a6a971` (tree `38fa24f732c5846dc1fe9b654e37cade1322c275`), product finish `c071dc18c19ef80745163c663ee4fc95975c71ce`. Final isolated `83fce20f3e979b503355f21f8344948f7f3a9ab9` (tree `1cf730d7a509686fce1c8e79fb9efcb04b5c7fdb`) adds tests only; route code is identical.

## Actual defects and correction

- Successful but incomplete scoped summary previously showed invented Open shifts **0** and reused historical **29 confirmed** as the future count. An incomplete wallet showed a free-looking **0 pills per shift post**, even when the real balance of **4** was known, and malformed wallet contents showed false zeros for both. The route now retains valid fields (including genuine zero), only displays explicitly available upcoming confirmed shifts, and identifies unconfirmed reads as unavailable, not zero or success. Canonical minor-panel buttons make a safe independent read; shift counts repeat the exact selected-pharmacy dashboard GET, wallet repeats only the existing personal wallet GET. Concurrent taps are deduplicated, stale pharmacy/account responses cannot land, and successful values reappear after a fresh result. There are no writes, new billing rights, or scope changes.
- A synthetic 503 mix (dashboard, wallet and invitations) previously replaced all Home content, hiding a roster member successfully returned by the selected pharmacy. Unaffected roster content stays available. A fully unavailable set still gets the real `Refresh Home` action; the communications-only role keeps its existing Hub and does not acquire staffing controls.
- Impeccable Operate/Harden, design-system tokens, Expo data-state guidance and established native 44pt actions shaped the restrained copy, loading feedback, section labels and narrow headers. Existing `SectionCard` opt-in wraps Shift Centre/Roster actions at constrained space rather than squeezing the headings. No generic brand overhaul, route replacement or policy change. Context launcher permission denied, so the existing design decisions, Impeccable guidance, Expo/Vercel and Phase 4 playbook were applied directly.

## Before and after

| Pair file under `before/` and `after/` | What to inspect |
|---|---|
| `missing-390-zoom1-shift-fill.png` | Invented zero/old total becomes truthful failure with direct scoped reload. |
| `half-390-zoom1-pills.png` | Actual balance retained; missing price no longer implies free posting. |
| `mixed-390-zoom1-viewport.png` | Independently loaded roster and existing work remain available. |
| `outage-320-zoom1.3-shift-fill.png` | CSS stress: whole heading, separately reachable Shift Centre and 44+ device-independent read action. |
| `zero-390-zoom1-shift-fill.png` | Genuine zero stays zero for both measures; clear name for the already-confirmed future count. |
| `communications-390-zoom1-viewport.png` | Existing role-specific experience preserved; no staffing actions or new permission. |

All screenshots are actual matched RNW captures, not design mocks. Independent reviewer reopened the final c071dc18 320/130% and 390 views, tested visual distinctions, and gave scoped GO. Unchanged incumbent tall banner and empty-state Roster repetition are not claimed as repaired.

## Focused checks and limits

8/8 after loopback Chromium scenarios (missing; partly valid; mixed reads; real zero; narrow outage; communications-only; all reads fail; pharmacy switch mid-retry) and seven before counterparts. Seven scoped axe runs passed (switch scenario checks stale behavior independently); CSS width and retry hit targets checked, keyboard activation, deduplication, exact GET scopes and route assertions validated. RNW fixture aliases router/auth/capability and shared-core reads for synthetic isolation; it uses actual Admin Home, UI kit, tokens, fonts and React Native Web. Separate full Expo TS passed at exact product source, then 33/33 logic and mounted fixtures at 83fce20f. Baseline legacy tests did not import due to stale VM session stub; test-only patch allows the known import but throws on unexpected session invocation and supplies real metrics parsers to route fixture. Existing scope assertions stay intact and additionally check same-pharmacy account change.

The portable RNW archive `wave13-admin-home-rnw-fixture.tgz` includes the loopback setup. Extraction can replay from reconstructed source with `CT_SOURCE_ROOT`, `CT_VITE_JS`, `CT_FIXTURE_FONTS`, `CT_CHROMIUM`, `CT_PLAYWRIGHT`, `CT_LUCIDE_WEB`, `CT_AXE_JS` set as declared by `run.sh`; optional `CT_EVIDENCE_OUT` and loopback `CT_PROBE_PORT`. Run e.g. `bash run.sh after missing:390:1 half:390:1 mixed:390:1 zero:390:1 outage:320:1.3 communications:390:1 all:390:1 switch:390:1`. Fonts must be the existing Inter/Outfit probe bundle. No new runtime deps. The role control is simulated for UI evidence, not backend authorization certification. No installed iOS/Android, Dynamic Type, TalkBack/VoiceOver, provider, live backend/latency, or Phase 3 claims.

A fresh extraction ran the missing and partly-valid 390px cases on final 83fce20f. The marked shift and wallet captures were byte-identical to the gallery.
