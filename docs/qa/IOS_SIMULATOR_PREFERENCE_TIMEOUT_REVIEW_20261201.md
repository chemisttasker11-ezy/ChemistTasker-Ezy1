# iOS simulator password preference timeout

## Observed published-source failure

[Native run 46607213730, iOS job 142502935115](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213730/job/142502935115)
tested published commit `edb52d657308e2d64079cd9d819fa513f4a5bfe2`, tree
`d9a3572e658815b6f22edcd29a9a3a534558468f`. It failed in **Configure password
manager on the acceptance simulator**, at the existing two-minute setup limit.
The app, system-share assertion runner and patched Maestro driver had not yet
been compiled. The installed Safari probe and all application journeys were
unexecuted in this job.

The retained evidence establishes the following sequence:

- The selected iPhone 17 Pro completed its initial migration and boot-status
  checks at approximately `08:48:03 UTC`.
- The password-preference script was printed at `08:48:09–10`; the runner's
  shell/environment header appeared at `08:48:57`, about 48 seconds later.
- No preference receipt or readback value appeared. The step reported its
  two-minute timeout at `08:50:27`.
- The diagnostic screenshot shows the ordinary simulator home screen. The
  artifact contains no `ios-simulator-preferences.txt`.

The previous inline commands did not trace their individual execution. These
records cannot identify whether the guest write or read stalled, nor exclude
host scheduling/resource delay. The adjacent broken-pipe message is not used
as proof of the underlying cause. There is no recorded download failure in this
step and no application assertion was reached.

The complete preference step is identical in published `16dfed7d` and
`edb52d65`. [The earlier iOS job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594301729/job/142459487901)
completed the same commands with an exact zero readback at `07:05:25 UTC`.
That successful setup does not establish the result of the later job.

## Reviewed correction

Source commit `4b54461307c3b73bd5ec8056a1594908f059fc05` is based directly on
`edb52d65`. It introduces a small Python helper for the existing disposable
simulator preference preflight. The selected UUID, guest `defaults` executable,
`com.apple.WebUI` domain, `AutoFillPasswords` key and integer-zero write remain
the same. This is the existing preference used by the pinned
[Appium simulator implementation](https://github.com/appium/appium-ios-simulator/blob/7f0e5d4535fdab30351cda5eef363c76118357b9/lib/extensions/settings.ts).

Both operations and any retry share one monotonic 60-second deadline. A command
wait is capped at 30 seconds, with time reserved for cleanup. Only a timed-out
operation may retry, at most twice, using identical arguments. Each child runs
in a separate host process group. Timeout handling sends TERM, then KILL to any
remaining group, and reaps the child before another spawn can begin. A cleanup
failure stops the helper. This establishes host-child cleanup; it does not
claim independent control of simulator service processes.

A real nonzero command exit fails without retry. A completed read must yield
exactly `0`; spaces and carriage returns are not silently trimmed. The actual
selected UUID and readback remain in the existing receipt, including a wrong
readback. Operation/attempt/timeout diagnostics are now retained in an
additional text log. The workflow retains `pipefail`, so log capture cannot
convert helper failure into success.

The outer setup limit remains two minutes. The 60-second helper budget plus
the observed approximately 48-second script/header interval fits within that
limit; no business-journey or overall-job deadline is increased.

Parsed workflow comparison identifies exactly two changed leaves: this iOS
step's command body and the iOS diagnostic artifact paths. The complete Android
job, all later iOS steps, installed Safari probe, application source, business
flows, permissions and their assertions remain identical to the published
base. The original failed run is preserved; this correction does not retry or
reclassify it.

## Local verification

On the frozen correction, the complete existing/additive Python cohort passed
**107 tests, zero failures, errors or skips, in 26.989 seconds**:

```bash
python -m unittest discover -s frontend_mobile/scripts -p 'test_*.py' -v
git diff --check
```

The registered configuration module now includes five additional controls.
Real subprocess fixtures prove exact-operation retry, termination/reaping of
a TERM-resistant child, bounded repeated failure, and rejection of whitespace
readbacks. A readiness handshake gives each fixture ten seconds to start and
install its deliberate hang before the short test timeout starts. The fixture
has generous overall headroom and no subsecond elapsed-time assertion.
Controlled monotonic time separately proves that write, read, retries and
cleanup share the same deadline. Original UUID, command-failure and wrong-value
controls remain, with explicit assertions that real failures never retry.

| Retained evidence | SHA-256 |
| --- | --- |
| Published failed job log | `3c3033ceb67efa69be2f2e7e87a8870e26431e088f177d943b8481a9e51e6149` |
| Published diagnostic ZIP, artifact `15468490792` | `593142642f51b75b67d52eacb8323d2ab9e5cab257f89886c33ad7d255383089` |
| Earlier published job log | `0427b9e53637f0858b020d2a5569fd013382a4ec91e098a5142fcb576cfeb8dc` |
| Frozen 107-test log | `4bc54e9086167a0d7174a1ebe20de1a9f7d4e8ce02cd83f2c765a08349e69d1b` |
| Helper source | `ced90af88e0f7295da01d7cd942cc07f116459a90b1b0247c6121abdf1d36563` |
| Registered configuration tests | `54757377a983a2b597bec8a1dd159d62f2f213ca698ba4654208c26bffbf5999` |
| Workflow source | `a02135771c60cdf28cd59a0825c669d6a8323d852b2b7936d03cf289841aae3c` |

Raw logs and diagnostic images remain local. This document publishes only the
reviewed scope, commands, outcomes and integrity hashes.

## Remaining installed acceptance

The local POSIX process controls establish the helper's failure/retry contract.
Actual hosted macOS/iOS execution is still required to establish simulator
recovery. It must produce the exact zero-readback receipt and then pass the
original installed Safari positive/interaction/closed probe, complete native
and Package C journeys, engine/leave history and insufficient-balance controls,
invoice/PDF/system-share and dismissal assertions, and location/profile-QR
journeys with their server verifiers. Physical-device and real-provider
acceptance remain separate. No native pass is inferred from the local controls.
