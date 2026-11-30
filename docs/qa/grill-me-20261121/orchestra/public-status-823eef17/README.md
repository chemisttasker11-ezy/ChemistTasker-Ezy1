# Public CI metadata — 823eef17

Observed **1 December 2026, 9:49 AM Brisbane**. This index contains only public GitHub repository,
commit, pull-request and Actions-run API metadata. It contains no job logs,
downloaded artifacts, internal review receipts or findings derived from them.

## Candidate identity

- Repository: [chemisttasker11-ezy/ChemistTasker-Ezy1](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1); API visibility is public.
- Candidate: [`823eef17c923f11494e24af638bfaf00ff2a4988`](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/commit/823eef17c923f11494e24af638bfaf00ff2a4988).
- Product tree: `9e2f72173df26454212fe03f04c08958e9c5957b`.
- Parent: `24b396e5eab11dc514edbdabf02000242ece462b`.
- [PR 281](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281): open; draft `true`; merged `false`.
- This candidate's synthetic merge `7bacbf720a0a4af09cfeb05b505eceb4a6875bb6` has the same tree and ordered parents `f3496d2f0acd4ef89edf6661ce0cbeff53a5a982` / `823eef17c923f11494e24af638bfaf00ff2a4988`.

The candidate is the current PR head.

## Actions conclusions

Thirteen main workflow runs identify this candidate SHA. At this snapshot:
**5 in progress or waiting, 8 success**.

| Workflow | Run | API status/conclusion | Attempt |
| --- | --- | --- | --- |
| AHPRA Provider Runtime | [46538846555](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846555) | success | 1 |
| Architecture Mainline Native Full QA | [46538846885](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846885) | in_progress | 1 |
| Backend Finalization Contracts | [46538846873](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846873) | success | 1 |
| Backend Runtime Audit | [46538846577](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846577) | success | 1 |
| CodeQL | [46538846538](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846538) | success | 1 |
| E2E Runner Smoke | [46538846976](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846976) | in_progress | 1 |
| Fixed Candidate Recovery Acceptance | [46538846546](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846546) | success | 1 |
| Frontend E2E Manual Verification | [46538846905](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846905) | success | 1 |
| Frontend Static and Mobile Lint | [46538846571](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846571) | success | 1 |
| Full Isolated QA | [46538846711](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846711) | in_progress | 1 |
| Public Repository Security | [46538846545](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846545) | success | 1 |
| Serializer Decomposition Contracts | [46538846644](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538846644) | in_progress | 1 |
| Shared Core Consolidation | [46538847101](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46538847101) | in_progress | 1 |

The supplementary [Isolated Live ClamAV Acceptance run 46539036543](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46539036543) has API
conclusion/status **success**. Its workflow head is `dc037df850fa1e2e82ce9570ff33f11b1ba65ebd`;
that wrapper's public workflow file identifies the source it checks out.
This index does not infer its internal test results from the workflow name.

These are GitHub workflow conclusions. They do not by themselves establish
individual test counts, skip/retry disposition, installed-device behavior,
artifact review or full release acceptance. The exact API fields and source
identities are retained in [CI_STATUS.json](CI_STATUS.json).
