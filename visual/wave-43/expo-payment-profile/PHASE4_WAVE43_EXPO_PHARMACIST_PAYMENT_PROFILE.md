# Wave 43 — Know the pharmacist payment profile before editing

- Exact baseline: `7b81834734bfb766bcea26c58eca0f654aac313f`, tree `c7dbbcd7cef58856e31f0c2bb3001f1bb37a3e96`.
- Exact candidate: `6fe0944af460492e1002a76b2c2e29ddd1a65c5a`, tree `b1c7ce00e87266b6c8c1473258ccb680db55eab1`. The last commit changes only the mocked test environment; the product source is identical to its parent. See `source.txt`.
- Scope: exact Expo `/pharmacist/profile-payment` only. No other-staff, Web, backend, permissions, database schema, checkout or provider changes.

## Visual and product decision

Open the matched 320/390 `before/outage-local-selection-pending-*.png`, `after/outage-*.png` and `after/retry-recovered-*.png`. Before, a timed-out read looked like a form with two working selectors; selecting ABN announced pending even when nothing had been entered, submitted or verified. After, the screen says why the fields are unavailable and offers one direct **Retry payment details**. Once the existing read succeeds the same editable form, purple selection and field treatment reappear. The 320px healthy TFN image is pixel-identical to baseline; see `image-parity.txt` for the matched 390px comparison.

This follows the existing design-system/Paper style and the Impeccable/UX instruction to give a concrete recovery without confusing loading/failure with the successful workspace. The pinned native layout, input treatment and asset choices are retained; accessibility names and a semantic heading do not redesign the controls. The browser-only return focus uses the established availability recovery approach, scoped to the retry that still holds focus. Loading and transitions in this proxy use a sized accessible loader placeholder, **not** evidence for appearance of the native animated logo.

The backend role-scoped existing GET must return a legitimate preference shape; a successful default profile with explicit null preference is editable (original TFN default). This endpoint can initialize its profile row via the existing backend `get_or_create`; “GET-only” means no extra PATCH, financial action, automatic verification or provider call, not a guarantee of absolutely no backend database side effect. A 404 or malformed 200 is not an empty profile. Denial and expired session are distinct and do not falsely offer payment actions. Existing backend/unsaved/verification authority and form payloads are preserved. No durable queued field is exposed; unverified is not pending. Verified status and the corresponding confirm affordance apply to the saved ABN, not the unsaved draft. Any earlier lookup details explicitly remain earlier, with no implied ongoing provider check.

## Exact tests and boundaries

- 78 focused mocked/isolated contracts passed, including all three prior Super disclosure/no-false-dirty and mock payload tests, a one-GET repeated Retry case, and stale account completion suppression without a second command. Expo TypeScript exit 0.
- 19 rendered state captures at each of 320×900 and 390×900: healthy, local empty method switch, cold 503, pending, successful and repeat-failed recovery, initial load, invalid/missing response, denial/expiry, successful blank default, verified and unverified details, edited and previous results, previously issued GET after account switch, same-account generation transition, wrong-role fencing. Provider/transport/account fixtures are synthetic; all identifiers in screenshots are masked or deliberately invalid synthetic placeholders. Each browser trace recorded zero mutation requests, zero external requests and page errors, and no horizontal overflow.
- Natural Tab and Enter activate Retry; focus stays on Retry during the read and after repeat failure. Another Enter while pending does not duplicate the GET. Focus moves to the heading only when Retry still owned it, and does not steal deliberately moved focus. Same behavior at both widths; native keyboard/AT is not implied.
- Three scoped automated axe audits each width (healthy TFN, outage, recovered) reported no violations. The inherited unlabeled Paper controls were verified in the initial implementation before adding explicit labels; this does not establish whole-app accessibility.
- This is real route/component rendering with actual RNW/Paper and product fonts, local synthetic fixtures, no iOS/Android install, live account, provider, backend mutation or screen-reader acceptance.

## Replay and recovery

Unpack `fixture.tar.gz` into a fresh folder and run:

```sh
CT_PRODUCT=/absolute/exact/source CT_EVIDENCE=/absolute/new/results \
CT_AXE=/absolute/axe-core/axe.min.js CT_CHROMIUM=/tmp/chromium bash run.sh
```

The retained `before/replay-fixture.tar.gz` is the baseline's independent detector. Run its extracted `fixture/run.sh` with the exact baseline, fresh output and separate port. Product commands for the targeted tests are in `contracts.log`; the isolated Expo no-emit invocation extends the product tsconfig with local installed-module aliases, shown in `typecheck.txt`. The binary-safe patch was applied in a new temporary Git index on the exact baseline; `recovery-validation.txt` records the resulting exact candidate tree. SHA256 manifest contains the replay archives, captures, traces, logs and recovery patch.
