# Security and static evidence — 12237315

The exact source is `122373156634b4ba0ec309bf20a4166eef00022a`, tree
`8f92730f5f63d37a80501aabf275074606816727`. This is a bounded acceptance
reconciliation, not a new exhaustive security assessment or deployment approval.

## CodeQL findings and prior disposition

The [new analysis](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618782)
completed for Python and JavaScript/TypeScript. Both checkout logs identify the
exact source above. Downloaded artifact ZIP hashes match GitHub's retained
digests. The reports contain 107 Python and three JavaScript findings; the green
workflow by itself does not mean zero findings.

The prior source's recorded primary review in
[PR #281](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281)
disposed all 113 original supplied findings: 110 not actionable for their
specific claims and three confirmed and corrected. That recorded conclusion is
credited as earlier review, not presented as 113 new investigations in this
correction turn.

The fresh reports were independently compared against the actual retained
[76407f0c reports](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46459282271):

- All 110 rule/primary-location/message keys match, including multiplicity.
- After matching those keys, every full finding is unchanged when artifact
  array indices and partial line fingerprints are excluded. Messages,
  physical locations, code flows and related locations remain equal.
- All 25 source paths referenced by those findings have identical Git blobs
  between `76407f0c` and `12237315`.
- No added or removed finding, suppression or alert dismissal is claimed.

This establishes that the bounded corrections did not change the reported
finding set or its referenced source. It preserves the recorded prior
dispositions. It does not establish that CodeQL finds every vulnerability,
reproduce the private detailed assessment, or cover deployed configuration.
The public [comparison receipt](comparison.json) retains source IDs, run IDs,
artifact hashes and comparison method. Raw SARIF and detailed finding locations
are not republished in this public acceptance note, following `SECURITY.md`.

## Other current-source checks

| Check | Actual evidence and limit |
| --- | --- |
| Repository hygiene | [Run 46502618941](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618941), job `142144372285`, passed tracked-file and history checks. The log reports no high-confidence credential patterns across 20,875 historical text blobs. This is not a guarantee about every external branch, provider setting or credential rotation. |
| Resolved Python runtime | [Run 46502618768](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618768), job `142144371496`, installed the actual runtime, passed `pip check` and reported no known vulnerabilities in that resolved dependency set. Artifact `15419227964` ZIP SHA256: `69816b023511dc92c1ffc5679c9be1851524e726a6400ad3a98334cba690ce9d`. |
| Production and development containers | Jobs `142144371902` and `142144372126` both passed installed-graph/startup checks, four runtime/PDF tests and two actual browser tests against intercepted synthetic provider DOM. These are separate executions, not additional unique test coverage. |
| Provider runtime | [Run 46502618756](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618756), job `142144371610`, passed 24 tests. Its provider/browser fixtures are synthetic; real public-register and office-provider behavior remains separate. |
| Frontend/static/mobile lint | [Run 46502618963](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46502618963), job `142144371542`, passed installed mobile dependency security verification, native route audit and lint with zero errors and 78 warnings. A green lint workflow is not a zero-warning claim. |
| Production configuration checks | Recovery companion job `142144373874` passed deployment-routing/container configuration, strict Django security checks, explicit cookie/auth invariants and seven historical-route controls. Its configured hosts are disposable `.invalid` fixtures; no production deployment occurred. |

The real isolated scanner receipt is documented separately in
[`../scanner-review/independent-review.json`](../scanner-review/independent-review.json).
Its pinned reproducible definitions and real daemon execution do not establish
deployed scanner configuration or current definition freshness.
