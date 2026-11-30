# Synchronize iOS acceptance with the actual enrollment prompt

The failed B evidence is retained. Run
[46433158944](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46433158944),
iOS job `141897991662`, tested `e888d4154a0faf85431237aa54387886eb74601f`.
Compilation, its cache save and Maestro installation succeeded. The actual
journey failed at the first `Admin, Native Pharmacy A` selection; restarts,
camera, invoice and system-share assertions were not reached on iOS.

The earlier optional `Not Now` / `Not now` controls ran during a loading frame
and both warned. The later failed-step screenshot and hierarchy show the native
alert **Use device authentication for this account?**, with **Not now** and
**Enable**, covering the dashboard. The persona sheet never opened. This is an
observed sequencing race; it does not establish a missing admin grant or a
WorkspaceSwitch label defect.

## Lifecycle and correction

The exact B and initial cumulative C (`78220c643b55e69faf63715ae5e4c402bc6be257`)
sources have identical `login.tsx` blob
`c5a1289ea76b984fe1b90e37e0bdb9a91b9f5b8d` and `biometricAuth.ts` blob
`d3349e565b679acb444bd8abe2ad8d7b5e96ebeb`. Every mobile-verified password login
checks asynchronous device availability and, when available, offers enrollment.
**Not now only resolves the Promise; it stores no per-account decline.** Saved
biometric identity supplies the separate saved-session login button. Unavailable
devices, unverified mobile accounts and saved-session sign-in do not take the
same enrollment path.

The configured iOS simulator demonstrated availability through its actual
PIN/passcode enrollment alert. Its password-login acceptance now requires that
exact title (literal `?` matched by `[?]`), declines through the mandatory
**Not now** action and observes the title disappearing before the existing
workspace assertions. The equivalent common correction was published independently as
`6a435801d0e8ad5f0827b812142651bffbc29019` and is preserved unchanged. It removes
the earlier optional prompt attempts after the observed guest AutoFillPasswords
setting has disabled that separate system prompt. All existing persona,
restart, camera, invoice and share assertions remain.
The Android journey is unchanged. No product/authentication source, preference,
provider behavior, native compiler setting or timeout limit changes. Each
wait retains the existing 30-second ceiling. C's two additional password logins
receive the same platform-scoped sequence in a separate C-only commit. This
follow-up contains only independent executable controls, additive registration
and evidence. It does not replace or duplicate the published B flow correction.

Five executable controls load the actual LoginScreen and cover first/new/
returning-account decline, delayed availability, unavailable devices, mobile
verification and saved-session login. The delayed test proves this login handler
waits for the decision; the hosted screenshot separately proves root auth routing
can expose a dashboard before that asynchronous prompt. These controls passed
5/5, zero skips, and are registered in both native jobs after dependency setup
and in the existing mobile/Full QA cohorts. The 23 native configuration controls
pass, including negatives that optionalize the decline or remove either prompt
observation. Workflow YAML and the staging shell parse successfully.

## Preserved failed evidence

Artifact `15391913179`, `native-ios-diagnostics`, is 14,026,945 bytes, expires
2027-02-28, and has SHA-256
`c6ec9098b05ec4620b04107dd7d5dd2285ed79ab499a51abfcce893daf0ead17`.
The downloaded archive was hash-verified before inspection.

| Artifact member (under the 2026-11-30_152053/native-acceptance directory) | SHA-256 |
| --- | --- |
| Failed Admin-step screenshot | `17cc2712f6fa9cf76a23c47cd98cf9634cfaebf6baeee393479705c2be3085d2` |
| Failed Admin-step hierarchy | `c8035dc3eab7312ce227f8c5790c70060ac30bfc8867e99c6f59ecbba47265f5` |
| Earlier optional Not now screenshot | `499a0c839d52efc0649a8b0ebc3209527563829850b409c7b487cb30d0ea6514` |
| Earlier optional Not now hierarchy | `6d3a4f336fc5fc9506db2adf836484d74171515960b7e81cd57f2edaeec41b0f` |

The failed run is not converted into a pass. A new exact-head iOS journey and
system-share result remain required after this reviewed correction.
