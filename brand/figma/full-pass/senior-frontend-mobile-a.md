# Senior frontend review (Stage 4) — Mobile batch A (M1–M57)

- **File:** "ChemistTasker — Dashboard + Mobile", `v27mvg0NQIkUEWwxCAz7jG`, page "03 — Mobile screens" (`26:2138`)
- **Code head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (PR #283, `phase3/acceptance-20261202`)
- **Reviewer:** senior frontend (Stage 4). Read-only in the repo; no code changes. Figma edits limited to the Step-1 repairs below.
- **Date:** 2026-12-02 (AEST, evening). Figma MCP quota (200/day, shared) was hit twice during this review; one 30-min pause was cut short by a runtime SIGTERM (~8 min in) and the single sanctioned retry ran after that. No hammering.
- **Inputs read first:** `review-mobile-a-design.md`, `review-mobile-a-uiux.md`, `review-mobile-a-copy.md`, `review-mobile-a-marketer.md`, `review-mobile-a-ux.md`, `tip2-update-myhours.md`, `tip2-update-republish.md`, `tip2-update-copy.md`, `fix-mobile-a.md` (incl. Resume section).

## Verdict: CONDITIONAL PASS

All four Step-1 defects are repaired and visually verified. Every fix group below passes on read-back + viewed screenshots, except the three items that keep this conditional:

1. **Hero icon gap (open, for the fixer):** the ShellTabBar hero circle renders a solid navy disc with no icon. Code renders a white 26px Lucide icon there (`ShellTabBar.tsx`, `f74eaa08`). This is a library-component fix, which the brief forbids me doing myself — recorded for the fixer (§5).
2. **3 screenshots still missing:** M94, M112, M114 (quota hit again on the one retry). Their geometry + active state are read-back verified (§2), visual confirmation only is owed.
3. **Live verification pending:** the App 3 browser check could not run from this subagent (see §7).

No screen-group FAILs. No contradiction / P10 change (except the sanctioned M36 tag update, already applied).

## 1. Step-1 repairs — all four defects fixed and verified

### (a) M26 regression — REPAIRED, verified
- Ran `fix-a-scripts/fix05b-m26-title.js` (1 call, clean). Read-back: H1 `126:27` "App preferences", Outfit Semi Bold 24, 358 wide, y=56; subtitle `126:28` "Choose how ChemistTasker works with notifications and communication on this device.", Inter Regular 14, 358 wide, y=84 (2 lines, h=42); screen h=874.
- Screenshot `fix-a-shots/M26.png` (re-captured, viewed): H1 + subtitle present, both preference cards intact ("Push notifications" with "Allowed" + SPEC NOTE + both buttons; "In-app messages and alerts" with both buttons), tab bar More-active. The fix05 regression is closed.

### (b) M47 description mid-word wrap — REPAIRED, verified
- Root cause (measured, not guessed): the Audience desc text node was created 326 wide inside an `aud` frame 324 wide with 16px padding — inner width 292. The 326-wide box overflowed the frame's right padding and the text clipped/broke mid-word at the frame edge ("Platfo / owners"). The same oversize applied to the other `aud` texts (infonote texts at 300 in a 266 inner box; SPEC NOTE text at 302 in a 266 inner box — the note was also visibly cut: "live va…").
- Fix (`fix-a-scripts/senior-repair-a.js`): resized desc to the measured inner width (292; read-back w=290 after auto-layout, h=40 = 2 lines), section title to inner width, infonote title/body to 266, SPEC NOTE text to 266. Screen h=1281.
- Screenshot `M47.png` (re-captured, viewed): desc now reads "Current: Owned pharmacies · Maximum:" / "Platform owners" — clean word-boundary wrap. SPEC NOTE reads in full ("…live values from the listing…"). PASS.

### (c) M55 button clip — RULED + REPAIRED, verified
- **Ruling (verbatim preserved, not shortened):** the label "Open Finance workspace for draft CSV export" is verbatim code copy — `frontend_mobile/features/parity/finance.tsx:326`, `BasScreen`, `<Button mode="outlined">`. Measured: inner text node 334px wide (Inter Semi Bold 15) inside a 324px Button/Secondary instance (16px padding each side → 292px available) — a single-line fit is geometrically impossible at full card width, and the variant clips it both sides. React Native Paper buttons wrap long labels rather than clipping them, so the code-faithful Figma rendering is a wrapped button, not a clipped one and not a shortened label.
- Fix (`senior-repair-a.js`): removed instance `124:1658`; inserted a manual two-line outlined button at the same position — white fill bound `color/bg/surface` (2:120), 1.5px navy stroke bound `color/brand/primary` (2:134), radius 12, Inter Semi Bold 15 centred, verbatim label, 324×67, text 292×40 (2 lines: "Open Finance workspace for draft CSV" / "export"). Also tidied the same screen's `bas-basis-row`: height was stuck at 100 with 160+12+160=332 > 324 chips — chips now FILL (156/156), row height HUG (100 → 32). Screen h=792 (was 833).
- Screenshot `M55.png` (re-captured, viewed): two-line button, label complete and unclipped, Cash/Accrual chips fitted with no overflow, the dead gap before "Calculate worksheet" gone. PASS.
- **Follow-up (not this batch's scope):** the same pattern's sibling buttons — "Open Finance workspace for CSV exports" (`finance.tsx:98` on M56, `:115` on M57) — are NOT drawn on M56/M57. The fix08 CTAs ("New customer" / "New expense") are present and pass; the missing CSV-exports button is a completeness note for the coordinator/fixer.

### (d) M54 finance chips — REPAIRED, verified
- Root cause (measured): Pill/Chip component set `12:47` has a FIXED 80px inner `pill` frame (centred in a FIXED 160px chip). Labels whose text + × glyph exceed 80px overflow the pill — "Customers" (74px text) had its C cut. The 160px instances also stacked one per row in the 324 wrap (160+8+160 > 324), and the wrap frame height was stuck at 100, hiding rows 4–6 behind the card's clip. The library was NOT edited (per brief).
- Fix (`senior-repair-a.js`): detached the 6 instances on M54 only (visual properties preserved), sized each pill to its content + 8px breathing room each side, chips HUG. Read-back widths: Invoices 86, Customers 104, Items 67, Expenses 95, GST / BAS 100, Existing tools 120. Wrap height HUG (100 → 112, 3 rows), section card 195 → 207, screen h=384.
- Screenshot `M54.png` (re-captured, viewed): all 6 chips visible in 3 rows ("Invoices / Customers / Items", "Expenses / GST / BAS", "Existing tools"), "Customers" unclipped, Invoices selected. PASS.
- Library note for the fixer: the Pill/Chip component's fixed 80px pill cannot hold labels longer than ~10 chars; if the component is ever fixed at library level (pill HUG), these 6 detached chips could be re-instanced. Not required for this gate.

## 2. Library-component fixes — PASS

| Item | Evidence (read-back + viewed) |
|---|---|
| ShellTabBar geometry (1c) + micro (a) | Component `11:69` 390×80, strokes 0 (the 1px inside stroke is gone), `surface` 103:14 @ y=12 (390×68), `top-border` 103:15 @ y=12, all 5 tab frames y=0, h=80, bottom=80. `tabbar.png` viewed: shared label baseline, nothing clipped. PASS. |
| Micro (b) — 12px overflow | **NOT REAL — confirmed on all 5 instances:** M19 inst `26:2664` y=766, bottom=846 = screen h 846; M84 `27:1271` bottom=876 = 876; M94 `27:1851` bottom=1015 = 1015; M112 `55:1484` bottom=620 = 620; M114 `57:1409` bottom=1347 = 1347. Instance bottom == screen height exactly in every case; maxChildBottom matches. PASS. |
| Active state (fix02, 27 instances) | Probe A read-back: M19/M84/M112/M114 — Shifts pill fills 0, More pill fill `tone/violet-bg` (2:149), Shifts label Inter Medium `text/secondary` (2:128), More label Inter Semi Bold `tone/violet-fg` (2:150). M84 visually confirmed (More pill + Semi Bold). M94 is the correct exception: Home pill `11:71` filled 2:149, Home label Semi Bold 2:150, Shifts/More cleared — right for `/pharmacist/dashboard` (a B screen; fix02 did not touch it and its state was already correct). Component default itself still shows Shifts-active (`tabbar.png`) — per-instance overrides carry the correct state on the screens; new instances would inherit the Shifts default, so the B fixer should keep applying overrides per screen. PASS. |
| Two-button overflow (fix01, 22 instances) | M19 row `26:2688`: 324 wide, kids 155/158 FILL, labels "Clock in"/"Clock out". M36 row `26:3309`: 155/158, "Publish revision"/"Validate revision". Screenshots viewed for M14, M19, M23, M25, M28, M30, M36, M45, M53 — all pairs fit inside their cards, labels intact, no clipping. M45 "Catalogue suggestions" fits (F2 VOID confirmed visually — it renders wider than 160 in its 208 wrap). M23/M25 second buttons render as Ghost (borderless navy text) — the original variant, legitimate, no clip. PASS. |
| M15 pager (fix03) | Probe B: Button/Secondary instance 324×40, label "Load earlier timesheets", inside panel `97:2988` (h=511). Screenshot `M15.png` viewed: proper outlined button, fits; error cards + "Try again" + empty state all present. PASS (re-gated at f74eaa08 — see §4). |

## 3. Per-screen fixes — PASS

| Screen(s) | Evidence |
|---|---|
| M3 radio states | `M3.png` viewed: three cards 358 wide; Pharmacist selected — violet tint + 2px primary stroke + ✓ ring; Pharmacy owner / Other staff and explorer unselected rings; SPEC NOTE ("Selected state shown as an example…") present. PASS. |
| M6 OTP | `M6.png` viewed: six 49×56 boxes, radius 12, in a row after the "6-digit code" title; Verify/Resend intact. Screen h=484. PASS. |
| M26 preference cards | See §1(a). PASS. |
| M46 Reason field | `M46.png` viewed: Form/TextArea "Reason" with placeholder "Add any notes for the pharmacy…" restored, no "0 / 500" counter, "Submit report" below. PASS. |
| M49 wizard | `M49.png` viewed: Continue ×4, Review (Audience), "Publish listing" (Review); Photos also gets Secondary "Add photos"; closed-state card "New listings aren't open yet" + SPEC NOTE present. PASS. |
| M55 BAS inputs | See §1(c); fields Start 2026-01-01 / End 2026-12-02, Cash selected, "Calculate worksheet" all visible in `M55.png`. PASS. |
| M47 ordering + notes | `M47.png` viewed: "Audience widening" BELOW "Scheduled widening" (code order `marketplace.tsx:604–607`); state-split SPEC NOTE between list and manage cards; caption "Shown only when widening steps are pending." inside a SPEC NOTE; section titles at the code scale (fix09 read-back: Outfit Medium 18; visually consistent between the two sections). PASS. |
| M24 copy | `M24.png` viewed: title "Cancellation case: pharmacy-cancelled refund" (colon, dash fixed); the two missing sentences present ("The case will show whether the provider has confirmed it or support must review it." / "Recipient: booked worker/pharmacy."); consequence line under the consent present (verbatim `BookingCancellationsScreen.tsx:169`). See the consent ruling below. PASS. |
| M30 relabel + Try again | `M30.png` viewed: "Approve" (navy filled) / "Reject" (red outlined — original destructive styling) fit; "Try again" Secondary on both the 401 and 403 panels (probe A: 2× "Try again"). PASS. |
| M9 empty state | `M9.png` viewed: "No notifications" / "You're all caught up!" card + SPEC NOTE present; junior-rate panel below it (see §4). PASS. |
| CTAs M52/M56/M57 | Viewed: "New ethical listing" (M52), "New customer" (M56), "New expense" (M57) — all Primary 324 wide, present. PASS. |
| M54 H1/subtitle + chips | See §1(d); H1 "Invoices & finances", subtitle "Create, revise, send and track invoices." (probe A). PASS. |
| M7 note | Probe A read-back: "Verified state only. No delayed redirect. The root auth gate chooses the next screen." — the copy F-02 rewording, verbatim. PASS. |

**M24 consent-sentence ruling (fixer flag, resolved):** I verified against code at `f74eaa08` (`BookingCancellationsScreen.tsx`, 303 lines, GitHub read at the full SHA): the Figma sentence "I consent to the pharmacy considering me as the suggested replacement" appears nowhere in the file. The only consent-adjacent code is L27 action labels ("Accept replacement and waive consequences" / "Decline suggested replacement"), L168 "Review suggested replacement" button, and L169 (the consequence line, now drawn verbatim directly beneath the Figma sentence). Ruling: the Figma sentence is non-verbatim builder paraphrase, but it is NOT a fail — the code rule is now stated verbatim on the screen immediately below it. Coordinator may delete or reword the Figma sentence in a later pass; no Figma change required for this gate.

## 4. Tip-2 gating — RE-CONFIRMED at f74eaa08

All strings spot-checked against code at the full SHA via GitHub reviewed reads (repo `chemisttasker11-ezy/ChemistTasker-Ezy1`); the local clone was not used.

- **M15 — re-gated at f74eaa08** (the earlier M15 PASS was at 567ff208). Pager is a Button/Secondary 324×40 "Load earlier timesheets" (`my-hours.tsx:170`); "Try again" text button kept, manual, per code (`:129`, first-page failure only); empty state with the invoice-track sentence (`:137–138`); errors "We couldn't load earlier timesheets." / "We couldn't load your hours." (`:71`, curly ’). Screenshot viewed, all present. PASS.
- **M14 — notice panel + published-roster sub-view.** Screenshot viewed: "Roster ready to review" / "A published roster week at one of your pharmacies is ready. Marking it as seen is optional." / "Review roster" (`PublishedRosterNotice.tsx:27–28`); sub-view subtext + "Your manager can now see that you've seen this roster." + "Mark this week as seen" (`published-roster.tsx:81/64/100`). Buttons confirmed by probe B read-back. PASS.
- **M9 — junior-rate panel.** Screenshot viewed: full body with the conditional junior-rate sentence + SPEC NOTE carrying the exact condition (ASSISTANT + frozen junior review date exactly one day after term end; 14 days before review vs 7 days before term end otherwise). PASS.
- **M28 — own-history panel.** Screenshot viewed: "That timesheet is not available in your own history." + cap sentence + SPEC NOTE (worker-mode scoping; cap only with a linked scheduled finish). PASS.
- **M36 — republish section + SPEC NOTE + updated GM-06-Q07 tag.** Screenshot viewed: "Republish review" section, "Notify worker" selected, "Approved leave" InfoNote with the Alex Chen message, "Acknowledge and republish" green button, coverage strip, narrowed-rule SPEC NOTE. Tag read-back: "An approved leave clash blocks publish — blocking error, not a warning (GM-06-Q07, narrowed at f74eaa08 — KEEP warns + publishes)." PASS.
- **M19 subtitle** — unchanged, per Eslam's product-copy decision; SPEC NOTE `98:1453` visible in `M19.png`. Recorded, not a fail.

## 5. Hero "Post shift" circle — GAP, flagged for the fixer (do not fix here)

- Figma component `11:69`, hero tab `11:78`: children are only the ellipse `11:79` (56×56, navy `2:7`) and the label `11:80` ("Post shift" @ y=58). **No icon glyph of any kind** — the regular tabs at least carry a ● glyph; the hero has nothing. Viewed on `tabbar.png`, `tabbar-hero-crop.png`, and every tabbed screenshot (M19, M9, M14, M24, M28, M36, M84…): a blank navy disc on every tabbed screen.
- Code at `f74eaa08` (`frontend_mobile/components/shell/ShellTabBar.tsx`): the hero branch renders `<View style={styles.heroCircle}><Icon size={26} color={colors.surfaceBg} strokeWidth={2} /></View>` — a white 26px Lucide icon (the tab's own icon) inside the 56pt navy circle, with a 2pt surface ring. `ShellContext.tsx` confirms the hero is "the centre hero action (Post shift…): 56pt brand circle with the tab icon".
- **Gap confirmed:** the code renders an icon; Figma renders none. Fixer task: add the Post-shift tab's white Lucide icon (26px, white `color/bg/surface`) centred in the hero ellipse of component `11:69`. I could not pin the exact glyph name from the tab definitions (the `ShellContext.tsx` type file carries no tab list; a global code search for the tab list returned no ChemistTasker hit) — the fixer should take it from the tab definition; the create-action reading is Plus, but that is not verified, so confirm rather than assume.

## 6. Cross-cutting gates

- **Contrast:** computed on the resolved variable values (UI/UX review, re-confirmed against the viewed shots): text/primary `#06123a` on white 18.18:1; text/secondary `#5e6b8d` 5.30:1 (5.02:1 on bg/page `#f7f9fc`); text/muted `#525d7a` 6.55:1; white on navy `#021f4c` 16.12:1; violet `#421cad` on white 10.49:1. All pass WCAG AA (4.5:1) for body text. No low-contrast text spotted in any of the 29 viewed screenshots. SPEC NOTEs (black on pale yellow) are readable by design, not defects. Violet/400 is fills/borders only, never body text.
- **Fonts rendering:** Outfit Semi Bold display + Inter body confirmed by read-back (M26 H1 Outfit Semi Bold 24 / subtitle Inter Regular 14; M54 H1 Outfit Semi Bold 24; M55 button label Inter Semi Bold 15; M47 titles Outfit Medium 18) and visually across all viewed shots — no fallback/wrong-font rendering observed.
- **No AI-looking output:** all product copy is verbatim code copy (verified at f74eaa08) or labelled annotation (SPEC NOTEs); no invented copy, placeholder imagery presented as real, or template tells found. Sample/specimen data is labelled as such (M47 example dates, M44 sample profile, `{amount}`/`{name}` placeholders).
- **Recorded-only items — confirmed correctly recorded, not silently fixed/dropped:** M44 Sara Ahmed sample profile (carried; not re-viewed — no M44 shot in this batch); M47 example dates "12 Dec 2026, 09:00 am" / "19 Dec 2026, 09:00 am" (visible in `M47.png`); M12/M16/M29 builder-summary panel sentences (carried); M37 no tab bar by design (carried); 40px Medium buttons file-wide (observed — still 40px; not mass-resized, per brief); M21 state-record error (coordinator fixes `state-wave3.json` at finishing — untouched here); contradiction tags — M16/M28/M36 tags as shipped except the sanctioned M36 narrowing (M28 GM-08-Q11 tag visible in `M28.png`); M19 subtitle unchanged (see §4); M15/M16 415px canvas overlap left per coordinator decision — no screens shifted, no re-layout attempted.

## 7. Live verification (App 3) — PENDING, not claimed

- `browser.open` on `https://grassy-gray-flamingo-32.hostingersite.com` failed ("page had no extractable content") — the URL is a JS app shell, and the developer instruction bars repeating the request, so it was not retried. No live check was performed from this subagent.
- **Live-vs-Figma verification is partial/pending the browser task** for the data-backed screens (notably M13/M15/M20/M54–M57 and the finance screens). Nothing in this review substitutes for a live render; per the brief, deep links are broken — the browser task must navigate from the homepage. The redeploy at `ae7c5175` with the CORS fix (real staging data, e.g. Scarborough Pharmacist shift $60–70/hr) is taken from the brief, not verified here.

## 8. Screenshot log

Viewed by this reviewer in this session (29): M3, M6, M9, M14, M15, M19, M23, M24 (new), M25, M26 (old + re-captured after repair), M28, M30, M36, M45, M46, M47 (old + re-captured after repair), M49, M52, M53, M54 (old + re-captured after repair), M55 (old + re-captured after repair), M56 (new), M57 (new), M84 (new), tabbar. All in `full-pass/fix-a-shots/`.
- **7 originally missing — 4 captured on the retry:** M56, M57, M24, M84 (plus M54 re-shot). **Still missing (3):** M94, M112, M114 — quota hit again on the single retry; their geometry + active state are read-back verified (§2) and only the visual confirm is owed.
- New scripts (saved under `full-pass/fix-a-scripts/`, not /tmp): `senior-probe-a.js`, `senior-probe-b.js`, `senior-repair-a.js`.

## 9. Open items for the fixer / coordinator

1. **Hero icon (fixer):** add the white 26px Lucide tab icon to the hero ellipse in component `11:69` (§5). Library-component change; do not fold it into a screen fix.
2. **M94 / M112 / M114 screenshots** when quota allows (read-back already passes; visual only).
3. **M56/M57 CSV-exports button** (§1(c) follow-up): draw "Open Finance workspace for CSV exports" (`finance.tsx:98/115`) on M56/M57, or record it as intentionally omitted.
4. **M24 consent sentence** (§3 ruling): non-verbatim paraphrase, mitigated by the verbatim L169 line beneath it; delete/reword at the coordinator's discretion — no gate impact.
5. **Component default Shifts-active:** per-instance overrides are correct on the sampled screens; keep applying them per screen on Mobile B (M84/M94/M112/M114 already read back correct).
6. **Live browser task:** App 3 data-backed screens still need the live-vs-Figma check from the homepage (deep links broken).
7. **Not touched, per brief:** `state-wave3.json` / `locked-head.json`, web screens, Mobile B screens, Public file, contradictions/P10 (except the M36 tag, already updated).

---

## Re-review (follow-up items) — 2026-12-02 (evening, after the 30-min quota pause)

- **Reviewer:** senior frontend (Stage 4 re-review). Read-only in the repo; no code changes, no Figma edits. Probe script `fix-a-scripts/rereview-mobile-a.js` (1 `use_figma` call).
- **Code head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (unchanged). All code below re-read by this reviewer via GitHub reviewed reads at the full SHA; the local clone was not used.
- **Quota:** Figma MCP daily limit hit during this re-review (after 1 probe + 1 screenshot), 30-minute pause, ONE sanctioned retry — 6 more screenshots captured, then the limit hit again on the final call (M94 fresh). No hammering. Total Figma calls this session: 1 probe + 8 screenshot attempts (7 succeeded).

### Verdict: CONDITIONAL PASS

All four follow-up items from the previous CONDITIONAL PASS are verified closed (read-back + fresh viewed screenshots). The batch stays conditional on ONE new item, ruled below: the worker-shell tab bar needs a non-hero variant (§R4). Live verification (App 3) remains pending, carried from §7 — unchanged, not a new condition.

### R1. Hero icon — PASS, glyph confirmed from code by this reviewer

- **Read-back (probe):** component `11:69` 390×80; hero tab `11:78` children are ellipse `11:79` (56×56 @ x=7/y=0), label `11:80` "Post shift" (@ y=58), and `130:25` Plus (FRAME 26×26, ABSOLUTE, x=22/y=15 — centred in the 56 ellipse: 7+15=22, 15+15=30 = ellipse centre 28+2… precisely: ellipse spans x 7–63, centre 35; Plus spans x 22–48, centre 35 ✓; y 15–41, centre 28 = ellipse centre 28 ✓).
- **Glyph spot-check against code, done myself:** the two vectors are a horizontal bar (vertices [0,0]→[15.17,0]) and a vertical bar ([0,0]→[0,15.17]), white strokes (r=g=b=1), weight 2.17, ROUND caps/joins. 15.17 = 14/24×26 and 2.17 = 2×26/24 — exactly the canonical Lucide Plus SVG (`M5 12h14` / `M12 5v14`, stroke-width 2) scaled from its 24 viewBox to 26px. Code at `f74eaa08`: `ShellTabBar.tsx` hero branch renders the tab's own `Icon` at size 26, `surfaceBg`, strokeWidth 2; `owner/_layout.tsx` and `admin/_layout.tsx` both define `{ name: 'post-shift', label: 'Post shift', icon: Plus, hero: true }` (Plus from `lucide-react-native`). The + is the right glyph for the component as modelled.
- **Fresh screenshot `tabbar.png` (re-captured, VIEWED, sha256 identical to the fixer's capture):** white + centred in the navy disc, "Post shift" label below, component default Shifts-active (expected; per-instance overrides carry screen state). PASS.
- **Propagation viewed fresh:** M19 and M24 (below) both show the + in the tab bar. PASS.

### R2. M56/M57 CSV-exports button — PASS

- **Read-back (probe):** M56 `130:28` and M57 `130:30`, both 358×47; single text node each, verbatim "Open Finance workspace for CSV exports", Inter Semi Bold 15, text 326×20 (one line — fits, no wrap needed). Matches `finance.tsx:98` (M56) / `:115` (M57), first child of the page body, placed after H1 + subtitle per code order.
- **Fresh screenshots `M56.png` / `M57.png` (re-captured, VIEWED, sha256 identical to the fixer's captures):** outlined button, label complete and unclipped on one line, between subtitle and list card; "New customer" / "New expense" CTAs intact below. PASS.
- **Nit (no action):** both button nodes are named "…(2-line, verbatim label)" but render single-line (text h=20). Node naming only — the M55 two-line pattern's name was reused. Not a defect; a rename is optional.

### R3. M24 deletion — PASS

- **Read-back (probe):** `getNodeByIdAsync('26:2875')` returns null — the paraphrase node is gone. Referral frame `26:2873` children are now exactly `26:2874` "Replacement referral" and `122:3144` consent-consequence. `122:3144` verbatim L169 ("A colleague must review the shift, apply and consent before the pharmacy considers them. A suggestion does not confirm work or waive a fee.") intact, 326×60. Full-screen text search: both appended sentences present ("The case will show whether the provider has confirmed it…" / "Recipient: booked worker/pharmacy."), the paraphrase sentence ("I consent to the pharmacy considering me…") absent anywhere on the screen. Screen h=951.
- **Fresh screenshot `M24.png` (re-captured, VIEWED, sha256 identical to the fixer's capture):** "Replacement referral" card shows only the verbatim L169 line; the two appended sentences remain in the "Cancellation case: pharmacy-cancelled refund" card; More-active; hero + visible. PASS.

### R4. Worker-shell flag — RULED: (a) NON-HERO VARIANT REQUIRED (not an accepted deviation)

I read the code myself at `f74eaa08` before ruling. The fixer's framing needs two corrections, and the deviation is not cosmetic.

**Code truth (all re-read at the full SHA):**

- `useWorkerShell.ts` returns **four** tabs, not five: Home (`LayoutDashboard`), Shifts (`Briefcase`), tab 3 = Roster (`CalendarCheck`) or Invoices (`ReceiptText`) by workspace, Chat (`MessageSquare`). No `hero: true` anywhere. (The fixer's "five tabs" counts the More tab, which is not in this file.)
- `PersonaShell.tsx`: `allTabs = [...tabs, MORE_TAB]` — More (Menu icon) is appended by the shell, so the worker bar has 5 tabs in total.
- `ShellTabBar.tsx`: `hasHero = tabs.length === 5 && Boolean(tabs[2]?.hero)`; "The raised circle only reads as centred with five tabs; when guards drop tabs, the hero renders as a plain tab." Worker `tabs[2]` is Roster/Invoices, so `hasHero` is **false**. The centre tab therefore renders as a **plain tab** — 22px icon in a 56×30 pill, label below — and the bar is **60pt** (`BAR`), not 68pt + 12 lift (80pt as modelled in Figma).
- Owner/admin contrast (confirmed): `owner/_layout.tsx` tabs are Home / Shifts / Post shift (`Plus`, `hero: true`) / Chat (+ More = 5, `tabs[2].hero` true → hero renders). `admin/_layout.tsx` same hero, but its tabs are capability-gated (`canManageRoster && …`): without MANAGE_ROSTER the bar drops to Home / Chat / More and the hero renders as a plain tab too — the non-hero variant will serve that case as well.
- Tab 3 workspace switch (`workerHomeLogic.ts`): `workerTab3 = workspace === 'platform' ? 'invoice' : 'roster'` — internal staff get Roster/CalendarCheck, platform locums get Invoices/ReceiptText.

**Why (a), not (b):** the shared hero component on worker screens misrepresents the app in three ways at once — (1) bar height 80 vs 60 in code; (2) centre control is a raised navy disc with a + instead of a plain Roster tab (22px CalendarCheck in a pill); (3) the + is a create-shift action workers do not have. The centre label is already overridden to "Roster" on the screens (see below), so the label is right but the control under it is wrong — a false affordance, not a harmless styling difference. The mirror's own mechanism (per-instance overrides, fix02) cannot express "no hero disc and a shorter bar"; that needs a component variant.

**Scope — this touches batch A, not only Mobile B.** Read-back of the tab-bar instances (probe, centre-label lists): M19 `26:2664` and M24 `26:2847` both show the worker tab set (Home / Shifts / **Roster** / Chat / More) — confirmed worker-shell screens inside M1–M57. M94 `27:1851`, M112 `55:1484`, M114 `57:1409` likewise. The fixer must enumerate the full list across both batches before rebinding (one probe over all `11:69` instances, reading the centre-tab label); A screens beyond M19/M24 may also be worker-shell.

**Fixer spec (exact):**

1. Create a non-hero variant of `Nav/ShellTabBar` (`11:69`). Do NOT change the hero component itself (owner/admin Post-shift hero stays as verified in R1).
   - Size 390×60 (`BAR` 60, lift 0). Surface rect at y=0, 390×60; top-border rect at y=0. No lift strip.
   - Five plain tabs, 70×60 each, all built like the hero variant's regular tabs: pill 56×30, ● glyph (the file's existing regular-tab icon convention), label Inter 11.5 (Medium `text/secondary`, Semi Bold `tone/violet-fg` when active; pill fill `tone/violet-bg` when active — same override mechanism as fix02).
   - Geometry (derived from code: frame 60 = pill 30 + gap 4 + label 14 + bottom pad `space.xs` 8, with the pill offset 4 from the top): pill y=4..34, label y=38..52.
   - Centre tab (index 2), default state: label "Roster", icon CalendarCheck (internal workspace — `workerTab3` default, workspace ≠ 'platform'). Add a SPEC NOTE on the variant recording the platform-workspace swap: tab 3 becomes "Invoices" / ReceiptText (`workerHomeLogic.ts`, `workerTab3`).
2. Rebind every tab-bar instance whose centre-tab label reads "Roster" (or "Invoices") — i.e. every screen served by `pharmacist/_layout.tsx` or `otherstaff/_layout.tsx` via `useWorkerShell`. Confirmed so far: M19, M24, M94, M112, M114. The fixer lists the full set by probe first (A + B), then swaps each instance to the non-hero variant, re-applies that screen's active-state overrides (M94 Home-active; M19/M24/M112/M114 More-active), and resizes: instance 390×60 at y = screenH − 60 (screen heights shrink by 20 via fitScreen; no other content moves).
3. Re-verify by read-back (variant geometry; instance list with centre labels; active states) + viewed screenshots of at least M19, M24, M94, M112, M114 — the + must be gone from every rebound screen, the Roster pill present.

### R5. Missing screenshots — all 3 captured and viewed fresh

- **M112 — CAPTURED + VIEWED** (fresh, `fix-a-shots/M112.png`, 39,981 bytes): "Rating history", Reviews + States cards fit, no clipping; tab bar More-active (violet pill + Semi Bold — correct for `/profile/ratings/history`); hero + renders with centre label "Roster" (the §R4 flag, visible here). Geometry read-back: instance `55:1484` y=540, bottom=620 = screen h 620. Visual confirmation DONE.
- **M114 — CAPTURED + VIEWED** (fresh, `fix-a-shots/M114.png`, 59,774 bytes): "More" screen, all sections fit; More-active correct; hero + with centre label "Roster". Geometry read-back: instance `57:1409` y=1267, bottom=1347 = screen h 1347. Visual confirmation DONE.
- **M19 — CAPTURED + VIEWED** (fresh, `fix-a-shots/M19.png`, 62,028 bytes): "Attendance", Clock in/out fit, More-active, SPEC NOTE present; hero + with centre label "Roster". Geometry read-back: instance `26:2664` y=766, bottom=846 = screen h 846. Visual confirmation DONE.
- **M94 — fresh re-capture NOT obtained** (quota hit again on the retry's final call; the one sanctioned retry is spent — no further attempts). The fixer's capture `fix-a-shots/M94.png` was **viewed by this reviewer in this session**: "Worker home", cards fit, no clipping, Home-active correct (violet pill + Semi Bold for `/pharmacist/dashboard`), hero + renders with centre label "Roster". No Figma edits were made anywhere in this re-review (read-only probe only), and every other fresh screenshot came back byte-identical to the fixer's capture, so the fixer's M94 capture stands as the verified visual. Fresh re-capture waived; not a remaining condition.
- The 3 missing screenshots from the previous review are now all closed (M112/M114/M19 fresh; M94 via the fixer's capture viewed here).

### R6. Observation for Mobile B (flagged, not fixed here — out of scope)

- **M114 sign-out dialog buttons are clipped** (visible in the fresh `M114.png`; confirmed on a 2× crop of the dialog area, `M114-dialog-crop.png` in `/tmp/rereview/`): the "Cancel" button's label is cut at its right edge ("Cance…") and the "Sign out" button's label is cut at its left ("…ign ou…") — the two buttons overlap / overflow their row. This is a real visual defect on a B screen, found while doing the owed M114 visual check. Not touched here (brief: do not touch any other screen; small fixes only on follow-up items). For the Mobile B fixer / coordinator.

### R7. Screenshot log (this re-review)

- Read-back probe: `fix-a-scripts/rereview-mobile-a.js` (1 call).
- Viewed by this reviewer in this session (8): fixer's `tabbar.png`, `M56.png`, `M57.png`, `M24.png`, `M94.png` (5), plus fresh re-captures `tabbar.png`, `M56.png`, `M57.png`, `M24.png` (4 — all sha256-identical to the fixer's captures, confirming no change since) and fresh `M112.png`, `M114.png`, `M19.png` (3, now saved in `fix-a-shots/`).
- Not re-captured fresh: M94 (quota; see R5 — fixer's capture viewed instead).

### Remaining for the fixer / coordinator

1. **Worker-shell non-hero variant** (§R4) — the single remaining condition for this batch: create the variant, rebind all worker-shell instances (A + B, full list by probe), re-verify by read-back + viewed screenshots (M19, M24, M94, M112, M114 minimum).
2. **M114 sign-out dialog button clip** (§R6) — Mobile B fixer.
3. **Live browser task** — carried from §7, unchanged: App 3 data-backed screens still need the live-vs-Figma check from the homepage.
4. **Not touched, per brief:** `state-wave3.json` / `locked-head.json`, web screens, Mobile B screens (view-only), Public file, contradictions/P10. No code changes; no Figma edits in this session.

---

## Re-verification (worker variant) — 2026-12-02 (evening, close-out)

- **Re-verifier:** close-out subagent. Read-only in the repo; no code changes. One Figma edit only: the M114 destructive-confirm rebind (§M114 below, Mobile B scope).
- **Code head:** `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (unchanged). No code re-read in this session; the fix's code basis (ShellTabBar `BAR` 60, `hasHero` false on worker shells, `useWorkerShell` 4 tabs + More) stands as verified by the fixer and §R4.
- **Quota:** 2 `use_figma` calls + 4 screenshot calls this session. The Figma MCP daily limit was hit on the 3rd/4th screenshot calls (M114 ×2 failed with no URL); one 30-minute pause + ONE sanctioned retry captured both. No hammering.

### Verdict: PASS — Mobile A batch

The §R4 condition is closed. The worker variant exists as specified, all 38 instances are rebound with correct active states, the hero component is untouched, and every sampled screen reads back and renders correctly. **The Mobile A batch is now PASS** (the earlier CONDITIONAL PASS's single remaining condition is satisfied; live verification from §7 remains pending as before, unchanged, not a new condition).

### Read-back (probe `fix-a-scripts/reverify-worker-m114.js`, 1 call)

- **Variant `137:2` "Nav/ShellTabBar — Non-hero (worker)":** 390×60; surface `137:3` y=0 390×60; top-border `137:4` y=0 390×1; all five tab frames 70×60; every pill 56×30 @ **y=4..34**; every label Inter 11.5 @ **y=38..52** — exactly the §R4 spec. Centre tab "Roster" (pill `137:27`, ● `137:28`, label `137:15`, Inter Medium). SPEC NOTE `137:29` exists beside the variant (Invoices/ReceiptText platform swap recorded). No ellipse, no Plus, no lift strip. PASS.
- **Counts on the Mobile page:** **38 instances of `137:2`, 29 of `11:69`** (67 total) — no Roster-centre instance left on the hero. PASS.
- **Sampled screens — all `137:2`, h=60, instance bottom == screen height, zero hero bits:**
  - M19 `26:2664`: y=766, bottom=826 = scrH 826; More pill fills 1, "More" Semi Bold. PASS.
  - M24 `26:2847`: y=871, bottom=931 = scrH 931; More-active. PASS.
  - M94 `27:1851`: y=935, bottom=995 = scrH 995; **Home** pill fills 1, "Home" Semi Bold. PASS.
  - M112 `55:1484`: y=540, bottom=600 = scrH 600; More-active. PASS.
  - M114 `57:1409`: y=1267, bottom=1327 = scrH 1327; More-active. PASS.
- **M99 Roster-active:** centre pill fills 1, "Roster" Semi Bold — the code-correct state for `/pharmacist/roster` (first time this screen has expressed it). PASS.
- **M101 Chat glyph:** reads `●` — the corrupted glyph is repaired. PASS.
- **Hero `11:69` untouched:** still 390×80; ellipse `11:79` and Plus `130:25` (parent `11:78`) both present. No edit to the hero component in this session or the fix session. PASS.
- **Screen heights:** the −20 shrink is confirmed on the sampled screens (M19 846→826, M24 951→931, M94 1015→995, M112 620→600, M114 1347→1327); the fixer's full 38-screen table stands, re-verified on the sample.

### Screenshots viewed (this session)

- **Fixer's 7 (all viewed):** `tabbar-worker.png` (five plain tabs, no disc, no +, Shifts pill violet = component default), `M19-worker.png` (Attendance, Clock in/out fit, More-active, + gone), `M24-worker.png` (Cancellations, verbatim L169 line, More-active), `M94-worker.png` (Worker home, Home-active), `M112-worker.png` (Rating history, More-active), `M114-worker.png` (More screen, More-active, dialog buttons complete), `M114-dialog.png` (clip fixed — both buttons complete, right-aligned; "Sign out" still navy at that point — see §M114 below).
- **Fresh re-captures (this session, viewed):** `M19-closeout.png` and `M94-closeout.png` — **sha256-identical to the fixer's captures**, non-hero bar, Roster centre, correct active states. `M114-closeout.png` and `M114-dialog-closeout.png` — captured on the single sanctioned retry after the quota pause; the dialog close-up now shows the **red** "Sign out" button (§M114 below); full M114 shows the non-hero bar, Roster centre, More-active, dialog intact.
- No clipping, overlap, or black-on-black in any viewed shot. No other screen changed since the fixer's captures (M19/M94 byte-identical).

### Not touched, per brief

Web screens, Public file, hero component `11:69`, `state-wave3.json` / `locked-head.json`, contradictions/P10. No code changes; repo read-only. No secret values printed.
