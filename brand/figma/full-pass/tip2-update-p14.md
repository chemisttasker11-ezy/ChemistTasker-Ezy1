# Tip-2 update — P14 Report disclosure (567ff20 → f74eaa08)

- **Source of truth:** `full-pass/delta-f74eaa08.md` §3.4 + §4. Code verified live via GitHub reviewed reads at ref `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` (branch `phase3/acceptance-20261202`, repo `chemisttasker11-ezy/ChemistTasker-Ezy1`), host file `frontend_web/landing_next/app/(public)/marketplace/items/[id]/[slug]/marketplace-item.tsx` — every string below was checked verbatim against that file, not against the delta text alone.
- **Scope:** BUILD ONLY. P14 only. No other screen touched. No review findings fixed (closed/open split, placeholder/counter, "No photo available" in-gallery — fixers' job). `state-wave3.json` and `locked-head.json` NOT edited (coordinator's job). No code changes (read-only in the repo).
- **Standards kept:** library components + variables only; no hard-coded colours; Inter body + Outfit display; Set A navy; decided tokens; editable layers only, no screenshot/flattened content. Public file only (`vEWO5rnUbT3nrjBQsH99TY`); Dashboard file untouched.
- **Builds on:** `tip-update-p14-m47.md` — the existing Report listing section (`51:577`) and States frame (`35:307`) from the first tip wave; nothing duplicated.

## What the code changed (f74eaa08 vs 567ff208)

The report disclosure is now **persistent**: the "Report listing" trigger stays visible with `aria-expanded`/`aria-controls` instead of being replaced by the form (`marketplace-item.tsx:120`), and there is a new **"Cancel report"** button (`:130`). Behaviour, all verified in the host file:

- Trigger stays visible, `aria-expanded={open}`, `aria-controls={panelId}`, disabled once sending / closed / receipt shown (`:118`, `:120`).
- Opening focuses the reason field (`:126`, `ref={focusField}`).
- Escape cancels an unsent draft (`:122–124`, `onKeyDown` Escape → `cancel()` when `canChangeDisclosure()`).
- `cancel()` clears only the unsent draft and returns focus to the trigger (`:84–89`: `setOpen(false); setReason(''); setError(''); trigger.current?.focus()`).
- In-flight report cannot be cancelled or duplicated: Cancel is `disabled={sending}` (`:130`) and `canChangeDisclosure()` blocks while busy (`:11`).
- A receipt or terminal uncertainty stays visible and receives focus (`:125`, `ref={focusFeedback}`, `role="status"`).

## What changed in Figma (Public file `vEWO5rnUbT3nrjBQsH99TY`, page "01 — Public screens" `16:2`, P14 `35:261`)

