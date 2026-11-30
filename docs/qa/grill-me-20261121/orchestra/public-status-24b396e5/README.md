# Public CI metadata — 24b396e5

Observed **1 December 2026, 9:49 AM Brisbane**. This index contains only public GitHub repository,
commit, pull-request and Actions-run API metadata. It contains no job logs,
downloaded artifacts, internal review receipts or findings derived from them.

## Candidate identity

- Repository: [chemisttasker11-ezy/ChemistTasker-Ezy1](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1); API visibility is public.
- Candidate: [`24b396e5eab11dc514edbdabf02000242ece462b`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/24b396e5eab11dc514edbdabf02000242ece462b).
- Product tree: `b47c3ca4efe7d515868c1e1a4c12582beda08562`.
- Parent: `49ce387525fd50bcb9a1db59c856c8957dd02f7d`.
- [PR 281](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281): open; draft `true`; merged `false`.
- This candidate's synthetic merge `c2559a612e323ba66041d3c33e36ebbd8243650b` has the same tree and ordered parents `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982` / `24b396e5eab11dc514edbdabf02000242ece462b`.

This is an earlier candidate. The current PR head is `823eef17c923f11494e24af638bfaf00ff2a4988`; its results are separate.

## Actions conclusions

Thirteen main workflow runs identify this candidate SHA. At this snapshot:
**3 failure, 10 success**.

| Workflow | Run | API status/conclusion | Attempt |
| --- | --- | --- | --- |
| AHPRA Provider Runtime | [46528492348](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492348) | success | 1 |
| Architecture Mainline Native Full QA | [46528492504](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492504) | failure | 1 |
| Backend Finalization Contracts | [46528492396](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492396) | success | 1 |
| Backend Runtime Audit | [46528492243](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492243) | success | 1 |
| CodeQL | [46528492302](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492302) | success | 1 |
| E2E Runner Smoke | [46528492158](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492158) | success | 1 |
| Fixed Candidate Recovery Acceptance | [46528492093](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492093) | success | 1 |
| Frontend E2E Manual Verification | [46528492295](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492295) | success | 1 |
| Frontend Static and Mobile Lint | [46528492107](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492107) | success | 1 |
| Full Isolated QA | [46528492127](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492127) | failure | 1 |
| Public Repository Security | [46528492122](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492122) | success | 1 |
| Serializer Decomposition Contracts | [46528492236](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492236) | success | 1 |
| Shared Core Consolidation | [46528492321](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528492321) | failure | 1 |

The supplementary [Isolated Live ClamAV Acceptance run 46528752456](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46528752456) has API
conclusion/status **success**. Its workflow head is `c57e5807dcbe4e90084a849088ba082be76dc435`;
that wrapper's public workflow file identifies the source it checks out.
This index does not infer its internal test results from the workflow name.

These are GitHub workflow conclusions. They do not by themselves establish
individual test counts, skip/retry disposition, installed-device behavior,
artifact review or full release acceptance. The exact API fields and source
identities are retained in [CI_STATUS.json](CI_STATUS.json).
