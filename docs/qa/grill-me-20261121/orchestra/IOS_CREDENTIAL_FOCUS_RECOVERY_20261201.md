# iOS credential-entry acceptance recovery

## Observed failure

Package C source `76407f0cf346ab3c1653000c68e4824b81aced21` failed the
mandatory enrollment observation in [run 46459282650, job
141990751422](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46459282650/job/141990751422).
The downloaded diagnostic artifact `15404592093` has verified SHA-256
`d81610e9b8c18c5fc917bf692968a69718e87cc1111bbbe060ea3dea7f79cc65`.

The failed-step screenshot and native hierarchy show the expected synthetic
email, an empty password input and **Please enter both email and password**.
Maestro recorded the password-label tap and text command as completed, but the
backend log contains no login request during this journey. The missing
enrollment alert is therefore a consequence of credential entry failing before
authentication, not evidence that enrollment should be optional.

The preceding B [run 46455554103, job
141977444422](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46455554103/job/141977444422)
completed the same label-based login sequence, enrollment handshake, invoice
journey and actual system-share XCTest. That historical pass does not establish
that label taps reliably focus the password field in C.

## Initial correction and source review

The existing email and secure-password TextFields receive fixed, credential-free
test IDs. `TextField` forwards these native input properties to `TextInput`.
No authentication, enrollment, permission, session or validation behavior changes.

The initial iOS journey and both subsequent C password logins now observe email
input focus, type and observe the expected email, invoke the existing keyboard
Next action and observe password input focus before typing its value. The actual
LoginScreen already implements Next through `passwordRef.current.focus()`.
The mandatory sign-in, enrollment appearance, Not now action and enrollment
disappearance remain, with the existing 30-second enrollment limits.

The pinned Maestro 2.11.0 sources confirm the parser and driver contract:

- [YamlElementSelector](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-orchestra/src/main/java/maestro/orchestra/yaml/YamlElementSelector.kt)
  supports the boolean `focused` selector.
- [KeyCode](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-client/src/main/java/maestro/KeyCode.kt)
  accepts `Enter`; [IOSDriver](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-client/src/main/java/maestro/drivers/IOSDriver.kt)
  maps it to the native return key and exposes XCUI `hasFocus` to selectors.

This source review established syntax and propagation, but did not establish that
XCUI reports keyboard focus for the installed React Native inputs. The fresh
runtime evidence below disproved that assumption. The original `focused: true`
matcher is superseded by the native-event observation described below.

## Initial local verification

- Common native configuration: **26 passed**, including negative controls for
  removed focus/value observations and substitution of the previously missed
  label tap for Next.
- C native configuration: **13 passed**, preserving both credential-focus and
  mandatory enrollment observations, exact invited UUID return, account and
  calendar isolation, and financial verification before invoice operations.
- Existing iOS bootstrap controls: **7 passed**.
- Actual LoginScreen lifecycle controls: **7 passed**, using the lockfile's
  TypeScript 6.0.3. New controls execute Next-to-password focus and Go submission,
  preserve secure input, prevent a duplicate login while enrollment is pending,
  and reject a missing password before authentication or enrollment.
- Workflow and C flow YAML parse. The C Android effective command sequence is
  identical to the base's **139 commands**. The entire Android workflow section,
  invoice flow and native system-share assertion source are byte-identical.

These controls have zero skips. The new input-observation contract and screen
ID control failed against the base before the correction. A preliminary
package-style unittest invocation could not resolve six existing Android helper
imports; the repository's direct-script invocations above completed normally.
These are source and isolated-component controls, not a new installed iOS pass.
Fresh cumulative hosted execution and inspection of its native evidence remain
required before crediting the iOS acceptance gate.

## Fresh installed failure at source 12237315

Source `122373156634b4ba0ec309bf20a4166eef00022a` failed [run 46502618955,
job 142144372315](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618955/job/142144372315).
Artifact `15421753273` has independently verified SHA-256
`e4f1035d93977f53cee7375960f9c2203c6365ed52fdfd8463873cbe8ddd876a`.

The initial fixed-ID email tap completed. Sequence 8 then failed the mandatory
email `focused: true` assertion before any credential input. The retained
`step-009-assertCondition-login-email-input.png` shows the Email focus ring and
email keyboard, including Next. Its adjacent hierarchy has 123 nodes, all
reporting `focused: false`. No main-journey login request reached the backend;
the only login record predates the journey and belongs to the authority setup.
Enrollment, Package C, invoice and real system-share assertions were not reached.

The focus ring is already rendered from `TextField`'s native `onFocus`/`onBlur`
events. Its presence directly distinguishes this failure from the earlier missed
password tap. The evidence matches the still-open upstream [Maestro iOS focus
issue 2842](https://github.com/mobile-dev-inc/Maestro/issues/2842). No claim relies
on the speculative explanations in that issue's comments: the failed command,
native screenshot and actual hierarchy are the deciding evidence here.

## Corrected native-event observation

`TextField` now accepts an optional, credential-free `focusedTestID`. On an actual
native focus event, its existing focus state switches the native input identifier
to that ID; on blur the original `testID` is restored. Only the two LoginScreen
fields opt in. Inputs without the opt-in retain their original identifiers. No
additional focus state, artificial focus event, accessibility-state override,
authentication behavior or credential logging is introduced.

All three iOS password sign-ins require the focused email identifier, then the
exact expected email value on that same input. Enter invokes the existing native
Next chain. The flow then requires the focused password identifier and absence
of the focused email identifier before typing the password. The enrollment
appearance, Not now decision, disappearance, 30-second limits and actual
system-share XCTest remain mandatory and unchanged.

Local verification of this correction:

- Actual LoginScreen and TextField controls: **10 passed**. Three relevant cases
  first failed against the unchanged 12237315 source. The added controls prove
  no focus observation from a value or input callback alone, native-event focus
  appearance, blur reset, callback forwarding, secure input and ref preservation,
  and unchanged IDs for inputs without the opt-in.
- Common native configuration: **31 passed**. Package C configuration: **14
  passed**. Negative controls reject missing focus/value/blur observations,
  replacing Next with the missed label tap, returning to XCUI `focused: true`,
  or bypassing mandatory enrollment and downstream acceptance requirements.
- Existing iOS link-consent/bootstrap controls: **7 passed**.
- YAML parsed. Android's effective C sequence remains the same **139 commands**.
  The entire Android workflow section, invoice flow and native system-share
  assertion source remain byte-identical to 12237315.

These controls have zero skips. Fresh installed execution of the corrected
source is still required. Both 12237315 artifacts were also visually inspected:
none of the 12 Android or 3 iOS retained PNGs displays the OfflineBanner, so this
run does not close the separate runtime visual check of its corrected safe-area
layout.
