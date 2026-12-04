# Android leave-history assertion review — 1 December 2026

## Original installed result

[Native run 46594301729, Android job 142459487519](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46594301729/job/142459487519)
tested published source `16dfed7d3b98104a84003f7517a8aa2661dd2a98` and failed
step 15, **Run Android restart, persona, deep-link and camera smoke**.
The first causal failure occurred in the additive native-engine journey:
the 30-second history scroll could not match `COMMITMENT.*-7[.]5 fixture-hours`.
The failure was recorded at 07:43:14 UTC; diagnostics uploaded at 07:43:18.
The original run remains failed.

The artifact is `15462874911`, `native-android-diagnostics`, 7,361,840 bytes.
Its downloaded ZIP matches the GitHub artifact digest. The exact executed
flow, command metadata, screenshot, accessibility hierarchy, backend log and
native HTTP receipt are retained locally.

The screenshot and hierarchy show the complete record:

```text
#3 · COMMITMENT · -7.5 fixture-hours
Source: LEAVE_APPROVAL · 1 · Leave #1
```

The record occupies `[87,1097][995,1147]` in the retained hierarchy. The same
screen shows posted **10**, approved commitments **7.5**, and available
**2.5 fixture-hours**, plus the unknown-balance account. The HTTP receipt
records the signed leave decision returning 200 and the refreshed balance
request returning 200. This is evidence that the expected UI record exists;
it does not replace the subsequent server invariant verifier, which was not
reached.

The actual Android artifact records **Maestro 2.11.0**. Its release tag
`cli-2.11.0` resolves to upstream commit
`c8c361be1cc89b2e742f185466a302a22778be6b`.
The exact [Filters.kt implementation](https://github.com/mobile-dev-inc/Maestro/blob/c8c361be1cc89b2e742f185466a302a22778be6b/maestro-client/src/main/java/maestro/Filters.kt)
uses `regex.matches(value)` for text and accessibility labels, including its
newline-stripped variant. This matches the whole label. The old selector
starts with `COMMITMENT` while the rendered label starts with the ledger ID.
The separately reviewed iOS driver uses 2.13.0; that is not the Android
toolchain identity.

## Exact correction

Commit `20cb03202876155a01f0be2ca471f77014f9972a` changes only the native
flow's two receipt selectors and their configuration tests. Both the scroll
and the following assertion now require:

```text
^#[1-9][0-9]* · COMMITMENT · -7[.]5 fixture-hours$
```

The positive numeric receipt ID remains dynamic. The selectors require the
exact separators, record kind, minus sign, amount and unit. No arbitrary
prefix/suffix wildcard is introduced. Both original actions remain mandatory.

Parsed-YAML comparison against published `16dfed7d` finds **96 top-level
journey commands** and exactly two changed string leaves: command 79's scroll
text and command 80's assertion, using zero-based indexes. All other commands,
ordering, timeouts, visibility thresholds and conditional rules are unchanged.
Application code, backend fixtures/verifier and workflow wiring are unchanged
by this correction.

## Actual execution boundaries

| Phase on original `16dfed7d` | Observed result |
| --- | --- |
| Android build/install and initial native acceptance | Passed preparation; installed login, persona/workspace cold-restart recovery, admin/attendance links and camera observations completed. |
| Existing Package C journey | Completed. The backend verifier emitted `NATIVE_PACKAGE_C_DISPUTE_DECLINE_SCOPE_NO_FINANCE=PASS` at 07:40:18, before adding engine fixtures. |
| Additive posting-purchase preparation and recovery | Synthetic price/terms, explicit consent, saved unpaid purchase, cold restart and retained posting fields were observed. |
| Additive leave approval before history assertion | Known/unknown balances, signed approval review, approval result and refreshed 10/7.5/2.5 quantities were observed. |
| Additive history assertion | Failed because the selector omitted the visible record's ID prefix. Command metadata contains 78 completed entries, three skipped OS-open conditionals and one failed entry. This is not a complete engine pass. |
| Remaining engine commands | Zero-balance/insufficient-entitlement UI and disabled approval checks were not reached; `verify_native_engine()` was not run. |
| Later invoice/PDF/email/system-share and return flow | Not reached. No acceptance claim for these journeys. |
| Later optional-location attendance and profile-QR journeys and their server verifiers | Not reached. No acceptance claim for these journeys. |
| Compiled Android preallocation mitigation | Its independent subsequent step emitted `ANDROID_PREALLOCATION_MITIGATION=PASS`; this does not make the failed smoke step pass. |

## Local validation and independent review

- `python -m unittest discover -s frontend_mobile/scripts -p 'test_*.py' -v`:
  **102 tests passed, zero skips, 24.582 seconds**.
- The retained actual hierarchy contains 29 relevant labels. The old selector
  matches zero; the corrected selector matches exactly the displayed `#3`
  commitment row.
- Java `Pattern.matches` on those retained labels independently reproduced
  those counts. Twelve altered receipts were rejected: missing/invalid IDs,
  changed kind, sign, amount, unit, separators, prefixes or suffixes. A valid
  different positive ID also passed. This used Java 21.0.13.1 locally; it is
  regex proof, not Android device execution.
- Independent review verified the screenshot/hierarchy, exact Android 2.11
  implementation, two-leaf flow diff, control result and evidence hashes.
- `git diff --check` passed.

A fresh installed run on the corrected final source remains required. No
old-head pass accepts the new backend, and the original failed Android
run is not relabeled as passed. No workflow was rerun or remote state changed.

## Evidence hashes

Raw evidence remains outside source history under
`/workspace/scratch/329b5223d4bc/hosted-16dfed7d-review`.

| Local evidence | SHA-256 |
| --- | --- |
| `native-android-diagnostics.zip` | `13349f575b0d8bd07b9323384e1b03002efbae204573d49eb5e035595f87fcee` |
| `job-142459487519.log` | `df70763e5616b14cc2d437c9ef13520b1ea0329892a22d7233e57f795da9f61f` |
| `android-engine-history-failure.png` | `94843a3e2e456d6859e1f260222275d994f75c7eef9abdd6eeaad07e027c8a25` |
| `android-engine-history-failure-hierarchy.json` | `d20a08b49890756eae3c2ac2dc5550437ffd4836f37b3b79d5b4e985992c2559` |
| `maestro-2.11.0-Filters.kt` | `5d9b4922974b9e17ab1fc512f1cc7a1d0e68da6b8f4828ca76107dde769c06b6` |
| `android-history-actual-hierarchy-proof.json` | `e18b0ba54a8ae151c6242f6bb5ab3f32f9ece6293d0aa3985b813f7bb55b4805` |
| `android-history-jvm-regex-proof.log` | `9bfeb5c634f202e517ee55571835364b703d19809a4fdeccbabd268431cd3b5d` |
| `android-history-selector-existing-controls.log`, one directory above | `08f293fe46dc07c1160cbb86f8336220fb7e65aa53fecd4fdd61cc5cc88d82a9` |

The upstream Filters.kt Git blob is `f3adf5fb88d82a5f043073a5e76b217d1d154394`.
The corrected native flow SHA-256 is
`38d6f730a0ecf6d0a615cdefdeae01f880bfaa38f63bb4f699cf05e66474c38f`.
