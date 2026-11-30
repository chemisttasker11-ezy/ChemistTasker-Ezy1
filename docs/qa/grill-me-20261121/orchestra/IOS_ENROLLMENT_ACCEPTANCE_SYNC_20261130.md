# iOS device-authentication enrollment acceptance synchronization

## Observed failure and source

This correction follows the [actual iOS acceptance run on e888d415](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46433158944/job/141897991662). The implementation base is `7f3e51f831a9878863aa236188245710a259792a`, which includes the separately reviewed anonymous pharmacy context correction. The login, workspace and authentication source is identical between these two commits.

The retained failure screenshot shows the Pharmacist dashboard behind the app alert **“Use device authentication for this account?”**, with **“Not now”** and **“Enable”**. The hierarchy contains the same alert and the background workspace control. It contains no workspace picker. Artifact `15391913179` has SHA256 `c6ec9098b05ec4620b04107dd7d5dd2285ed79ab499a51abfcce893daf0ead17`.

The commands and native log establish the order:

- Both optional dismissal commands warned; their saved hierarchies contain the dashboard control but no enrollment alert.
- The optional app “Not now” command ended at `15:23:02.822 UTC`.
- The workspace assertion completed at `15:23:04.056 UTC`; its tap began at `15:23:04.091 UTC`.
- Device-owner authentication policy 2 returned `YES` at `15:23:04.696 UTC`, while biometric policy 1 reported no enrolled identities.
- The alert window became key at `15:23:04.834 UTC`, during the workspace tap. The following exact admin-option command failed while that alert remained visible.

The source permits the dashboard to appear before the optional enrollment choice. `frontend_mobile/context/AuthContext.tsx` publishes the authenticated user before awaiting onboarding hydration. The root route guard in `frontend_mobile/app/_layout.tsx` can then route to the dashboard. `frontend_mobile/app/login.tsx` awaits the login result before checking device authentication and presenting its alert. A background workspace label therefore does not prove this alert has settled.

## Bounded flow change

The iOS acceptance journey now waits up to the existing 30-second bound for the exact alert title, using `^Use device authentication for this account[?]$`. It must tap `^Not now$`, wait for the title to disappear, and then execute the existing workspace assertion and selection.

The old header-or-prompt wait and optional dismissals are removed from this iOS block. The Apple password-manager prompt is separate from app enrollment; the existing selected-simulator preflight already requires `com.apple.WebUI.AutoFillPasswords=0` and fails if its readback differs. No additional simulator security setting is changed.

The Android job, application code, business journey commands and their existing timeouts, consent bootstrap, build and cache behavior are unchanged.

## Fixture boundary

The observed iPhone 17 Pro / iOS 26.4 fixture supports device-owner authentication despite having no biometric identities. The installed Expo local-authentication 58.0.2 implementation maps successful device-owner policy evaluation to `SecurityLevel.secret` (1). The app allows enrollment when that level is positive, which matches the recorded passcode wording and policy result.

A clean app installation alone does not guarantee this capability on every device. The workflow does not enroll biometrics or configure a device passcode. This mandatory prompt is an expectation for the observed iOS acceptance environment; an environment without that capability must fail this expectation for explicit review. Android retains its existing availability-dependent flow.

## Validation and remaining acceptance

The new sequencing assertions fail against the original `7f3e51f8` workflow: one selected guard, one expected failure. The existing guard was renamed to describe device-authentication enrollment. No test count was increased or removed.

The complete registered configuration file passes **21 tests**, and the consent-bootstrap file passes **7 tests**, both with zero failures or skips:

```bash
python -m unittest discover -s frontend_mobile/scripts -p test_native_acceptance_config.py -v
python -m unittest discover -s frontend_mobile/scripts -p test_ios_link_consent.py -v
```

Their 12 recorded source inputs remain unchanged during execution. The negative and positive logs are retained as `ios-enrollment-sync-before.log`, `ios-enrollment-sync-native-config.log`, and `ios-enrollment-sync-ios-consent.log` in the continuation evidence.

These are local workflow-contract results. Installed iOS execution of this correction, including the full existing business journey and system-share assertions, remains pending.

## Simulator preference setup deadline follow-up

The [subsequent installed iOS job on `7fd4d8da`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46452828456/job/141967675998) stopped before app compilation in the unchanged simulator password-preference setup step. Its terminal log explicitly reports that this action exceeded its **one-minute** setup deadline. The selected UUID and successful `com.apple.WebUI.AutoFillPasswords=0` readback were printed at `15:48:47.892` and `15:48:47.903 UTC`; the deadline error followed at `15:48:48.054 UTC`. The step's logged command block began at `15:47:46.351 UTC`, and its shell/environment announcement appeared at `15:48:19.135 UTC`. The retained 83-byte preference receipt is byte-identical to the successful e888 receipt, SHA256 `f48752616b9f6d97e3a6de9c13a01655a4e86ec475ae0ef91b4469df9dd311aa`.

Only this infrastructure setup step's limit changes from **one to two minutes**, the smallest whole-minute bound that covers the observed successful operation and runner overhead. The UUID validation, guest commands, exact zero-readback gate, command failure behavior and lack of retries are unchanged. No enrollment, workspace, business, Maestro driver or overall job deadline changes. The complete Android workflow and all application source remain unchanged.

The existing configuration test file passes **21 tests with zero failures or skips** on the bounded correction. No new mirror test or assertion relaxation was added. This local contract result does not establish installed iOS acceptance; the full new-source native journey remains required.
