# Fix re-verification — 3 FAILs from the re-verification sweep (branch tip 8f25af2c)

- **Branch tip:** `8f25af2c1da8235ac077b53dbc6b11c5419272f6`, PR #283, branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`
- **Files:** Public `vEWO5rnUbT3nrjBQsH99TY` (page `16:2`); Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG` (Web page `23:2`)
- **Date:** 2026-12-02 (AEST, evening). Fixer: read-only in the repo; Figma edits only as specified below.
- **Source FAILs:** `full-pass/reverify-sweep.md` (Groups 1 + 3). Builder notes: `full-pass/tip3-update-web.md`.
- **Scripts:** `full-pass/fixrev-probe-web.js`, `fixrev-probe-pub.js`, `fixrev-fix-web.js`, `fixrev-fix-pub.js`, `fixrev-verify-web.js`, `fixrev-verify-pub.js`
- **Screenshots:** `full-pass/fix-reverify-shots/`

## Quota log

- Figma MCP Education-plan limit (200 calls/day, shared) was hit at the probe-2 call
  (after 2 successful `use_figma` probes this session: web panels + P37/P43 read-back).
  Per the task rule: paused 30 minutes, retried ONCE — **the retry succeeded**: the
  limit had reset. Retry spend: 2 fix calls + 2 verify calls + 4 `get_screenshot`
  calls (8 Figma calls). No further limit hit. Total Figma calls this session: 11.

## FAIL 2 — P37 missing copy (code citation FIRST)

**Code citation (read at `8f25af2c` via GitHub `get_file_contents`, SHA `af85fe81…`):**
`frontend_web/src/pages/ResetPasswordPage.tsx` — the single `error` state feeds one
`<Alert severity="error">` above the form:

```tsx
if (newPassword !== confirmPassword) {
  setError('Passwords do not match');
  return;
}
// ...
} catch {
  setError('Failed to reset password. The link may be invalid or expired.');
}
```

Branch (a) applies: **the code HAS the string**, so it is drawn (verbatim).
The earlier fixer/senior claim ("verified") was the error — the string was never in the
file (sweep: 0 hits for "fail"; this session's probe: `failHits: 0`).

**Existing error style on P37 (probe, node `41:712`):** the first error state is drawn
as an annotation line inside auth-card `41:697`, not as a red MUI Alert callout:
`Error: "Passwords do not match". Show/hide on both fields. Success routes back to login.`
— Inter Regular 13, fill bound to variable `3:12`, 400 wide, card-relative y=421, h=38.
The fix mirrors that line exactly (same font/size/fill/width, cloned from `41:712`).

**Result — FIXED, verified by read-back + viewed screenshot.**

- New node `113:658` (clone of `41:712`, same Inter Regular 13 / variable `3:12` /
  400 wide), inserted in auth-card `41:697` directly after `41:712` (y=479, h=38),
  before the "Reached from the emailed reset link" annotation `41:713` (now y=537).
  Text verbatim: `Error: "Failed to reset password. The link may be invalid or expired."`
- Growth (all HUG frames auto-grew; screen is VERTICAL auto-layout so the footer
  reflowed down by itself): card 558→616, wrap 616, section 718→776,
  screen 1095→1153 (slack 0). No other node moved or reworded; canvas position unchanged.
- Read-back (`fixrev-verify-pub.js`): `failHits: 1` (`113:658`); "Passwords do not match"
  line `41:712` intact; card child order title → field → field → button → mismatch
  error → new failed-reset error → reached-from-link annotation.
- Screenshot viewed: `fix-reverify-shots/P37.png` — both error lines render in full
  inside the card, footer + copyright row fully visible, no clipping.
- Record: the earlier fixer/senior "verified" claim for this string was wrong — it was
  never in the file; the code citation above is the first real verification.

## FAIL 1 — W36 offers panel overflow (+ W35 twin)

**Probe (this session, before fix):** both panels confirmed with the identical defect —
panel 1054 wide (padL/R 24), every direct child 1056 wide at x=25:

| Panel | Screen | Panel h | Children >1004 | "Decline offer" right edge |
|---|---|---|---|---|
| W36 `134:3514` | `26:883` (1440×3503, slack 0) | 959 | all 18 direct children (1056) + callout texts 1032 + dialog texts 1024 | panel-relative 1068 (14px past edge) |
| W35 `134:3461` | `26:840` (1440×3666, slack 0) | 959 | same — **twin defect CONFIRMED present** | same geometry |

**Fix (`fixrev-fix-web.js`):** every direct child → 1004 wide (right edge 1029
panel-relative); callout inner texts → 980; decline-dialog inner texts → 972; row's
`offer text` is FILL so it shrinks with the row; buttons are HUG. No string changed.
Ancestors re-fitted only if the panel grows from text reflow (captions/callouts were
expected to stay the same height — 1004px still fits every line). Pay summaries
(`134:3556` W36 / `134:3503` W35) and empty-state sentences untouched.

**Result — FIXED on both panels, verified by read-back + viewed screenshots.**

- W36 `134:3514`: all 18 direct children resized 1056→1004 (title `134:3515`,
  captions `134:3516/134:3528/134:3531/134:3540/134:3550/134:3555`, subhead `134:3541`,
  row `134:3517`, callouts `134:3529/134:3542/134:3544/134:3546/134:3548/134:3551/134:3553`,
  dialog `134:3532`); callout texts → 980 (`134:3530/134:3543/134:3545/134:3547/134:3549/134:3552/134:3554`);
  dialog texts → 972 (`134:3533/134:3534`). Panel stays 1054×959 (no text reflow —
  every line still fits at 1004); screen `26:883` stays 1440×3503, slack 0.
- W35 `134:3461`: **twin defect CONFIRMED present and fixed identically** — same 18
  children resized (title `134:3462` … caption `134:3502`; callout texts
  `134:3477/134:3490/134:3492/134:3494/134:3496/134:3499/134:3501` → 980; dialog texts
  `134:3480/134:3481` → 972). Panel stays 1054×959; screen `26:840` stays 1440×3666, slack 0.
- Read-back (`fixrev-verify-web.js`): both panels max child width 1004, overflow scan
  empty; "Decline offer" `134:3526` (W36) / `134:3473` (W35) right edge 1016
  panel-relative, fully inside (was 1068, 14px past the edge); all 8 key strings
  present verbatim on both; pay summaries `134:3556` / `134:3503` unchanged
  (1054×308); empty-state sentences verbatim on both.
- Screenshots viewed: `fix-reverify-shots/W36-offers-fixed.png`,
  `fix-reverify-shots/W35-offers-fixed.png` — panel border visible on all four sides,
  "Decline offer" fully inside with clear right margin, all callouts inside, no clipped text.

## FAIL 3 — P43 short screen

**Probe (this session, before fix):** screen `43:757` 1440×785, `clipsContent: true`,
max child bottom 904 (slack −119). Top children: `PublicHeader` `43:758` (y=0, h=72),
`header-divider` `43:770` (y=72), `Invite section` `43:771` (y=73, h=527),
`PublicFooter` `43:780` (y=600, h=304 → bottom 904). The invite card's content runs
past the section: "Done" line `69:644` screen-relative y≈589, h=34 → bottom 623
(half-cut at the footer top 600); Loading/Unavailable annotation `69:649`
screen-relative y≈802, h=34 → bottom 836, hidden behind the footer. Footer bottom
904 is clipped by the 785 screen.

**Fix (`fixrev-fix-pub.js`):** grow the card/section to fit their content, move the
footer to directly below the section, grow the screen to the footer bottom. No copy
changed; the screen's canvas position is unchanged (growth is downward only).

**Result — FIXED, verified by read-back + viewed screenshot.**

- Structure found by the fix script (probe-2 was quota-blocked; the script read it
  live): section `43:771` → `invite-wrap` `43:772` → `invite-card` `43:773`
  (annotation `69:649` is a child of the card). Card was FIXED 605 tall while its
  content bottom is 683; wrap was FIXED 486 tall — both shorter than the card content.
- Fix: card 605→723, wrap 486→723, section 527→883 (all FIXED, resized to
  max-child-bottom + padding). Screen is VERTICAL auto-layout, so the footer reflowed
  down by itself: footer `43:780` y=600→956, screen 785→1260 (slack 0, footer bottom =
  screen bottom). Canvas position unchanged (growth downward only).
- Read-back (`fixrev-verify-pub.js`): section bottom 956 = footer top 956; footer
  bottom 1260 = screen height; "Done" line `69:644` bottom 623 and annotation `69:649`
  bottom 836 — both above the footer top (956); all 5 copy checks present verbatim
  ("Your perspective belongs here.", "Accept invitation", "Checking your account…",
  "Reconnect account", "Welcome to the publishing team."). No copy changed.
- Screenshot viewed: `fix-reverify-shots/P43.png` — full card renders (Done line,
  "Open publishing workspace", signed-out lines, Loading/Unavailable annotation all
  visible, card border complete), footer + copyright row fully visible below it.
- Note on the task's "904 + normal bottom padding": 904 was the old footer bottom
  while the footer still overlapped the card. The honest fit is footer-below-content:
  section bottom 956 + footer 304 = screen 1260. Nothing is clipped or hidden.

## Untouched (per task)

No other screens, no tokens/variables, no contradictions/P10, no
`state-wave3.json` / `locked-head.json`. W36 pay summary + empty-state sentence
verified unchanged by read-back (see FAIL 1 result). P43 copy verified intact
by read-back (see FAIL 3 result).
