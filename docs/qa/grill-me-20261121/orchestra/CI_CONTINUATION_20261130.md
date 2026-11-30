# CI and browser continuation — 30 November 2026

## Scope and source

This lane resumes the preserved CI worktree at `5d57e9ab0142107096ddaf67639b02e59a52bbc3`. It covers public community capability/startup, chat browser regressions, Next browser verification, and workflow source selection for Packages A and B. It does not implement Package C or authorize release, deployment, or merging.

The backend change is committed as `e151f04ba1ddcd3de45446246ba1a8c0f874f9f2`. This note accompanies the subsequent browser/workflow change. Old worktrees and their uncommitted files were preserved.

## Changes and evidence

### Public community capability

`can_publish_community` now denies anonymous, inactive, or email-unverified accounts before importing onboarding models or the qualification registry. Eligible authors still use the same current profile and canonical verification policy. No profile is manufactured and no verification evidence is changed by a read.

A fresh-interpreter test fails against the former eager-import implementation with Django settings unavailable, then passes with the lazy imports. API tests cover email-only read/reaction rights, refusal of authorship without verification, immediate revocation, and a current AHPRA suspension despite an old stored verified flag.

The old `public_hub.integration_settings` entry point installed only part of the current model graph. Its startup failed when the application imported the notifications model. It now delegates to the real hermetic contract settings and explicitly enables the community feature for that test harness. Editorial tests declare their feature flag through `override_settings`; the production rollout default is unchanged. A fresh process verifies the real application registry and `users.User` account model. The shared-core CI public-content command now includes these capability tests.

### Chat layout and reconciliation

The notification and safety controls used identical sibling React keys. Re-rendering could leave several notification buttons in one header. The controls now have distinct key prefixes while retaining account/room remount boundaries.

The JavaScript mobile boundary now agrees with the existing CSS `max-width: 768px` rule. The former mismatch moved the active conversation outside the viewport at exactly 768px. Below 375px the decorative avatar is hidden and the header gap is reduced, preserving the short conversation title and all actions.

Two focused browser cases failed on the baseline: a clipped short title at 320px and duplicated controls/offscreen conversation at 768px. The resulting 15-case chat suite passes, including five viewport contracts at 320, 390, 768, 1024, and 1440px. These assert one notification control, one safety control, a fully readable short title, reachable buttons, and no header overflow. Existing message, retry, attachment, pagination, edit, deletion, and report behavior remains covered.

Hosted before/actual/difference images at 390 and 1440px were inspected alongside prior local screenshots. Fresh light and dark captures at 320, 390, 768, and 1440px were then inspected after the fix. These are targeted layout evidence; Linux screenshots are not a substitute for the Windows pixel gate.

### Workflow source selection

All checkout steps in the frontend E2E workflow now select the immutable PR head SHA, or the dispatched SHA when there is no pull request. The appearance job already did this. The immutable approved-main appearance reference, separate reference artifact, platform guard, and zero-difference threshold remain unchanged. No snapshots were accepted or regenerated as a new approved reference.

## Verification performed locally

| Check | Result |
| --- | --- |
| Complete `public_hub` suite with real application registry/migrations | 56 passed; migrations took about 4m14s and tests 14.508s |
| Final fresh-process community dependency/legacy-settings checks | 2 passed in 6.999s; one overlaps the full-suite run, and one was added afterward |
| Runtime contract, real PDF rendering, and foundation startup | 6 passed in 19.751s |
| Runtime release-metadata unit tests | 5 passed |
| Vite TypeScript and current shared-core build | Passed |
| Next TypeScript | Passed |
| Vite chat Playwright suite | 15 passed in 4.4m |
| Real Next public/auth Playwright suite | 22 passed, 1 intentional Vite-only skip, in 1.7m |
| Real Vite to Next navigation | 1 passed in 11.6s against the same live Next server |
| Edited workflow YAML and runtime-audit shell syntax | Passed |
| Whitespace/error check | `git diff --check` passed |

The first Next attempt ran alongside another build and reached the 30-second deadline during the long account-isolation journey. Its trace showed successful restoration of account A's drafts followed by the deadline at account B's submit. A concurrent navigation probe also outlived that helper's Next server; its trace recorded `ERR_CONNECTION_REFUSED`. The final run keeps one server alive and runs checks sequentially. The complete Next suite then passed, including the same draft journey in 18.5 seconds, with unchanged assertions and time limits.

### Reproduction commands

Use the normal hermetic test environment required by repository CI:

```sh
python backend/manage.py test public_hub --settings=core.contract_test_settings --verbosity=1 --noinput
python backend/manage.py test public_hub.test_community_capability.CommunityDependencyTests --settings=core.contract_test_settings --verbosity=2 --noinput
python backend/manage.py test core.test_runtime_contract core.test_pdf_rendering_contract core.test_foundation_startup --settings=core.contract_test_settings --verbosity=2 --noinput
python -m unittest discover -s scripts -p test_backend_runtime_releases.py -v
```

From `frontend_web/e2e`, the browser subjects are `frontend-chat.spec.mjs`, the `login` cases of `frontend-smoke.spec.mjs` against the actual Next server on port 3000, and `frontend-next-live.spec.mjs` with a Vite build configured for that Next origin. The local harness only supplies the available Chromium executable and isolated output/preview paths; it does not replace application components or loosen assertions.

Local evidence is retained under `/workspace/scratch/54e19c3ff692/lanes/ci/evidence-ci/`, including `public-community-after.log`, `community-startup-after.log`, `runtime-contracts.log`, `runtime-metadata-tests.log`, `chat-layout-baseline.log`, `chat-after.log`, `chat-layout-capture.log`, `next-browser-final.log`, and `next-cross-origin-final.log`. The initially failed Next traces are retained separately from the final run.

## Remaining hosted gates

Neither Docker nor Podman is available in this executor. The existing runtime workflow's development-only source mount and matrix shell syntax were reviewed, and actual non-container runtime/PDF tests passed. Development and production image build/run acceptance still belongs to the hosted runtime audit.

The strict Windows appearance comparison must still run on the integrated candidate. Feature additions intentionally change chat controls relative to the frozen approved-main source. Review the independently captured reference, candidate, and difference images; do not turn the candidate into its own reference or relax the threshold to erase those differences.

This lane does not claim hosted checks have passed on a published final SHA, and it does not replace the integration branch's PostgreSQL concurrency gates or final combined client checks.
