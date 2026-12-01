# Hosted Shared Core and native recheck — 1 December 2026

This review preserves the original hosted failures on published source
`16dfed7d3b98104a84003f7517a8aa2661dd2a98`. Both workflow metadata responses
identify that exact head and run attempt 1. The corrected candidate has not
been given those workflows' result. The last status check was at
**07:42:21 UTC**.

## Installed iOS failure and bounded correction

[Native run 46594301729, iOS job 142459487901](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594301729/job/142459487901)
failed step 24, **Verify visible and closed Safari with the installed driver**.
The driver build/install step passed and produced its receipt. The isolated
control app launched, its native ready label appeared, and the browser-open
tap completed. The first 30-second browser-heading assertion failed.

The retained screenshot visibly contains the exact expected heading
`Visible Safari driver control`, the web button, and the pending result.
The loopback server returned HTTP 200. The corresponding accessibility
hierarchy contains only the host app and status bar. All 66 driver guard
records report `active=false`.

The pinned upstream `XCUIApplication+Helper.m` produces the exact `bundleId`
key consumed by the guard; this is not a dictionary-key mismatch. Its
`activeAppsInfo` list contains only the host app. In the same artifact,
`XCTDProcessMonitor` and `XCTestSession` explicitly report SafariViewService
PID 90186 as **running foreground** at 07:28:10.867020 and 07:28:10.867115.
The visible hosted extension is absent from that active-app enumeration.

The original inactive-browser diagnosis remains valid: the earlier system
prompt failure involved a closed/background Safari service and a 69-second
snapshot. Removing all visibility protection would reopen that problem.
Its original evidence remains in `IOS_INACTIVE_SAFARI_DRIVER_REPAIR_20261201.md`.

Source correction `91d1ae37c85aaca5d31039ea32d41f3fdb8224a2` has two changed
script files, based on `c4c10f56f9744a6f19110bff525ba1483ab228f1`. It samples
Safari state once and permits the observed foreground state or the existing
active-accessibility membership. The original foreground/background running
predicate then uses that same sampled state.

| Sampled Safari state | AX-active membership | May reach the existing snapshot |
| --- | --- | --- |
| Foreground | Present or absent | Yes |
| Background | Present | Yes |
| Background | Absent | No |
| Suspended, not running, or unknown | Present or absent | No |

Both state and membership are logged. The snapshot implementation,
`containsWebView`, depth cap, fallback and error handling are unchanged.
The archive/JAR pins and non-simulator byte-preservation checks are unchanged.
The exact generated replacement is reversible to the original guard, and
the source test now also checks a single state read and both predicates.

The native workflow, all Maestro flows, isolated browser control app/page,
original app code and assertion timeouts are byte-identical to the published
source. The mandatory browser control still requires real web interaction,
the changed DOM result, standard dismissal, native return and absence of the
closed browser content. No optional assertion or failure suppression was added.

### Local proof and remaining installed work

| Check | Observed result |
| --- | --- |
| `python -m unittest discover -s frontend_mobile/scripts -p 'test_*.py' -v` | 101 tests passed, zero skipped, 21.964 seconds |
| Real pinned upstream archive | SHA-256 verified; 216 extracted files compared |
| Changed upstream source | Only `maestro-driver-iosUITests/Routes/Handlers/ViewHierarchyHandler.swift`; exact guard reversal restores all original bytes |
| Generated handler SHA-256 | `8f8d4b6fa80dd5da195b15853855defa75a26c20b34fa0d88f3cbedc3041ff8b` |
| Independent review | Source predicates and retained probe reviewed; archive/handler comparison and test-log digest independently reproduced |
| `git diff --check` | Passed |

The Linux checks do not execute XCTest. The installed positive/closed browser
control and original system-prompt journey must pass on the corrected native
candidate. In the original failed job, steps 25–28 were skipped: app smoke,
actual PDF system-share proof/dismissal, and optional-location/profile-networking
journeys remain unproved by this run. A compiled driver is not native acceptance.

The Android job `142459487519` remained **in progress** at step 15, **Run Android
restart, persona, deep-link and camera smoke**, at the last read. Build,
installation and preceding preparation passed. No terminal Android result
or Android diagnostic artifact was available at that read.

The subsequent terminal Android failure, retained passed phases and reviewed
receipt-label correction are recorded in
`ANDROID_LEAVE_HISTORY_ASSERTION_REVIEW_20261201.md`.

## Shared Core terminal failures mapped to the recovered candidate

[Shared Core run 46594301753](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594301753)
completed with failure at 07:32:47 UTC. Shared core, kiosk, boundary audit,
architecture audit, Vite and Next jobs passed on the published source.

