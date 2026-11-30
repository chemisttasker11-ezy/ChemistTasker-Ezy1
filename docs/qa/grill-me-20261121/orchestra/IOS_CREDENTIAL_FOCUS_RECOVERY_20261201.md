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

## Bounded correction

The existing email and secure-password TextFields receive fixed, credential-free
test IDs. `TextField` forwards these native input properties to `TextInput`.
No authentication, enrollment, permission, session or validation behavior changes.

The initial iOS journey and both subsequent C password logins now observe email
input focus, type and observe the expected email, invoke the existing keyboard
Next action and observe password input focus before typing its value. The actual
LoginScreen already implements Next through `passwordRef.current.focus()`.
The mandatory sign-in, enrollment appearance, Not now action and enrollment
disappearance remain, with the existing 30-second enrollment limits.

The pinned Maestro 2.11.0 sources confirm the command contract:

- [YamlElementSelector](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-orchestra/src/main/java/maestro/orchestra/yaml/YamlElementSelector.kt)
  supports the boolean `focused` selector.
- [KeyCode](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-client/src/main/java/maestro/KeyCode.kt)
  accepts `Enter`; [IOSDriver](https://github.com/mobile-dev-inc/Maestro/blob/cli-2.11.0/maestro-client/src/main/java/maestro/drivers/IOSDriver.kt)
  maps it to the native return key and exposes XCUI `hasFocus` to selectors.

## Executed local verification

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
