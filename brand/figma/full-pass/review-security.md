# Security review — ChemistTasker Figma mirror, full pass at branch tip 567ff208

**Date:** 2026-12-02 (AEST) · **Reviewer role:** Security (Step 2, Front Package)
**Scope:** Full pass — 226 screens (P01–P49 public, W1–W62 web, M1–M115 mobile),
including the Step 1 completeness check, the tip-delta builds (567ff208), the
black-fill repair, and the Step 2 review wave now running.
**Files:** Public `vEWO5rnUbT3nrjBQsH99TY` · Dashboard + Mobile `v27mvg0NQIkUEWwxCAz7jG`
**Branch:** `phase3/acceptance-20261202` (PR #283), tip `567ff2081726161590b4cc8e980d64bd5a6a3992`
**Account:** asy019@mhs.uwks.ac.id — OAuth only. No credentials requested, used, or disconnected.
**Method:** Read-only in Figma (`get_metadata` only — no `use_figma` edits, no
screenshots needed for this pass). No code changed, no merges, no deploys.
**Skill applied:** `custom-skills/security-audit` — general principles only
(no secrets in artefacts, no credentials, no PII leakage). Its Next.js +
Supabase modes are **N/A** to a Figma-only pass, as instructed.

## Verdict

**PASS — no secrets involved in this Figma-only pass. No secret-like value was
found in any Figma text, builder script, or Step 1 / repair report.**
Zero findings. One benign observation is recorded below (the product's own
published support address, verbatim from code — not private PII, not a secret).
No value is printed in redacted form anywhere in this report because there is
nothing to redact.

CVSS: N/A — no code, runtime, or infrastructure in scope; nothing to score.
This matches the prior gate: `pr283-completion-report.md` gate 6, "Security |
PASS — no secrets involved (explicit)" (agent `dc8a43e6`), and gate 5
"Senior backend | PASS — no code changed, nothing to review (explicit)".

## 1. Live Figma reads — curtailed by the MCP plan limit (recorded limitation)

- One `get_metadata` call succeeded: **P03 — Talent board** (`22:44`, Public file).
  Full frame tree returned. Text observed: hero copy, "4 professionals available",
  four `Card/Talent` instances, "Log in to view availability" gated-availability
  copy, footer. No email, phone, address, key, token, password, or secret-like
  string anywhere in the returned tree.
- The next calls (`get_design_context` on P03, `get_metadata` on M44) both
  returned the Figma MCP Education-plan error: "You've reached the Figma MCP
  tool call limit on the Education plan." `figma status` confirms the OAuth
  connection itself is healthy (`authenticated: true`). The limit is a plan
  cap, not an auth failure and not a 429 from GitHub.
- **Consequence:** the live per-batch sample the brief asked for could not be
  completed in this session (1 of ~30 intended live reads). This review
  therefore rests on the on-disk Figma-derived evidence below, which was
  produced by the builders' own live Figma reads earlier in this same pass.
  **Follow-up (no action needed from Eslam):** re-run the live
  `get_metadata`/`get_design_context` sample on the user-data screens when the
  MCP limit resets, as a confirmatory check. Nothing in the evidence so far
  gives reason to expect a different result.

## 2. Figma text dumps — 15 tip-delta screens, full text scan (0 hits)

Source: `full-pass/tip-dumps/` — the tip builders' own extracted Figma text
(`out-*.json`, `*.out`) for W7, W13, W17, W28, W55, M2, M7, M12, M16, M24,
M29, M78, M97, M109, plus `inspect-text.out` and the variable dump
`inspect-vars.out`.

- **182 unique text strings** extracted (`"chars"` fields) and scanned for:
  email addresses, AU phone numbers (`04xx xxx xxx`, `+61 4xx`), API-key /
  token patterns (`sk-…`, `ghp_…`, `AKIA…`, `xox…`, `-----BEGIN…`, JWT-shaped
  strings), street addresses, and card-number-shaped digit runs.
  **Result: 0 hits.** No string contains `@` at all; no string mentions
  "token", "api key", "password", "secret", or "credential" even as a label.
- The variable dump contains design tokens only (brand navy/violet/magenta/
  cyan/blue, status colours, neutrals, persona tones — values are colour
  floats/aliases). Three digit strings that a naive phone regex flagged in
  `inspect-vars.out` were verified in context to be fragments of RGB float
  values (e.g. `0.4010391235`), **not phone numbers** — false positives,
  dismissed with evidence.
- All 222 screen names/routes in `state-wave3.json` were scanned the same
  way: **0 email/phone hits**.

## 3. Builder scripts, fix scripts, gate files — 99 files scanned (1 benign hit)

Scanned `_build/`, `pr283-final-check/`, `pr283-recheck/`,
`pr283-recheck2/`, `pr283-fix/`, `pr283-senior-review/` (`.js`, `.md`,
`.json`, `.py`) for the same email/phone/key patterns.

- **1 hit: `info@chemisttasker.com`** in `_build/w3-p38-p40-p41.js` —
  P40 Account-deletion copy: "Email info@chemisttasker.com with the subject
  'Account Deletion' and your registered email address." This is the
  product's own **published public support address**, copied verbatim from
  the code's account-deletion page. It is a business contact address, not a
  private/personal email and not a secret. **Not a finding; no action.**
- No other email, phone number, key, or token-like value in any builder,
  repair, or gate file.

## 4. Step 1 / repair reports — no credential or secret use

Grepped `full-pass/*.md` (completeness report, delta-567ff208, black-fill
audit, all three black-fill repair reports, build-missing-screens,
rework-m112, all tip-update notes) and `NOTES-for-review.md` for
secret / credential / password / api-key / token / private-key patterns.

- Only benign matches, all explained:
  - **"token"** appears solely as the route placeholder `:token` / `[token]`
    in route labels (P45/P46/P47, M67–M69, W61/W62, P36/P37, P43). No token
    *value* is rendered anywhere.
  - **"password"** appears solely as screen/field labels (P36 password-reset
    request, P37 set-new-password, M4 forgot-password, M5 reset-password).
    No password value, no credential.
- Builder method statements in the reports: all code read via **GitHub
  reviewed read tools only** (`build-missing-screens.md`: "all code read via
  GitHub reviewed read tools only. No local-clone use."); Figma work via
  OAuth. **No credential or secret was used or printed by any builder.**
  The local clone at `~/workspace/chemisttasker-figma-build/repo` was used
  in this review for plain file viewing only (grep/read — no execution),
  per the brief's execution-risk notice.

## 5. Screens that render user data — checked

| Screen(s) | What renders | Finding |
|---|---|---|
| P03 / W41 / M44 — talent boards | Sample talent profile(s) — see §6 | Sample data, not real PII |
| M110 — Invoices (incl. #283 states) | Invoice states, refund display copy ("Worker cancellation pay", partial-refund copy) | Copy only; no account, card, or invoice numbers in any report/dump |
| W32–W34 — Invoices (web) | Same finance area, untouched this range | No secret-like text in reports |
| P39 — Privacy policy; P46/P47, W61/W62, M68/M69 — referee | Policy copy; referee questionnaire/reject | `:token` is a route placeholder only; no token value |
| P31, M1, M2, M6, M7 — auth; P36/P37, M4/M5 — password reset | Login / verify / reset screens | Labels only; M2 error string is 'Sign-in was cancelled.'; M7 copy is "Mobile verified." — no credentials |
| M112–M115 (new: shift reviews, timesheet detail, other-staff More, location attendance) | API-data placeholders labelled on-screen ("Worker name · Date", "Pharmacy name · Start time"); no specimen values invented | No PII; build report explicitly labels dynamic fields as API data |
| P40 — Account deletion | Public support address (§3) | Benign, verbatim from code |

## 6. Talent names — confirmed SAMPLE, not real PII

- The name rendered on the talent cards is **Sara Ahmed** — the `Card/Talent`
  library component default, set by the builders (`_build/w3-p03-talent.js`,
  `w3-library-fix-dashboard.js`, `w3-m37-m44.js`).
- `state-wave3.json` flags it explicitly on all three screens: P03 —
  "Profile names are SAMPLE data from code assets (Sara Ahmed = Card/Talent
  default; Mina/Rahul/Priya = pharmacist photo asset names) — live board
  identities were not captured and must be replaced with real data when
  captured." W41/M44 carry the same flag. `NOTES-for-review.md`: "P03 sample
  profile names stay flagged until live data is captured; do not invent
  identities."
- Corroboration that "Sara" is a fictional persona, not a real person: the
  repo's own mobile UX docs use "Sara external locum" as the pharmacist
  persona (`docs/mobile/TOP_TASKS_MAP.md`); staging seed data is documented
  as fictional (`docs/STAGING_PREVIEW.md`: "one fictional organisation, two
  fictional pharmacies… refuses collisions with non-demo accounts").
- No literal "Sara Ahmed" string exists anywhere in the repo code (searched
  `frontend_web/src`, `frontend_mobile`, `backend`, `docs`) — it is the
  builders' sample label for the component default, not a real person's data.
  Mina/Rahul/Priya are public photo-asset filenames
  (`/assets/pharmacist-mina.jpg`, `/assets/pharmacist-rahul.jpg`).
- **Standing flag (not a security finding):** live board identities were never
  captured; the sample names must be replaced with live data when captured,
  as the build state already records.

## 7. What was NOT in scope / not verified

- Next.js / Supabase / backend / CI checks: N/A — Figma-only pass, no code
  or infrastructure in scope.
- Live `get_design_context` / `get_metadata` sample beyond P03: blocked by
  the Figma MCP Education-plan call limit this session (§1). Confirmatory
  re-run recommended when the limit resets; the on-disk evidence (182 Figma
  text strings, 99 builder/gate files, all reports) already covers the
  tip-delta screens and the user-data screens by record.
- Screenshots were not used: no visual check is needed for a secrets scan,
  and the MCP limit made further live calls unavailable.

## 8. Findings list

| # | Severity | Finding | Action |
|---|---|---|---|
| — | — | **None.** No secrets, credentials, keys, tokens, passwords, private emails, real phone numbers, real addresses, or real personal data found in any Figma text, builder script, or report. | None |

**Observations (not findings):**
1. `info@chemisttasker.com` on P40 — product's published support address, verbatim from code. No action.
2. "Sara Ahmed" talent sample name — flagged SAMPLE in the build state; replace with live data when captured (pre-existing flag, not new).
3. Live Figma sampling curtailed by the MCP Education-plan limit — confirmatory re-run when it resets (no Eslam action needed).
