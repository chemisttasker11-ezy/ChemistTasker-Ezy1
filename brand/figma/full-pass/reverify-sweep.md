# Re-verification sweep — ChemistTasker Figma mirror, branch tip 8f25af2c

- **Branch tip:** `8f25af2c1da8235ac077b53dbc6b11c5419272f6`, PR #283, branch `phase3/acceptance-20261202`
- **Files:** Public `vEWO5rnUbT3nrjBQsH99TY` (page `16:2`); Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG` (Web page `23:2`, Mobile page `26:2138`)
- **Date:** 2026-12-02 (AEST, evening). Re-verifier: read-only in Figma and the repo; no edits, no code changes.
- **Method per screen:** one read-back probe (node exists, size, key strings verbatim, overflow scan) + one screenshot, VIEWED. Verdicts: PASS (read-back + screenshot clean) / PASS* (read-back only, screenshot owed) / FAIL (defect, described).
- **Screenshots:** `full-pass/reverify-shots/`
- **Scripts:** `full-pass/reverify-*.js`, `full-pass/fig.py`, `full-pass/shot.py`

## Quota log

- Figma MCP Education-plan limit (200 calls/day, shared) was hit during this sweep while taking the Group 2 screenshots (after 12 successful screenshot calls + 7 read-back calls this session). Per the task rule: paused 30 minutes, retried ONCE — the retry succeeded for the 2 remaining Group 2 shots and all 10 Group 3 shots + 4 Group 4 shots, then the limit was hit AGAIN during Group 4 (M90/M92/M93 screenshots blocked). The one sanctioned retry is spent: **no further Figma calls were made after that point. No hammering.** Total Figma MCP calls this session: ~13 `use_figma` + ~33 `get_screenshot` attempts (29 succeeded, 4 limit-blocked), plus 1 `get_metadata` and 1 status check.

## Group 1 — W36 + P14 (changed screens)

| Screen | Node | Read-back | Screenshot | Verdict |
|---|---|---|---|---|
| W36 — Community shifts | `26:883` (1440×3503) | Offers panel `134:3514` present (1054×959, 25 texts, all strings verbatim incl. "Offers for specific dates", dated-offer row "Sat, 6 Dec 2026, 09:00 to 17:00", "Confirm offer"/"Decline offer", unavailable fallback, decline dialog, 4 stale-offer errors, 2 started-date refusals). Pay summary `134:3556` present (1054×308, 10 texts, all 7 estimate lines + footnote verbatim). Empty state `63:3209` reads the new sentence "Set your availability and turn on notifications to hear about new shifts." verbatim. Screen slack 0 (max child bottom = height). | `reverify-shots/W36.png`, `W36-offers.png`, `W36-paysummary.png` | **FAIL (bounded)** — see below |
| P14 — Marketplace listing detail | `35:261` (1440×2145) | "Cancel report" `56:576` present: instance of `9:62` (Button/Secondary), 632×40, label verbatim. Disclosure line `56:578` present verbatim (1344×34); section `51:577` also carries its own disclosure line `71:666`. Section children in code order: label, textarea, Submit, Cancel, disclosure. | `reverify-shots/P14.png`, `P14-report.png` | **PASS** |
| P07 — Organisation pricing (bonus check, §15.2a fixer item) | `32:274` (1440×2595) | Wrapper PublicHero `103:657` present at index 2 (1440×239): eyebrow "PEOPLE. PHARMACY. POSSIBILITY.", H1 "Your organisation. Connected.", sub "Bring your pharmacies, people and everyday operations together." — all verbatim, no buttons. Screen 2356→2595 (+239) as specified. Vite hero `32:288` below it, unchanged. | `reverify-shots/P07.png`, `P07-hero.png` | **PASS** — §15.2a item CLOSED |

### W36 FAIL detail (offers panel overflow)

- The tip-3 offers panel `134:3514` was built with inner content **1056 wide at x=25 inside a 1054-wide panel** (inner width should be 1004 with the panel's 25px padding). Every full-width child overflows the panel's right edge by **27px**: title `134:3515`, all captions, the dated-offer row `134:3517`, all error callouts.
- The "offer actions" frame `134:3523` ends at panel-relative x=1068 — **14px past the panel edge** — so the "Decline offer" button `134:3526` (121×40) is **visibly clipped at the panel edge** in both the panel crop (`W36-offers.png`, right border missing, label runs to the edge) and the full-screen render (zoomed crop of `W36.png`: "Decline offer" cut at the card edge; caption line "…Pending offers on a recurring template no longer" also runs to the edge).
- Pay summary panel `134:3556` is NOT affected (texts 1030 wide inside the 1054 panel; screenshot clean). Empty-state sentence is correct. No other W36 content is wrong.
- **Fixer item (bounded):** rebuild/resize the offers panel's inner content to the panel inner width (1004): title, captions, dated-offer row, callouts to ≤1004 wide at x=25; shrink the offer-actions row so "Decline offer" ends inside the panel (right edge ≤1029 panel-relative). Re-verify with a fresh screenshot of the panel. Do not touch anything else on W36.
- **Flag (not verified in this sweep, likely same defect):** W35's twin panel "Offers for specific dates" `134:3461` was built by the same tip-3 script with the same widths — check it for the same 27px overflow before closing the tip-3 web batch.

## Group 2 — Asset screenshots (7 owed from fix-assets.md)

Read-back: all 10 panels still carry the exact IMAGE fills/hashes from fix-assets.md (§2.1–2.2) with captions intact. Hashes re-confirmed this sweep: P01 hero `34008438…`, photo-small `d2a0de76…`, team `a6752091…`, P02 hero `93ad26c5…`, P03 hero / community-mina `fd7d9b3a…`, P08 hero `10773d31…`, trust `5bef2d14…`, M1 `03953ef7…`.

| Shot | Panel | Read-back | Screenshot | Verdict |
|---|---|---|---|---|
| P01 Workspaces panel | `106:660` pharmacy-team-photo (880×495) | IMAGE fill, hash matches | `reverify-shots/P01-workspaces.png` | **PASS** — team photo renders, transparent PNG on white, heading + role chips below, clean |
| P01 Community row | `106:661` community-photos (1344×486) | Row with Mina `106:662` + Rahul `106:663`, hashes match | `reverify-shots/P01-community.png` | **PASS** — both photos render side by side, heads intact, copy below, clean |
| P02 hero | `21:45` hero-visual (560×420) | IMAGE fill `93ad26c5…`, captions + VACCINATION/COMPOUNDING/FRED badges present | `reverify-shots/P02-hero.png` | **PASS (with caption-contrast observation)** — photo + badges render; bold H1 "Your next chapter starts here." runs across dark hair, "starts here." loses contrast (same class as the P01 finding — design decision, see below) |
| P03 hero | `22:62` hero-visual (560×420) | IMAGE fill `fd7d9b3a…`, captions present | `reverify-shots/P03-hero.png` | **PASS (with caption-contrast observation)** — photo renders; "Skills that make a difference." — "difference." crosses dark hair, reduced contrast at right end; "Find your people. Find your fit." — "fit." touches the hair edge |
| P08 hero | `32:400` hero-visual (560×420) | IMAGE fill `10773d31…`, 3 captions present | `reverify-shots/P08-hero.png` | **PASS** — flat-lay renders, all caption lines readable on the light table/shelves |
| P08 trust | `32:451` trust-photo (480×320) | IMAGE fill `5bef2d14…`, caption present | `reverify-shots/P08-trust.png` | **PASS** — workwear photo renders, caption readable on white, clean |
| M1 welcome-hero-photo | `145:1764` (358×246) | IMAGE fill `03953ef7…`; caption pill `145:1765` 240×32, text 202×16 at x=23, dot 8×8 at x=15 → text ends 225/240 (15px right padding, no clipping in read-back) | `reverify-shots/M1-welcome.png` | **PASS** — photo renders; navy pill with white text "People at the heart of pharmacy." fully legible, no clipping |

### Flagged visual items (design decisions for the coordinator — NOT changed)

- **(a) P01 hero caption "People at the heart of pharmacy."** — CONFIRMED as flagged: re-viewed the existing `asset-shots/p01-hero.png` (fixer's shot, no change since — hashes unchanged). The bold caption's tail "pharmacy." sits on the subject's dark hair and is hard to read (navy bold on dark hair); the smaller grey "Photo: …" line above stays readable. Same pattern on P02 ("Your next chapter starts here." — "starts here." over hair) and P03 ("Skills that make a difference." — "difference." over hair). A follow-up could put the caption on a white pill/scrim or move it over the white coat; that is a design decision, not part of this sweep.
- **(b) M1 caption pill (240px for the 31-char caption)** — read-back: NO clipping (text 202px + 23px left offset incl. dot = ends at 225 of 240). **Visual verdict: PASS** — `reverify-shots/M1-welcome.png` shows the navy pill with white text fully legible, comfortable padding both sides. Not a defect; no action.

## Group 3 — 10 NOT VERIFIED public screens

| Screen | Node | Read-back | Screenshot | Verdict |
|---|---|---|---|---|
| P37 — Set new password | `41:681` (1440×1095) | Title "Set a New Password", labels "New Password"/"Confirm New Password", submit "Reset Password" all present. "Passwords do not match" present. **"Failed to reset password. The link may be invalid or expired." — NOT FOUND anywhere on the screen** (full-text search for "fail": 0 hits). 36 texts, 0 overflow, slack 0. | `reverify-shots/P37.png` | **FAIL (bounded)** — second error state not drawn. The screenshot shows only the "Passwords do not match" error line. Note: fix-public.md and the senior report both claimed this error verified — live read-back contradicts that; it is absent from the file now. Fixer: draw the "Failed to reset password. The link may be invalid or expired." error state (code source as cited in fix-public.md §P37). |
| P39 — Privacy policy | `42:494` (1440×2175) | Hero "Your privacy matters." / "How ChemistTasker handles and protects your information." present. 56 texts, 0 overflow, slack 0. | `reverify-shots/P39.png` | **PASS\*** — renders clean, no clipping/overlap. Body paragraphs still UNVERIFIED (source `InformationVisibility`, @chemisttasker/shared-ui, not in repo) — standing partial status, unchanged. One pre-existing observation: a small violet annotation line "NEW IN #281 — referee-privacy paragraph (2nd paragraph above)" renders in the body flow; record-only, not a fail. |
| P40 — Account deletion | `43:545` (1440×1442) | Hero "Your account. Your choice." / "Find out how to request account deletion and what happens next." present. 43 texts, 0 overflow, slack 0. | `reverify-shots/P40.png` | **PASS\*** — renders clean, no clipping/overlap. Body (`AccountDeletionInformation`, same package) still UNVERIFIED — standing partial status, unchanged. |
| P41 — Contact | `43:613` (1440×1606) | H1 "Let's talk pharmacy.", form (name/email/subject/message, "Send message"), access-request variant below, footer. 47 texts, slack 0. The 1 overflow flag (`43:657`, 576w vs 560 avail) is a false positive — the caption renders on one full line in the screenshot. ("Contact" as a bare word occurs nowhere as a text node; the H1 is "Let's talk pharmacy." — not a defect.) | `reverify-shots/P41.png` | **PASS** |
| P42 — Publishing workspace | `43:689` (1440×1500) | Main hero now has eyebrow "ChemistTasker publishing" + "Visit the community" button; no-access state present ("Your publishing workspace", "Request access"/"Sign in"); tabs, draft card, moderation/team panels, empty state. 48 texts, 0 overflow, slack 0. | `reverify-shots/P42.png` | **PASS** — §15.2b item CLOSED (read-back + screenshot). |
| P43 — Accept invite | `43:757` (1440×785) | H1 "Your perspective belongs here.", "Accept invitation" present. **Screen 785 tall vs content bottom 904 — 119px short; `clipsContent: true`.** | `reverify-shots/P43.png` | **FAIL** — footer bottom clipped (copyright row not visible in the render); "Done: 'Welcome to the publishing team.' — …" state line half-cut at the section/footer boundary; Loading/Unavailable annotation `69:649` ("Checking your account…" / "Reconnect account") sits at y=802, hidden behind the footer. Fixer: grow the screen to the true content bottom (904) and re-flow so all states are visible; re-verify with a fresh screenshot. |
| P44 — Share QR | `43:807` (1440×1006) | Subtitle, "Copy link", disclaimer, invalid line all present. 31 texts, 0 overflow, slack 0. | `reverify-shots/P44.png` | **PASS** |
| P46 — Reference questionnaire | `43:931` (1440×1743) | H1 "Reference questionnaire", "Send reference", collapsed header (logo + "Need help?" only). 42 texts, 0 overflow. Slack −6px (max child bottom 1749) — invisible in the render, nothing clipped. | `reverify-shots/P46.png` | **PASS** — field labels still UNVERIFIED (refereeFields, shared-core) — standing status, SPEC NOTE present. |
| P48 — Dashboard gate | `43:1053` (1440×959) | Invented line "Checking which workspace your account can open." confirmed ABSENT. 32 texts, 0 overflow, slack 0. | `reverify-shots/P48.png` | **PASS** |
| P49 — 404 | `43:1105` (1440×882) | Sub "The link may have changed. Find pharmacy shifts, explore talent or return to ChemistTasker.", "Back to home" + "Find shifts" present. 31 texts, 0 overflow, slack 0. | `reverify-shots/P49.png` | **PASS** — header/footer discrepancy stands (recorded open item, not a fail). |

## Group 4 — Mobile M86, M87, M88, M89, M90, M92, M93

| Screen | Node | Read-back | Screenshot | Verdict |
|---|---|---|---|---|
| M86 — Organisation profile | `27:1566` (390×384) | "?billing=1" subtitle present verbatim (record-only); 14 texts, 0 overflow, slack 0; hero tab bar `11:69`, bottom = screen height. | `reverify-shots/M86.png` | **PASS** — subtitle, Billing button, More-active tab bar all render clean. |
| M87 — Organisation invite | `27:1600` (390×342) | "Capabilities" note absent (moved to SPEC NOTE); 14 texts, 0 overflow, slack 0; More-active. | `reverify-shots/M87.png` | **PASS** |
| M88 — Organisation pharmacies | `27:1633` (390×313) | 13 texts, 0 overflow, slack 0; hero tab bar (Pharmacies centre, + disc — hero-active, correct). | `reverify-shots/M88.png` | **PASS** |
| M89 — Organisation billing | `27:1665` (390×394) | Subtitle gone; GM-16-W02 contradiction annotation present (record-only); 14 texts, 0 overflow, slack 0; More-active. | `reverify-shots/M89.png` | **PASS** |
| M90 — Organisation More | `27:1698` (390×343) | 13 texts, 0 overflow, slack 0; subtitle ""; hero tab bar, bottom = screen height. | — (quota) | **PASS\*** — read-back only; screenshot owed. |
| M92 — Admin pharmacies | `27:1780` (390×276) | 12 texts, 0 overflow, slack 0; hero tab bar, bottom = screen height. | — (quota) | **PASS\*** — read-back only; screenshot owed. |
| M93 — Admin More | `27:1812` (390×343) | 13 texts, 0 overflow, slack 0; subtitle ""; hero tab bar, bottom = screen height. | — (quota) | **PASS\*** — read-back only; screenshot owed. |

## Group 5 — 23 PASS* public screens (read-back only)

**NOT STARTED — quota.** The Figma limit was hit again during Group 4 and the one sanctioned retry was already spent, so no Group 5 calls were made. Prepared and ready for a fresh session (after the daily quota resets): probe script `full-pass/reverify-g5-pub.js` + shot list below.

Count note: the task lists 23 PASS* public screens. Deriving from the senior reports, the set is the screens that were never a copy-FAIL item, never NOT VERIFIED, and never FAIL — the copy-FAIL set (§3, "14 screens", though its table lists 15 rows) ∪ the 10 NOT VERIFIED ∪ P06/P07. Enumerating that derivation gives **22** screens: P03, P04, P05, P08, P12, P13, P14, P15, P22, P23, P24, P25, P26, P27, P28, P29, P30, P33, P34, P35, P36, P38. The 23rd is unresolved from the reports (most likely P14, whose tip-2 screenshot was lost — but P14 was re-screenshotted in Group 1 of this sweep and PASSES, so it should not be re-owed; or a one-screen difference in how the 14/15 copy-FAIL rows are counted). **Coordinator to confirm the 23rd screen.** The prepared probe covers the 21 derived screens excluding P14 (already closed in Group 1); node IDs: P03 `22:44`, P04 `32:143`, P05 `32:214`, P08 `32:372`, P12 `34:335`, P13 `34:402`, P15 `35:338`, P22 `37:338`, P23 `37:412`, P24 `37:489`, P25 `38:386`, P26 `38:550`, P27 `38:468`, P28 `38:607`, P29 `40:402`, P30 `40:494`, P33 `41:450`, P34 `41:512`, P35 `41:573`, P36 `41:626`, P38 `43:496` (all 1440 wide).

## Group 6 — 47 mobile-B screenshots owed

**NOT STARTED — quota.** Same as Group 5: no calls made; probe script `full-pass/reverify-g6-mob.js` is ready.

Count note: the task lists 47. My evidence-based derivation: M58–M115 is 58 screens; 16 already have a VIEWED screenshot across the fixer / senior / repair passes (M62, M71, M75, M82, M83, M84, M91, M94, M95, M103, M106, M110, M112, M113, M114, M115) — leaving **42 owed**, of which 7 are the Group 4 screens (M86–M90, M92, M93; 4 screenshotted in this sweep, 3 read-back only) and 35 are the Group 6 probe set (M58–M61, M63–M70, M72–M74, M76–M81, M85, M96–M102, M104, M105, M107–M109, M111). The 5-screen gap vs the task's 47 is unresolved from the reports (likely a different count of which earlier screenshots count as evidence). **Coordinator to confirm whether the owed set is 42 or 47 and which 5 screens differ.** Node IDs for the 35: M58 `27:684`, M59 `27:703`, M60 `27:718`, M61 `27:730`, M63 `27:770`, M64 `27:798`, M65 `27:812`, M66 `27:827`, M67 `27:840`, M68 `27:852`, M69 `27:864`, M70 `27:876`, M72 `27:910`, M73 `27:922`, M74 `27:934`, M76 `27:1010`, M77 `27:1042`, M78 `27:1074`, M79 `27:1106`, M80 `27:1138`, M81 `27:1170`, M85 `27:1534`, M96 `27:1935`, M97 `27:1980`, M98 `27:2016`, M99 `27:2048`, M100 `27:2080`, M101 `27:2112`, M102 `27:2144`, M104 `27:2221`, M105 `27:2260`, M107 `27:2344`, M108 `27:2376`, M109 `27:2408`, M111 `27:2476`.

## Summary

| Group | Done | Still owed |
|---|---|---|
| 1. W36 + P14 | W36 read-back + 3 shots (FAIL — offers-panel overflow); P14 read-back + 2 shots (PASS); P07 wrapper hero verified (PASS, §15.2a closed) | W36 fixer repair + re-verify of the offers panel only |
| 2. Asset screenshots (7) | 7/7 shots viewed (5 fresh + P01 hero via fixer's existing shot + 2 on retry) — all PASS; caption-contrast observations on P01/P02/P03 recorded as design decisions; M1 pill PASS (no clipping) | None — group closed |
| 3. NOT VERIFIED public (10) | 10/10 read-back + screenshots viewed: 7 PASS, 2 PASS* (P39/P40 body unverified — standing status), 2 FAIL (P37 missing error state; P43 screen 119px short, footer/Done/Loading clipped or hidden) | P37 + P43 fixer repairs + re-verify |
| 4. Mobile M86–M93 (7) | 7/7 read-back; 4/7 screenshots viewed (M86–M89 PASS); M90/M92/M93 read-back only | 3 screenshots (M90, M92, M93) |
| 5. PASS* public (23) | 0 — not started (quota; one retry spent) | 22 derived screens (+ 1 unresolved count item); probe script ready |
| 6. Mobile-B screenshots (47) | 0 — not started (quota; one retry spent) | 35 probe screens + 3 Group 4 screenshots; count discrepancy 42 vs 47 to confirm |
