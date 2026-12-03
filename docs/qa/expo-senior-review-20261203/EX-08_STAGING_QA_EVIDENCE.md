# Expo senior review — EX-08 staging QA comparison base

Mode: LIGHT SENIOR REVIEW (implementation only; final package not accepted).
Source reviewed: 807fd2154c956cbf93a3386d72e5cbeedf1d6059; Phase 3 baseline 10a1e296f3baa767a30b683e4190bd06794b8556.
Historical failure: https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/44950091318/job/136985896972
The failed job logged missing comparison ref, ambiguous HEAD^ and strict audit failure. Source checked: staging-qa.yml, run-staging-qa.sh, audit-shared-core-boundary.mjs, audit-shared-core-boundary.test.mjs, full_isolated_qa.yml and the shared-core consolidation architecture job.

Correction: full-history staging checkout; validate previous push SHA or manual explicit SHA/main merge-base; reject missing, zero, malformed, non-ancestor, shallow or identical bases. Manual main without an earlier explicit SHA fails closed. Pin the validated comparison and explicitly forward SHARED_CORE_AUDIT_BASE to Docker. Keep the existing strict audit unmodified. Include executable Git-fixture regressions in staging and existing shared-core consolidation architecture cohort.

Local test environment: Node 22.16.0, Bash and real disposable Git repositories. The copied audit file's Git blob matched the reviewed remote blob fab02c5ed0f30659514df6d3c0e7d9b4aa8933b2. New resolver blob 37148c8895e7a27c6569c658c1d291ae813694d4; new test blob 894cf043a39f40926b1395e93b97e9dc062f6175.
- bash -n scripts/resolve-staging-qa-base.sh: PASS.
- node --check scripts/resolve-staging-qa-base.test.mjs: PASS.
- node --test scripts/resolve-staging-qa-base.test.mjs: PASS 4/4. Cases: complete multi-commit push range catches a bypass missed by HEAD^; manual merge-base and explicit override plus clean positive control; invalid/missing/non-ancestor/identical inputs fail closed; shallow clone fails.
- Actual GitHub Actions/Docker staging and full exact-head package: NOT RUN in this environment. DNS prevents authenticated git clone, Docker and gh are unavailable. Hosted jobs must be checked separately; no release acceptance.

Library: Light Senior Review (26 Oct), Senior Package Testing (14 Oct) read; UX handbook located and initial chapters reviewed previously. This lane changes CI only, not UI. No production or staging deployment, merge or user data access authorized.
Independent review: pending. Other EX findings and all UI acceptance remain separate.
