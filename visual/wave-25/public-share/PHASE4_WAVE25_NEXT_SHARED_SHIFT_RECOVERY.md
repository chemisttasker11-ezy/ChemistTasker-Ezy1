# Phase 4 Wave 25: shared shift link recovery

**Scope:** Next public shared shift detail, `/shifts/link`, only. Public Job Board and Talent Board screens, linked routes, imagery, typography, colours and shared components were not changed.

- Rendered baseline `c4f72c167e85aeb4e31900974278cc0cd67a8073`, tree `a10786c073b241785cc993d0d54e70507d7de7c4`.
- Rendered isolated candidate `28842008831625826545b39de9fb35024bb123c5`, tree `7321c41326f1c9f0909fd4b8060470bbf44ecded`.
- Skill application: common branded alert/button rather than a new design system element (Design System); action-led, human-readable outcome copy (Impeccable); matched local browser fixture, source-pinned visual evidence, and scoped acceptance (Senior Package Testing).

## What changed

The previous page showed Try again for any supplied token, even if the server had already rejected the link or said the visitor needed to sign in. A temporary 503 had the same headline as a rejected link and exposed its status code. The new detail keeps a single appropriate primary recovery, without redefining who can see or apply for a shift:

- Only an explicit anonymous 403 with the current sign-in-required code offers **Sign in**. The visitor goes to the same login destination with the original link and referral parameters, and copy promises only an access check, not access.
- Invalid, missing or unavailable links offer **Explore other shifts** without repeating a terminal request. Copy doesn't expose server codes, token terminology or whether a protected opportunity exists.
- An interrupted read, rate limit, timeout or server failure offers **Try again**, leaving the URL and existing link intact. Tests exercise 429, 503 and one interrupted read then success; they assert exactly two reads of the same token and no domain mutation. This only retries on user action.
- Healthy public Apply still opens the original dialog with the exact sign-in and registration return; Create account keeps the original referral parameters and known shift ID. Authenticated authorization and routing were not changed.

## Matched actual production-render evidence

All renders used local Chromium, the same 900px viewport height, anonymous role, en-AU, Brisbane timezone, light theme, reduced motion and synthetic data. No production records, live services, provider calls or automated source-baseline replacement. Before/after healthy renders are byte-identical.

| State | Before | After |
|---|---|---|
| Healthy at 390px | [Original](before/healthy-390.png) | [Candidate](after/healthy-390.png) |
| Healthy at 1440px | [Original](before/healthy-1440.png) | [Candidate](after/healthy-1440.png) |
| Sign-in needed, 390px | [Original](before/sign-in-needed-390.png) | [Candidate](after/sign-in-needed-390.png) |
| Invalid or expired, 390px | [Original](before/missing-or-expired-390.png) | [Candidate](after/missing-or-expired-390.png) |
| Temporary service failure, 390px | [Original](before/temporary-503-390.png) | [Candidate](after/temporary-503-390.png) |

No styling or brand changes were made: functional error states keep the current colours, border, typography and container styling, with one conflicting or futile control removed where appropriate. The app rendering and these comparisons were opened and inspected; independent review reopened the final sign-in, invalid and expiry renders and gave a scoped GO after jargon and an implied access promise were removed.

## Test evidence and limits

- Production Next webpack build and TypeScript passed on both exact runtime sources. Standalone traces warned of 27 files outside outputFileTracingRoot with reused local dependencies; this is not a fresh portable-install certification.
- 11/11 scoped local Chromium journeys passed. The checked-in browser spec is `frontend_web/e2e/frontend-next-shared-shift-recovery.spec.mjs` (set CT_PUBLIC_SHARE_ORIGIN to the local standalone origin).
- 9/9 scoped axe checks across sign-in, unavailable and retry at 320/390/1440 had no tested-rule violation, all actions measured 44px high and no horizontal overflow. Focused retry was invoked with Enter in the functional cases. No screen-reader, native or cross-browser claim.
- 14/14 neighboring Next public route contracts passed.
- Existing Next route metadata ownership remains unchanged. Tests assert a refused lookup does not expose the synthetic pharmacy or JobPosting structured data; they don't assert noindex. The Vite and Expo surfaces were not changed or accepted by this lane.
- No actual credentials, login completion, backend service, install, deployment or hosted gate ran. This local synthetic fixture validates the offered navigation URLs and exact read recovery, not a complete authenticated end-to-end integration.
