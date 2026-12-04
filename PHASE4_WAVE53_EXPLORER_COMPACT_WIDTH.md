# W53: Stop the compact Explorer profile from panning sideways

**J01/J13:** signed-in Vite Explorer onboarding. Measured standalone `/onboarding/explorer` and the dashboard-wrapped sibling `/dashboard/explorer/onboarding`. No Photo ID authority, upload/Save/Verify code, theme, step flow, public boards, or mobile app changed.

## Reproduced cause and correction

In W52 the compact step's visually clipped accessible label had MUI `sx` `width: 1, height: 1`. Those numeric values became 100% rather than one pixel. At standalone 320px the invisible absolutely positioned label was a 320 × 960px box at x=16; at 390px it was 390 × 960px, again at x=16. This expanded the actual document to 336px and 406px. When the user viewport panned the resulting 16px to one side, the “Your profile” heading moved from x=0 to x=−16 and its first letters were actually clipped. This was visible in the rendered browser, despite the label text itself already being clipped. The wrapped shell already constrained root panning; both desktop layouts already had the correct width.

Only the label uses the repo's existing MUI `visuallyHidden` utility, which gives it an actual 1 × 1px box. It remains readable to accessible region-name computation with its exact `onboarding-step-title` ID and existing text. The desktop visible heading is unchanged. At 320/390 the root cannot pan across Photo ID, Interests and Profile; as a result the ready view isn't displaced. All normal, unpanned pixels remain exactly as before.

## Exact source and runtime proof

- W52 base `426665ca128abcb89a3b6f750cb7326be259bd9e`, tree `1eb0fa7d838731bc2b820a36f4b4b4eec862c6b6`.
- W53 candidate `ba3a50bdda631b452c6fc35ba0fa5cc402f0eba0`, tree `0fd2a5dbf685a38029c170caa933d77aa5b0db85`.
- `checkpoint-220.patch` SHA256 `5556707cdaa54e5440bc173b861d0e957fc1ce57b1fbdeaf335e87dbf4cccdda`; alternate-index replay from the exact W52 base yields the candidate tree. The one runtime edit is the compact label in `frontend_web/src/pages/onboarding/OnboardingShell.tsx`; the other file is the focused Vite browser test. Clean isolated checkout.
- Candidate Vite build and app TypeScript passed. 6/6 full built Chromium keyboard tests verify both routes and widths 320/390/1440, accessible region ID and name, actual Photo ID→References→Photo ID keyboard transitions, unchanged healthy controls and no document panning. No mutation or external contact.
- 18 same-fixture baseline/candidate layout pairs (two routes × three widths × three healthy steps) have identical visible navigation bounds. All 18 unpanned screenshot pairs are byte-identical; the two intentional mobile pan comparisons differ and show precisely the clipped→stable title. Desktop and dashboard wrapped healthy captures were compared, not inferred.
- Fixture uses synthetic scoped loopback GETs. No files, credentials, photos/identity operations, provider, releases, remote work, device-runtime claims or cross-role sign-off. Programmatic root scroll in Chromium reproduces the actual rendered pan, not installed-device/touch acceptance.

Independent visual GO: both attempted-pan pairs retain their original typography, progress, controls and cards. The pre-change title and intro clip at the left when the page drifts; the corrected viewport cannot move. The review does not verify dark mode, zoom, screen readers, other roles or installed builds. A below-fold checkbox's existing left margin is separate and unchanged.

[Before at 320px](visual/wave-53/before-320-attempted-pan.png) · [After at 320px](visual/wave-53/after-320-attempted-pan.png) · [Exact source checkpoint](checkpoint-220.md).