1. **NEW "Cancel report" button** — instance `56:576` ("Button/Secondary", 632×40), appended inside the Report listing section (`51:577`) directly after "Submit report" (`51:582`), i.e. the last child, matching the code order (Submit then Cancel, `:129–130`) and the section's established full-width stacked-button pattern. Main component `9:62`, properties Style=Secondary / Size=Medium / State=Default (same as both existing buttons), `layoutSizingHorizontal=FILL`, `layoutSizingVertical=FIXED`, label **"Cancel report"** (Inter Semi Bold, same as siblings), fill bound to `VariableID:3:3` via the component.
2. **NEW disclosure behaviour line in the States frame** (`35:307`), instance `56:578` (1344×34, Inter Regular 14, `textAutoResize=HEIGHT`, `layoutSizingHorizontal=FILL`, fill bound to `VariableID:3:11` — same style/bindings as the other state lines), appended after `51:587`:
   > Report — disclosure: “Report listing” stays visible while the form is open; “Cancel report” or Escape clears an unsent draft and returns focus to “Report listing”. A report being sent cannot be cancelled; a submitted reference stays visible.
   This is a States-frame documentation annotation (the frame's existing device — cf. "Report — while sending: …"), not user-facing copy: every quoted label is verbatim from code and every behavioural clause traces to `:11`, `:84–89`, `:118`, `:120`, `:122–124`, `:125`, `:130`. No invented user-facing copy was added; the persistent trigger itself is already shown by the section layout (trigger button above the open form).
3. **Nothing else changed.** The trigger (`51:578`, "Report listing"), label (`51:580`), textarea (`51:581`), and Submit (`51:582`) are untouched.

### Strings re-checked against the host file at f74eaa08 — all UNCHANGED

| String | Host file:line |
|---|---|
| "Report listing" | `marketplace-item.tsx:120` |
| "Why are you reporting this listing?" | `:126` |
| "Submit report" / "Sending report…" | `:129` |
| **"Cancel report" (new)** | **`:130`** |
| "Enter a reason of up to 2,000 characters." | `:99` |
| "Check your reason and try again." | `:111` |
| "Too many reports. Try again later." | `:112` |
| "This request could not be verified. Refresh the page before trying again." | `:113` |
| "This listing can no longer be reported here." | `:114` |
| "We could not confirm this report. Please avoid submitting it again." | `:102` |
| "Report submitted. Reference: {reference}" | `:125` |
| "No photo available" | `:150` (gallery placeholder; still recorded in States line `51:584` only, per the first wave — no in-gallery node exists) |

All six error strings, the success line, "Sending report…", the label and "No photo available" in the States frame (`51:584–51:587`) match the host file verbatim — no States line needed editing.

## New sizes

| Frame | Before | After | Delta |
|---|---|---|---|
| P14 `35:261` | 1440×1609 | **1440×1707** | +98 (section +52, States +46) |
| "Listing details" `35:280` | 844 high | **896 high** | +52 |
| Report section `51:577` | 680×331 | **680×383** | +52 (40 button + 12 gap) |
| "States" `35:307` | 288 high | **334 high** | +46 (34 line + 12 gap) |
| New "Cancel report" `56:576` | — | 632×40 | — |
| New disclosure line `56:578` | — | 1344×34 | — |

Section child order now: `51:578` (Report listing) → `51:580` (label) → `51:581` (textarea) → `51:582` (Submit report) → `56:576` (Cancel report). States child order now ends: `… 51:584, 51:585, 51:586, 51:587, 56:578`. Screen count unchanged (still 226: 49 public + 62 web + 115 mobile — no screen added or removed).

## Verification evidence

- **Read-back (`use_figma`, after the build):** both new nodes resolved by ID; Cancel `56:576` is an INSTANCE of main component `9:62` with `componentProperties` Style=Secondary / Size=Medium / State=Default, label text "Cancel report", 632×40, FILL/FIXED, fill bound `VariableID:3:3`; disclosure line `56:578` has the full characters verbatim, Inter Regular 14, 1344×34, FILL, fill bound `VariableID:3:11`; section/States/P14/details heights as in the table above; all pre-existing children (`51:578`, `51:580`, `51:581`, `51:582`, `51:584–51:587`) still present with unchanged labels and bindings. No black-on-black: all new/changed fills are variable-bound (`3:3` / `3:11`), and the Public file was not affected by the black-fill defect.
- **Code verification:** host file fetched at the full SHA `f74eaa08db4fa1a8429b98ff9f7ce35780bd9214` via the GitHub reviewed read tool; strings and behaviour above cite exact lines. (The local clone at `~/workspace/chemisttasker-figma-build/repo` was NOT used.)
- **Screenshot — NOT viewed (blocked, see below).** A `node.screenshot()` of P14 ran inside the verification call and returned an inline image payload, but my own `head -c 8000` truncation of that call's output discarded the image data before I could view it. The two follow-up screenshot attempts (standalone `get_screenshot` on `51:577`, then `use_figma` screenshot of `51:577` after a 60 s pause) both failed with the Figma MCP Education-plan limit: "You've reached the Figma MCP tool call limit on the Education plan." I stopped there rather than hammering. **The visual check is therefore outstanding and must be done by the fixer wave / senior frontend re-review, or on a retry after the daily limit resets.** Structural evidence (read-back) is complete; visual evidence is not.

## Deviations / open questions (for the fixer wave / senior review)

1. **Cancel button is stacked full-width below Submit**, not side-by-side. The code renders the two buttons as siblings in the form (`:129–130`) with no layout specified; the section's established pattern (both existing buttons 632×40 FILL, stacked) was followed. If the senior review wants them side-by-side, that is a layout call, not a code-fidelity issue.
2. **The persistent disclosure is documented, not drawn as a separate state.** The section already shows trigger-above-open-form, which IS the persistent disclosure visually; the States line records the Escape/cancel/focus/locking behaviour. No separate "closed" vs "open" sub-frames were built — the first wave's single-state section was kept.
3. **Screenshot not viewed** (see above) — the one verification step the task required that could not be completed. The read-back is the evidence in hand; treat the visual pass as pending, not passed.
4. **No contradictions/P10 change** in this P14 slice (record only, per instructions). GM-06-Q07's movement is a W29/M36 matter, not P14.

## Scripts (reusable / audit trail)

- `full-pass/tip2-p14-inspect.js` — pre-edit read-back of `51:577`, `51:582`, `51:578`, `35:307`, `35:261`, `35:280`.
- `full-pass/tip2-p14-button-props.js` — Button component `9:62` property definitions + current button labels.
- `full-pass/tip2-p14-states-read.js` — States lines verbatim + bindings (used to confirm all six error strings unchanged).
- `full-pass/tip2-p14-build.js` — the build (idempotent: skips creation if "Cancel report" / disclosure line already exist).
- `full-pass/tip2-p14-verify.js` — post-build read-back + P14 screenshot (screenshot payload lost to output truncation — see above).
- `full-pass/tip2-p14-shot.js` — section screenshot retry (blocked by the MCP rate limit).