| Job / failed step | Original result | Existing reviewed candidate correction / evidence |
| --- | --- | --- |
| `142459488202`, step 11, Auth and account contracts | 762 tests, two failures, 60 skips | Public shared-link fixture gains a verified proprietor (`4d5223c4`); pharmacy roster projection avoids repeated authority queries (`bb0ea629`). Exact workflow command now passes locally: 766 tests, zero failures/errors, 60 skips, backend tree `af1564572c2777f4234823366b66cc6fe8cc3b1e`. See `AUTH_ACCOUNT_HOSTED_GATE_RECHECK_20261201.md`. |
| `142459915760`, step 16, Mobile calendar, attendance, invoice and workspace contracts | 538 tests, 535 passed, three failed, zero skipped | Two M5 pay-heading tests rejected the real shared-core import; the M4 organization-referral mount rejected `RegionalEscalationPolicy`. All three map to `3afd0d176a2e8ed949a6589c575cdc7c8bf1401d`; strict unknown-import handling and business assertions remain. Full corrected local client evidence is in `FINAL_CLIENT_WORKFLOW_REVIEW_20261201.md`. |
| `142459488397`, step 8, PostgreSQL concurrency contracts | 2,484 tests, 84 failures, three errors, zero skips, 1,708.083 seconds | Detailed causal grouping below; the final cumulative PostgreSQL run is owned separately by the orchestrator. |
| `142475895409`, step 2, Require every independent gate | Failure | Consequence of failed backend, mobile and PostgreSQL jobs, not an additional source defect. |

The 87 PostgreSQL failure/error blocks group as follows. This maps old failed
source to specific candidate corrections; it does not substitute for final
aggregate execution.

| Causal group | Original blocks | Candidate mapping |
| --- | ---: | --- |
| Missing pharmacy prices rejected completed-cover approval and downstream cover consent/invoice/workforce controls | 72 failures | `d22f6daf` preserves completed worked evidence while translating both validation types at pricing-incomplete boundaries; exact final invoice rate/segments remain validated. Positive legacy-price fixtures completed by `f1c382bb`. |
| Positive public fixtures lack the now-required verified proprietor | Four failures | Ratings/public link: `4d5223c4`; suspension race: `a3439055`; booked ABN control: `f1c382bb`. Original policy/authorization assertions retained. |
| Paid payroll-freeze fixtures reuse an already fee-covered worker/post/date | Seven failures | `77403f34` uses a separate payable post within the same payroll period, an expired trial and independent 3,000-cent assertions; original settlement/freeze/replay controls retained. |
| Paid leave fixtures lack scoped ordinary-hours/balance evidence | Two errors plus one overlap permission-count failure | `77403f34` supplies scoped source and review tokens; losing overlap must reach the exact overlap refusal rather than an unrelated missing-source failure. |
| Booking-lock race's public acceptance stops before joining its barrier | One error | `5813507e` supplies the verified proprietor in `BookingLockOrderTests`; original lock ordering, barrier and result assertions retained. |

No additional unresolved backend cause was identified from these published
logs. The exact final backend aggregate result is recorded separately; the
87 old failure/error blocks are not relabeled as passed.

## Retained local evidence

Raw logs/artifacts remain outside source history under
`/workspace/scratch/329b5223d4bc/hosted-16dfed7d-review`.
The source commit contains no raw logs or simulator screenshots.

| Evidence | SHA-256 |
| --- | --- |
| `native-ios-diagnostics.zip`, artifact `15463001500`, 5,590,859 bytes | `fd1de265b60a552c58e65ddcfa8add85427030ac8cef1a61da7f737e83cad871` |
| iOS job `142459487901` log | `0427b9e53637f0858b020d2a5569fd013382a4ec91e098a5142fcb576cfeb8dc` |
| Mobile job `142459915760` log | `7dcdc6b623f50a39f8036b61c0e378cdb692d1a098e51958b6c2563cefafd2d8` |
| PostgreSQL job `142459488397` log | `777f4eee61240a9eb8f52bf3a4cdc9c0135d38e19b01a958c7d6aab34545a0bc` |
| XCTest foreground-state excerpt | `76de4b397f1d1de560a4110aca6f3fa113eb8e54302f41597f68cf99c30076ab` |
| Real upstream archive comparison JSON | `f135e2511875f30861b78bc605768bca4c0d53cf65104e5b10a9e814f0c2ea65` |
| Existing 101-control run log, stored one directory above | `3d997703664e0dcd9a18bbc9dad37d3dc505b9cc12dac20d3ee8d78b393cfa1d` |

No workflow was rerun, source was pushed, or other remote state changed during
this review.
