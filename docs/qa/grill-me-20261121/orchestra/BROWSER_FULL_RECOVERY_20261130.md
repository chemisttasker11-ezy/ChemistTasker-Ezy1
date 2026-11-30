# Full Vite browser recovery evidence

The immutable repaired source `86cd50e0c4ab8a01245ad81cecacdeb68465daff` completed the local Vite Playwright suite with **210 passed, 30 skipped, zero failures** in 11.9 minutes. The tracked checkout stayed clean during execution. This follows the targeted recovery recorded in `BROWSER_CUMULATIVE_RECOVERY_20261130.md`.

| Run | Immutable source | Observed result |
| --- | --- | --- |
| Original cumulative candidate | `6c2f27a3d724d6b31aa46508587524d704b85a0f` | 202 passed, 7 failed, 30 skipped; 11.6 minutes |
| Unchanged bad-admin-route test repeated | `86cd50e0c4ab8a01245ad81cecacdeb68465daff` | 5 passed, zero failures |
| Full repaired candidate | `86cd50e0c4ab8a01245ad81cecacdeb68465daff` | 210 passed, zero failures, 30 skipped; 11.9 minutes |

The original full run reproduced the six failures subsequently observed in hosted checkpoint `87051872`: pharmacist and explorer onboarding, three cross-account/login journeys, and the obsolete unassigned-manager redirect expectation. The recovery commit fixes the real account-document routing interaction, validates malformed legal-status responses, and updates fixtures or assertions only where the implemented access and consent journeys changed. Existing hidden-page, account isolation, denied-access and negative-fetch assertions remain.

There was one additional local failure: a bad admin pharmacy URL had reached the correct admin overview path, but the test's immediate URL snapshot had not yet observed `workspace=internal`. That assertion and its production route code were left unchanged. It passed five repeated executions and then the repaired full suite. The original failure remains evidence of a timing observation; this report does not claim a specifically identified fix for it.

The new malformed-legal-status browser test accounts for the repaired suite having one more test than the original suite. No failing test was removed or newly skipped.

## Existing skips and execution boundaries

The 30 skipped tests comprise 24 Windows-only appearance comparisons, one live Vite-to-Next navigation test, two seeded full-stack tests, and three login/hub draft journeys whose suite requires the Next port. Their existing platform/environment guards were unchanged. The hermetic configuration also retains its existing `real-stack.spec.mjs` exclusion; the command's `--grep-invert 'real Next login hands off'` does not claim execution of that separate real-stack acceptance journey.

The run used the repository's Playwright configuration, one worker, no retries, built Vite assets with synthetic API fixtures, and Chromium 153.0.8010.0 supplied by the available local executable. The pinned Playwright browser download was unavailable in this environment, so this is functional Linux browser evidence and is separate from the strict Windows screenshot workflow. The local Node runtime differs from CI's Node 22; exact versions are recorded in the manifest.

Reproduction on a normal checkout uses the pinned shared, Vite and e2e dependencies, the shared build, the Vite production build with `VITE_API_URL` and `VITE_API_BASE_URL` set to `http://127.0.0.1:8000` and `VITE_PUBLIC_SITE_URL` set to `http://127.0.0.1:3000`, and the canonical e2e runner with `PLAYWRIGHT_HERMETIC=1`. This environment required the preview server and Playwright CLI to share a process tree because separate tool processes have isolated network namespaces. Snapshots of the actual local wrapper and configuration are included in the evidence directory; their workspace paths are explicitly normalized and are not claimed as directly executable from a different checkout.

`evidence/full-browser-recovery-20261130` contains the complete original and repaired outputs, the five-repeat output, wrapper/configuration snapshots and SHA-256 hashes. Earlier failed evidence is retained rather than overwritten by the final pass.

This pass belongs to the exact source above. Later calendar, marketplace, attendance and other integrated changes require their own targeted or cumulative verification. It does not grant final A+B acceptance, Package C approval, merge or deployment permission.
