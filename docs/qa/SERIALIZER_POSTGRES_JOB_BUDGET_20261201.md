# PostgreSQL serializer job budget

## Observed incomplete run

Published source `edb52d657308e2d64079cd9d819fa513f4a5bfe2` was tested in
[Serializer Decomposition Contracts run 46607213776](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46607213776).
The PostgreSQL job `142502933744` checked out that exact commit and was cancelled
before its test runner produced a completion summary. Its 2,034 discovered
tests must not be reported as completed or passed.

| Event | UTC on 1 December 2026 |
| --- | --- |
| PostgreSQL job started | 08:28:16 |
| Unchanged 27-label test command started | 08:29:23 |
| Database setup finished; 2,034 tests discovered | 08:31:51 |
| Last recorded test request | 08:53:27.675 |
| Runner reported cancellation | 08:53:28.918 |
| Job cleanup completed | 08:53:32 |

The workflow allowed 25 minutes for the entire job, including installation,
container startup and migration setup. Test requests continued every few
seconds immediately before cancellation. The earlier two error annotations
match deliberately injected exceptions in existing outage/history controls;
there is no terminal unittest failure summary. These observations strongly
support job-budget exhaustion. The connector did not expose the check-run
cancellation annotation, so this is a timing-based causal inference, not a
claim of a directly retrieved timeout annotation or a passed PostgreSQL suite.
The separate SQLite job ran 2,034 tests with 245 existing skips and no failures
or errors.

## Bounded configuration correction

Source `00aea68f7a6b9ecc0bd0475549eca90383f48e46` changes only the serializer
workflow: its matrix explicitly supplies 45 minutes for PostgreSQL and retains
25 minutes for SQLite. The 27 test labels, PostgreSQL settings/service,
assertions, installation, migration checks and execution commands are unchanged.
The services-and-steps source block is byte-identical. Parsed YAML is identical
after normalizing only the new timeout values; the explicit matrix values and
all 27 labels were checked locally. No application or test source changed.

| Retained evidence | SHA-256 |
| --- | --- |
| Original cancelled PostgreSQL job log | `063438abc95a5076e3ca95681210f8a2075094a6f866cce19eaf634291303b1e` |
| Exact unchanged test command | `3ae31f0bde8331ec2ba97a597c78e5cf742792c93a0f4b859b44d7bf444cb820` |
| Corrected workflow | `af071dc125ebf182b3102eb41414e72f56fcbcabefdba389457f427dd67fd8ba` |
| Parsed-configuration validation receipt | `440ddfcc941df4e6478c2b373a0b142bd71e8379dad2e72639029e22a221bb80` |

Raw logs and the local validation receipt are retained outside the repository.
No old-source rerun or remote action was performed for this correction. A
complete hosted PostgreSQL run on the corrected source remains required.
