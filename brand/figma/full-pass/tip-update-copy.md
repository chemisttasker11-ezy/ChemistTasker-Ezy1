# Tip copy update — Figma build report (head 567ff208)

- **File:** "ChemistTasker — Dashboard + Mobile", fileKey `v27mvg0NQIkUEWwxCAz7jG`
  (dashboard page `23:2`, mobile page `26:2138`)
- **Source of truth:** `full-pass/delta-567ff208.md` §3.2, §3.3, §3.5, §3.7, §4
  (branch `phase3/acceptance-20261202`, tip `567ff208`; code read via the delta only —
  the local clone was NOT used)
- **Completed:** 2026-12-02 (AEST). Builder: subagent session
  `89ed20fb-ba0b-457f-8fe5-2515fde3a96c` (build only — no gates run; Step 2 gates
  these screens afterwards with separate reviewers).
- **Screens touched:** 14 (W7, W13, W17, W28, W55, M2, M7, M12, M16, M24, M29, M78,
  M97, M109). Screen count unchanged: 62 web on the dashboard page, 111 mobile
  M1–M111 on the mobile page (the mobile page also holds 4 M112+ frames from other
  ongoing work; no top-level frame was added or removed by this pass).
- **Standards:** library components + variables only; no hard-coded colours or font
  sizes in product UI (new fills bound to `color/bg/surface` 2:120,
  `color/border/default` 2:132, `color/status/error-bg` 2:147 / `error-fg` 2:148,
  `color/status/success-bg` 2:143 / `success-fg` 2:144, text to `color/text/primary`
  2:127); no new tokens/variables; Inter body + Outfit display; Set A navy;
  violet/400 not used for text. All copy verbatim from the delta. No contradiction
  or P10 UI. `state-wave3.json` and `locked-head.json` NOT edited, as instructed.

## How the copy was applied — one important deviation from "edit in place"

**None of the 14 screens carried the old strings as editable text.** Every screen
is built as shell + labelled dynamic structure: the case cards, error states,
recorded-time rows, conflict copy and verify states the delta changes do not exist
as drawn copy on the screens (verified by a full text dump of all 14 screens
before building — e.g. no "Cancellation pay", no "Mobile verified! Redirecting...",
no chain error, no HubPlaceholder anywhere). So the tip copy was applied the way
the #283 update did it: **new local state panels / callouts per host screen**,
appended inside the existing auto-layout content (screens grew in height; nothing
pre-existing moved or was reworded). Behaviour-only points are shown as yellow
SPEC NOTE annotations, following the #283 precedent (W14/M30). The M109 Retry
button is a clone of the M7 `Button/Primary` instance (main component `9:17`),
relabelled "Retry".

## Per-screen changes

