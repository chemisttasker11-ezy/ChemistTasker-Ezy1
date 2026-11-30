# Security and static evidence — 2dda5d15

This review belongs to source `2dda5d155c578cf191db422968598e6308ef23d8`, tree `038830417a93d107b3c5e063c14e0e1a8b9fe032`. It reconciles the bounded recovery with fresh scanner/runtime evidence; it is not a new exhaustive repository security assessment or deployment approval.

## Actual CodeQL findings and preserved disposition

[Fresh CodeQL run 46512038417](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038417) completed both Python and JavaScript/TypeScript analyses. Jobs `142177652853` and `142177653525` explicitly checked out the source above. The new artifact ZIP hashes independently match GitHub's retained digests.

The reports contain **107 Python and three JavaScript findings**. The earlier primary assessment recorded in [PR #281](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/281) disposed all 113 original supplied claims: 110 not actionable for those specific claims and three confirmed and corrected. This review credits that recorded assessment; it does not present it as 113 new investigations.

The fresh reports were independently compared with the retained [76407f0c reports](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46459282271). All 110 rule/primary-location/message keys and their multiplicities match. Complete finding multisets also match after excluding only partial line fingerprints and artifact array indices. Nested locations, messages, code flows and related locations remain equal. Every one of the 25 referenced source paths has the same Git blob in the baseline and current candidate.

This establishes no new or changed reported finding or referenced source in this bounded correction. No suppression or alert dismissal was used. It preserves the earlier dispositions and does not imply zero findings, complete vulnerability detection, or verified deployed configuration. Raw SARIF and detailed locations remain outside this public acceptance record under `SECURITY.md`.

The [comparison receipt](comparison.json) retains actual sources, jobs, artifact digests, normalization method, full-result counts and the earlier recorded disposition excerpt.

## Fresh runtime, provider and static checks

| Check | Observed result and scope |
| --- | --- |
| Repository hygiene | [Run 46512037910](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512037910), job `142177651626`, passed tracked-file and history checks. No high-confidence credential pattern was reported across 20,888 historical text blobs. This does not establish every external branch, provider configuration or credential rotation. |
| Installed Python runtime | [Run 46512038041](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038041), job `142177652697`, passed five runtime-release controls, installed the resolved runtime, passed `pip check` and reported zero known vulnerabilities across 135 audited dependencies. Artifact `15423667260` records exact commit `2dda5d15`, Python 3.12.16 and Django 5.2.17. Its ZIP SHA256 is `bd51d273fd4a6baec78d3c9f8d13d0b1e181d78da45f8cc95f62fe9912056ff8`. |
| Production/development containers | Jobs `142177653598` and `142177653416` each passed four startup/PDF tests and both actual `ScraplingBrowserRuntimeTests` methods, with no browser-method skips. The two browser tests took 1.881 and 1.950 seconds respectively. They exercised the installed SDK and real browser against intercepted synthetic DOM, not a live public-register provider. These are separate executions of the same cases. |
| Provider runtime | [Run 46512039718](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512039718), job `142177658287`, passed 24 tests in 1.870 seconds. Its fixtures are synthetic; actual office/public-provider verification remains separate. |
| Frontend/static/mobile | [Run 46512038107](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46512038107), job `142177652573`, passed dependency security, route audit and lint. Lint reported zero errors and 78 warnings; no zero-warning claim is made. |

CodeQL, runtime and provider jobs explicitly checked out the candidate. Static/hygiene jobs checked out synthetic merge `e1f3f638fe2389326a579c0f45a390e1ac5b83cd`. Its independently retrieved Git tree is exactly `038830417a93d107b3c5e063c14e0e1a8b9fe032`, with ordered parents Package B `f3496d2f` and this candidate `2dda5d15`. The comparison receipt records these checkout boundaries.

The supplemental real-daemon scanner result is recorded separately under `../scanner-review/`. A reproducible isolated protocol test does not establish deployed private-storage/scanner configuration or current signature freshness.
