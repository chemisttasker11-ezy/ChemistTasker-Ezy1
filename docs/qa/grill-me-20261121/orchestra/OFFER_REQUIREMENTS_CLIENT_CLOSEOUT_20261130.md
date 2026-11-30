# Optional offer requirements — client closeout, 30 November 2026

## Scope and integration boundary

Owner answers ON-Q08 / row 27, ON-Q09 / row 29 and GM-12-Q23 / row 104 require optional manager-requested ID, indemnity and skill evidence for an individual offer. Acceptance and acknowledgment can proceed before that evidence is complete. The canonical server controls final booking confirmation.

This client slice builds on shared contract `cdec5d9f66e35966782028d647a7ee1e91c1bfc9` (local prerequisite `efa10444b67a14f23cdf518b3270c31574ea2255`). Integrate that shared prerequisite and backend `75713da50ecbc82e586b12f4d05e37c5c1a8f608` with this slice. This commit does not contain backend policy or migration changes.

## Behavior completed

- Both active-post manager cards expose **Booking requirements** beside the existing offer withdrawal control. A current authorized list and exact-offer detail precede the editor. Options and allowed modes come from the canonical registry projection. Saving an empty selection explicitly removes previously requested conditions.
- Both worker Offers tabs expose the current requirements inbox. Protected `/dashboard/offer-requirements/:id` and native `/offer-requirements/[id]` routes read the exact authorized offer. Workers can acknowledge the current version even with missing evidence, update the existing private profile editors, refresh evidence, or explicitly confirm declining the offer.
- Profile links use finite existing routes: ID editors, skill editors, pharmacist Profile / Bio for indemnity, and other-staff Regulatory for cover. Profile navigation itself performs a fresh authorized offer read.
- Both existing engagement-terms dialogs display every offer's requested conditions and the mapped `requirementsVersion`. A missing terms record in one offer cannot mislabel another offer's conditions. This display adds no evidence gate to acceptance.
- Unrevealed platform candidates retain the server's **Candidate** identity and neutral **Profile not revealed** evidence presentation. Hidden evidence is not described as missing or failed. Cover **shown** remains distinct from independent verification.
- Every write performs a fresh account-scoped detail read. Changed revisions and payment-owned / otherwise closed offers prevent a new mutation. Concurrent taps share a single active operation.
- An uncertain manager save retains its exact UUID, expected version and selected code/mode body, including across closing and reopening the dialog. Worker review / decline retries retain the same version. An authorized receipt showing the same decision already completed resolves a lost worker response without another mutation.
- Session changes, account or authorization-context replacement, blur, unmount and denied focus reads fence old handlers and late responses. Unsaved form navigation uses the existing guards. Discarding an unsubmitted draft clears it; uncertain request bodies remain frozen until their outcome is checked.
- `offer_requirements_changed` joins the existing persisted-receipt account gate. Only the finite positive-ID requirements route is accepted. Native push, native inbox and Vite inbox fetch the current user's alert before opening it. Unknown kinds, mismatched IDs, malformed paths, revoked receipts and late logout/account changes cannot restore an arbitrary route.
- Native sign-in restoration recognizes only the finite positive-ID requirements path. Expo's duplicate dynamic `id` query is discarded; it cannot select a different offer. Existing route guards remain active.

## Verification

No source edits occurred during the final handler cohorts. Before/after source manifests cover 4,781 tracked and untracked nonignored files at shared prerequisite HEAD `efa10444b67a14f23cdf518b3270c31574ea2255` with identical SHA-256:

`54214f7e462ceb866c4088192bf751762553af03c62d57120bae303b5e0c1b45`

| Gate | Result |
| --- | --- |
| Shared-core build against the frozen shared API | Passed |
| Full Vite application `tsconfig.app.json` | Passed |
| Full Expo application `tsconfig.json` | Passed |
| Web / cross-client actual component, shared transport, receipt, route and Explorer regressions | 96 passed; zero skips |
| Native receipt, root guard, return route, active-post and Explorer regressions | 82 passed; zero skips |
| `git diff --check` | Passed |

The new cross-client suite executes complete production controls and their real shared API methods through a controlled transport. It covers canonical mode selection, clearing conditions, exact UUID/body retries, changed versions, live confirmation ownership, unmet-evidence review, explicit decline, lost-decision receipt recovery, current-read remediation, concurrent taps, same-account permission replacement, late logout/account results, neutral unrevealed evidence, and the actual acceptance dialog.

Two inherited test fixtures were reconciled with already-existing production behavior: the Vite Explorer host's `useRef` implementation (the same addition is already present on current main), and native OTP registration-correction dependencies plus its current structured `/mobile-verify` destination. Existing success and privacy assertions remain intact.

Evidence files under `/workspace/scratch/08e399605b90/evidence/`:

- `offer-requirements-ui-shared.log`
- `offer-requirements-ui-web-types-final.log`
- `offer-requirements-ui-native-types-final.log`
- `offer-requirements-ui-web-final.log`
- `offer-requirements-ui-native-final.log`
- `offer-requirements-ui-source-before.json`
- `offer-requirements-ui-source-after.json`

Final commands (run with `NODE_PATH` unset):

```sh
npm --prefix shared-core run build
node frontend_web/node_modules/typescript/bin/tsc --project frontend_web/tsconfig.app.json --noEmit
node frontend_mobile/node_modules/typescript/bin/tsc --project frontend_mobile/tsconfig.json --noEmit
```

From `frontend_web`:

```sh
node --test src/features/offers/offerRequirements.test.mjs src/pages/marketplaceAlerts.test.mjs scripts/auth-flow.test.mjs src/pages/dashboard/shiftCenter/m4Explorer.test.mjs
```

From `frontend_mobile`:

```sh
node --test scripts/marketplace-notifications.test.cjs scripts/auth-root-shared-aliases.test.cjs utils/authReturnRoute.test.mjs scripts/m5-active-shifts.test.cjs scripts/m4-explorer-shifts.test.cjs
```

Hosted registration needed: add `src/features/offers/offerRequirements.test.mjs` to the existing web handler command and `utils/authReturnRoute.test.mjs` to the native command. The other changed notification, auth-guard, active-card and Explorer test files already have hosted registration. Integration and publication remain with the root owner; this lane has not pushed.

## Open-dialog guard follow-up

Vite now mounts the existing unsaved-changes hook only inside an open requirements dialog. Closed cards no longer register competing React Router blockers. The account-scoped data hook stays in the parent, so closing and reopening still preserves an uncertain request's original UUID and body. The actual production controls and shared transport cohort passed all 35 tests, including the new closed-control blocker assertion; evidence: `offer-requirements-ui-open-guard.log`.