| Screen | Node(s) | What changed | Verification |
|---|---|---|---|
| W7 — Cancellations and incidents (24:246) | Panel `63:1519` | New "Cancellation case — pharmacy-cancelled refund" panel: "Worker cancellation pay: {amount} AUD"; "{amount} AUD is a partial refund of the platform booking fee to the original payment method. It does not change any worker cancellation pay or invoice."; case-history line "Support recorded an initial review."; SPEC NOTE "Refund remedy hidden when a pharmacy cancellation has no refund amount." | Read-back: all 4 strings verbatim, Outfit 20 / Inter 14, panel 1104×222, screen 1440×1360 (was 1114). Screenshot `tip-shots/W7-panel.png` viewed — clean. |
| W28 — My chain (25:681) | Panel `63:1526` | New "Chain update errors" panel with two error callouts: D17 "This pharmacy already belongs to another owner chain. Remove it from that chain before adding it here."; fallback "Failed to update pharmacies. Review the current links and try again." | Read-back verbatim; panel 1104×190, screen 1440×604 (was 480). Screenshot `tip-shots/W28-panel.png` viewed — clean. |
| W13 — Leave balances (24:507) | Panel `63:2945` | New "Recorded time format" panel: "Recorded-time format (en-AU, with seconds): 4 Dec 2026, 10:30:00 am AEST"; "Leave balances use the singular form: 1 hour". | Read-back verbatim; panel 1104×142, screen 1440×954 (was 788). Screenshot `tip-shots/W13-panel.png` viewed — clean. |
| W17 — My leave (24:693) | Panel `63:2949` | Same format panel as W13. | Read-back verbatim; panel 1104×142, screen 1440×689 (was 523). Screenshot `tip-shots/W17-panel.png` viewed — clean. |
| W55 — Set availability (26:1802) | Panel `63:2953` | New "Personal busy-time conflict" panel: singular "1 confirmed work occurrence overlaps personal busy time. Your bookings remain confirmed. Review the affected work with the other party."; plural "{n} confirmed work occurrences overlap personal busy time. Your bookings remain confirmed. Review the affected work with the other party."; "Times render in the device timezone. Unparseable values show “Time unavailable”."; duplicate-schedule error callout "This availability schedule is already saved." (see deviation 3). | Read-back verbatim; panel 1104×232, screen 1440×945 (was 689). Screenshot `tip-shots/W55-panel.png` viewed — clean. |
| M2 — Welcome back / login (26:2156) | Callout `63:2966` (inside form `26:2165`) | New error callout: "Sign-in was cancelled." Routing otherwise unchanged. | Read-back verbatim; callout 326×45, screen 390×751 (was 696). Screenshot `tip-shots/M2-callout.png` viewed — clean. |
| M7 — Verify your mobile (26:2261) | Callout `63:2968` + SPEC NOTE `63:2970` (inside form `26:2270`) | New success callout: "Mobile verified." (the old "Mobile verified! Redirecting..." string was not drawn on the screen, so there was nothing to edit in place). SPEC NOTE: "Verified state only — no delayed redirect; the root auth gate chooses the next screen." | Read-back verbatim; screen 390×992 (was 875). Screenshots `tip-shots/M7-callout.png`, `tip-shots/M7-specnote.png` viewed — clean. |
| M12 — Personal calendar (26:2406) | Panel `63:2972` | New "Personal busy-time conflict" panel: singular "1 confirmed work occurrence overlaps personal busy time. Your bookings remain confirmed."; plural "{n} confirmed work occurrences overlap personal busy time. Your bookings remain confirmed."; "Times render in the device timezone. Unparseable values show “Time unavailable”." (no "Review the affected work…" sentence — mobile copy per delta). | Read-back verbatim; panel 358×233, screen 390×619 (was 370). Screenshot `tip-shots/M12-panel.png` viewed — clean. |
| M16 — My leave (26:2540) | Panel `63:2977` | Same format panel as W13/W17 (mobile type). | Read-back verbatim; panel 358×139, screen 390×714 (was 559). Screenshot `tip-shots/M16-panel.png` viewed — clean. |
| M24 — Cancellations and incidents (26:2840) | Panel `63:2985` | New "Cancellation case — pharmacy-cancelled refund" panel: "Worker cancellation pay: {amount} AUD"; refund action copy (same as W7); fallback "Request the approved platform remedy for this booking."; preview "Total cancellation pay: {amount} AUD" + "Platform booking-fee refunds are separate."; SPEC NOTE on remedy hiding. | Read-back verbatim; panel 358×342, screen 390×837 (was 479). Screenshot `tip-shots/M24-panel.png` viewed — clean. |
| M29 — Leave balances (26:3032) | Panel `63:2994` | Same format panel as W13/W17/M16 (mobile type). | Read-back verbatim; panel 358×139, screen 390×583 (was 428). Screenshot `tip-shots/M29-panel.png` viewed — clean. |
| M78 — Owner chain (27:1074) | Panel `63:2998` | New "Chain update errors" panel: D17 copy (same as W28); mobile fallback "Could not update this chain pharmacy. Review the current links and try again." | Read-back verbatim; panel 358×229, screen 390×615 (was 370). Screenshot `tip-shots/M78-panel.png` viewed — clean. |
| M97 — Worker availability (27:1980) | Callout `63:3004` (appended to content `27:1986`) | New error callout: "This availability schedule is already saved." | Read-back verbatim; callout 358×45, screen 390×575 (was 514). Screenshot `tip-shots/M97-callout.png` viewed — clean. |
| M109 — Pharmacy hub (27:2408) | Panel `63:3006`, Retry button `63:3010` | New "Hub — failed load" panel: error callout "Could not load the Hub. Please try again." + Retry button (clone of M7 Button/Primary, main component `9:17`, 324×48) + SPEC NOTE "HubPlaceholder removed — a failed Hub load shows this fixed copy + Retry only." Web W19 untouched. | Read-back verbatim; panel 358×231, screen 390×617 (was 370). Screenshot `tip-shots/M109-panel.png` viewed — clean. |

