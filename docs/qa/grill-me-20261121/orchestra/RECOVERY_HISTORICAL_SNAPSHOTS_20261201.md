# Historical snapshot source recovery — 1 December 2026

## Result

The two snapshots under `/workspace/scratch/1bef3a2ef1c9` were compared by file
content even though their old worktree metadata points to a missing checkout.
Their metadata was not repaired, and their files were not altered.

| Snapshot | Selected source/config files | Published baseline | Result |
| --- | ---: | --- | --- |
| `release-rehearsal` | 2,598 | `e80a89784d6481da2604dee86c342281bf92bbfe` | Every selected file is byte-identical; no added, modified, or missing selected source. |
| `ios-share-verification` | 2,632 | `71a65b938a5087a932e370533375c3e864b9e64a` | 2,629 identical files, two modified acceptance files, and one added acceptance helper; no missing selected source. |

Both baseline commits are ancestors of the published candidate
`637a4c6ceaafce84d9c85e3313571ea998b0059c`. Thus the release rehearsal contains no
unpublished substantive source. The three iOS variants are a superseded
acceptance experiment, preserved below; they are not a missing product feature.

## Exact unpublished iOS variants

| Path in snapshot | Git blob hash | Disposition |
| --- | --- | --- |
| `scripts/verify-ios-share-sheet.swift` | `2d84671fca516f3b00229408c62cf3f50be59196` | Test-only Vision OCR verifier for the revision-2 filename, PDF label, Copy and Save to Files text. |
| `.github/workflows/native_mobile_acceptance.yml` | `112a21ffe57e649fc9db3bd53a8df9b456be22ae` | Adds compilation and screenshot/OCR execution of that helper; otherwise identical to the published baseline workflow. |
| `frontend_mobile/.maestro/invoice-acceptance.yaml` | `fd8253d18d5b08e66e5fc206ac1be3d909b23d3c` | Keeps Android's assertion and delegates iOS's final sharing assertion to the OCR step; otherwise identical to the baseline flow. |

Published commit `0be2cec08282fd6efdfb18330b19e9d3f5bd687e`, directly after that
baseline, handles the same Maestro/SharingUIService boundary with a standalone
native XCTest assertion. It requires the revision-2 document and actionable
Copy and Save to Files controls in the real sharing service, without replacing
the application or sheet. Its retained rationale is
`docs/qa/IOS_SYSTEM_SHARE_ACCEPTANCE_20261031.md`, which explicitly does not
accept image-only verification. Current C continues to invoke the native
assertion, followed by the separately tested dismissal step.

The original native assertion source in that published commit and the root
integration checkout on review are byte-identical, with SHA-256
`9a9ba1a2cc03820a66e8787e5d5b080288fd7bd56ca0e231935fc3de65e28070`.
Restoring the old workflow would also revert later toolchain, selector, and
bootstrap repairs. The experiment is therefore archived rather than restored
to active source.

## Method and preservation

The bounded scan selected source and configuration extensions and conventional
build/config filenames; its exact extension, filename, and directory exclusions
are in `evidence/recovery-historical-snapshots-20261201/comparison.json`.
Dependencies, generated builds, coverage, screenshots, caches, and documentation
were excluded. Each selected file was hashed using Git's blob framing and
compared with the same-path `git ls-tree` baseline entry. The published ancestry
was also enumerated with `git rev-list --objects`, identifying precisely the
three content variants that were not already reachable. Expected baseline paths
were checked in reverse to detect missing files.

The final strict exclusions yield the counts above. The preliminary inventory
included two additional artifact files in each snapshot; excluding those did
not change the three unique-source findings.

`superseded-ios-pixel-verification.patch` is a lossless archival patch against
`71a65b938a5087a932e370533375c3e864b9e64a`. It uses zero context (`git apply --unidiff-zero`) and was checked
and applied only in a temporary directory containing the three baseline paths, then all reconstructed
files were compared byte-for-byte with the snapshot originals. `comparison.json`
includes their individual SHA-256 hashes. `SHA256SUMS` authenticates the saved
manifest and patch.

No snapshot source, original branch, original index, or remote was changed by this audit.
The preserved patch is historical evidence, not a passing native acceptance
result or a proposal to replace the current mandatory XCTest gate.
