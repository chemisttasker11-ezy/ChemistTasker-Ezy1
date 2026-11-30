# Cumulative browser recovery after access and legal integration

Mode: Light Senior Review. Source base is cumulative `8e28f163` plus rating receipt UI (`f9316bb1`, local cumulative cherry-pick `6c2f27a3`). This addresses the six functional failures subsequently observed on hosted checkpoint `87051872`; it does not weaken the appearance gate or approve A+B completion.

## Diagnosis and changes

The new legal agreement panel issued a real account-status GET, but the older broad browser fixture returned its generic collection response. The missing `current_versions` caused a render error on pharmacist and explorer onboarding. The fixture now returns the same document versions bundled in shared-core, an explicit requirement for consent, and zero invented receipts. Existing console-error assertions remain.

The shared GET and POST agreement operations now also validate successful JSON. Missing or invalid versions, non-boolean acceptance state, malformed receipt fields, and a claim of current acceptance without receipts for both current document versions are rejected. The existing panel handles that rejection as a retryable error. A new real browser test proves the page stays usable, shows no recorded-consent claim, sends no acceptance request, and returns to an unchecked explicit-consent control after retry.

Cross-account focus and sign-in tests found a genuine integration interaction: the auth provider reloaded the previous persona's URL, while the newly implemented forbidden-page journey correctly explained that the new account could not open that route. The provider now hides the old private page and replaces the whole document at the freshly authenticated account's constant canonical home. It still preserves the full-document state-isolation boundary. An added assertion proves an old-window draft sentinel does not survive; the existing held identity check, hidden private page, same-account preservation and stalled-session recovery controls remain intact.

The unassigned-manager test expected an automatic redirect. The accepted access-request behavior now keeps the forbidden URL visible with an explanation and an explicit return action. The updated test proves denial, a request-access control, zero protected pharmacy/workforce/dashboard fetches, and a deliberate return to the existing admin-invitations page. It does not grant access or accept a silent workspace fallback.

## Targeted verification

| Check | Result |
| --- | --- |
| Built browser recovery group | 9 passed, zero skipped |
| Shared legal transport and document contracts | 17 passed, zero skipped |
| Shared build | Passed |
| Full Vite TypeScript | Passed |
| Vite production build | Passed |
| Independent source review by integration lead | PASS for auth replacement and the current two-document validation contract |

The nine browser journeys include both onboarding pages, malformed-status retry, full-document account switch, four cross-tab sign-in controls, and denied-manager access. The strict Windows appearance workflow was left untouched and is tracked by the integration lead.

Reproduction:

```sh
npm run build --prefix shared-core
npm run test:ci --prefix shared-core -- src/domains/auth/legalStatus.test.ts src/domains/auth/legal.test.ts
node frontend_web/node_modules/typescript/bin/tsc --noEmit -p frontend_web/tsconfig.app.json
```

From `frontend_web/e2e`, run the canonical `npm test -- --grep 'onboarding|different authenticated user|cross-tab sign-in|unassigned pharmacy manager|malformed successful agreement'` runner. Functional local verification used the previously documented Chromium 153.0.8010.0 executable, one worker, and the unchanged repository hermetic fixture exclusions. No screenshot baseline or authorization assertion was removed.

The full original cumulative browser run and the subsequent repaired full run are separate evidence. At this source checkpoint, targeted recovery is verified and full-suite execution is still in progress. Their final totals and immutable-source details belong in the follow-up integration evidence, not an inferred all-green claim here.

Portable targeted outputs and tested-source SHA-256 hashes are under `evidence/cumulative-browser-recovery-20261130`.