## Verification summary

- **Read-back (use_figma):** every new text node re-read after the build — all
  strings character-identical to the delta, fonts/sizes as specified (web titles
  Outfit SemiBold 20/26, body Inter Regular 14/21; mobile titles Outfit SemiBold
  17/22, body Inter Regular 14/21, M24 case body Inter 13/19 to match its sibling
  panel). Every new panel/callout sits fully inside its parent (no overflow past
  panel or screen bounds; parent frames hug-grew as designed). New screen heights
  listed in the table above.
- **Screenshots:** 15 node screenshots (`full-pass/tip-shots/*.png`), all 15 viewed:
  no clipped text, no overlap, callout/button/annotation colours resolve correctly
  (error pink/red, success green, SPEC NOTE yellow, Retry navy). Note: the Figma
  MCP Education-plan tool-call limit was hit mid-way through screenshotting; after
  a pause the remaining 8 screenshots completed — no Figma edits were affected.
- **Untouched screens:** W5 (1632), W14 (1209), M30 (620), M110 (849) heights
  verified unchanged. W35 (860→2249), W36 (668→2057) and M106 (1611→2702) changed
  during this run — that is the parallel builders' work on those screens (per the
  brief), not this pass; my scripts only appended inside the 14 assigned screens.

## Deviations / open questions

1. **No in-place edits were possible** (see "How the copy was applied" above):
   the old strings did not exist as drawn text on any of the 14 screens. The
   Step 2 gate should confirm the "new local state panel" treatment is the wanted
   representation for these copy-only changes.
2. **M109 HubPlaceholder: nothing to remove.** No node named `*Placeholder*`
   exists anywhere under M109 — the code's `HubPlaceholder` was never drawn in
   Figma. Recorded as already-absent; only the new fixed error + Retry was added.
   If the gate expects a removed-state record, this is the evidence.
3. **W55 also carries the duplicate-schedule error** ("This availability schedule
   is already saved.") as an error callout. The task bullet for W55 listed only
   zoned times + conflict copy, but delta §4's W55 row lists the duplicate-schedule
   error too (§3.7: "surfaces as an error state on W55 / M97") and the delta is
   the source of truth, so it was included. Flag for the gate if it should be
   M97-only.
4. **Format panels are labelled examples, not specimen records** (W13/W17/M16/M29):
   the example "4 Dec 2026, 10:30:00 am AEST" is verbatim from delta §3.7, and
   "1 hour" is the fixed singular — presented as the display format so no invented
   balance data appears on screens whose convention is "no specimen data invented".
5. **Refund-remedy hidden state (W7/M24)** is shown as a SPEC NOTE, not as a
   drawn hidden button — the panel shows the with-amount state. The M24 fallback
   line "Request the approved platform remedy for this booking." is drawn as copy,
   per the delta.
6. **SPEC NOTE yellow** (`#FFF8E1` fill / `#D9A321` stroke) follows the #283
   annotation precedent; it is annotation, not product UI, and is the only
   non-variable-bound fill added.

## Build artefacts (in `~/workspace/chemisttasker-figma-build/full-pass/`)

- Build scripts: `tip-build-web-a.js` (W7, W28), `tip-build-web-b.js` (W13, W17,
  W55), `tip-build-mob-a.js` (M2, M7, M12, M16), `tip-build-mob-b.js` (M24, M29,
  M78, M97, M109) — idempotent (skip if the tip node already exists).
- Inspection/verification: `tip-dump-texts.js`, `tip-content.js`, `tip-struct.js`,
  `tip-inspect-vars.js`, `tip-inspect-text.js`, `tip-layout.js`, `tip-verify.js`,
  `tip-verify2.js`, `tip-untouched.js`, `tip-figma.py`, `tip-parse.py`,
  `tip-dumps/` (raw outputs), `tip-shots/` (15 PNGs).
- This report: `tip-update-copy.md`.
