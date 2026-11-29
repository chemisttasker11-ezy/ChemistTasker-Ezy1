# CI evidence register — 29 November 2026
Workflow links are https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/<run ID>. Only returned runs associated with the queried head are recorded. PR workflows can test a synthetic merge commit: inspect job checkout SHA, base ref and run attempt before final certification. Skipped/queued are not pass.

| PR/head prefix | Workflow IDs and observed conclusions |
|---|---|
| #270 7dd48c6b | 45833856185 shared core FAIL; 45833856026 backend finalization PASS; 45833856309 serializer PASS; 45833856168 smoke PASS; 45833856201 manual frontend E2E PASS; 45833856051 static/lint PASS; 45833856436 security PASS; 45833856222 CodeQL PASS. Full/native/acceptance skipped. |
| #271 eddd590d | 46226898376 serializer FAIL; 46226898342 shared core FAIL; 46226898302 smoke FAIL; 46226898365 manual E2E FAIL; 46226898338 finalization PASS; 46226898306 security PASS; 46226898389 static/lint PASS. Full/native skipped. |
| #272 076c57ad | No associated workflow runs returned; PR mergeable=false/dirty. Earlier 3c6cb386 is same code, latest changed handover only. Historical run 46226734646: 1030 baseline / 1055 candidate, 13 errors, not current-head evidence. |
| #273 7a8f7cc7 | 46227492087 shared-core workflow FAIL overall; shared-core and boundary/Next/kiosk jobs passed, others failed; 46227492100 real authenticated E2E FAIL. |
| #273 29f0f10e | New logout fix pushed; no runs returned at first inspection. Raw PR mergeable true on recheck, base field reported 8f529acb despite base ref current eddd590d. Await actual checkout proof. |
| #274 a46e575d | 46228989077 manual E2E PASS; 46228989063 smoke FAIL; 46228989123 shared core FAIL; 46228989095 security PASS; 46228989231 static/lint PASS. Full/native skipped. PIN fixture change retained. |
| #275 7994c2f1 | 46227023767 finalization PASS; 46227023777 security PASS; 46227023825 smoke PASS; 46227023836 serializer FAIL; 46227023778 shared core FAIL; full/native skipped. |
| #276 54f7ee74 | 46228155102 finalization PASS; 46228155054 security PASS; 46228155056 smoke FAIL; 46228155064 serializer FAIL; 46228155051 shared core FAIL; full/native skipped. |
| #277 dcf21c95 | 46227433944 finalization PASS; 46227433976 security PASS; 46227434019 smoke FAIL; 46227433994 serializer FAIL; 46227433956 shared core FAIL; full/native skipped. |
| #278 b997e2c6 | 46227952795 finalization PASS; 46227952765 security PASS; 46227952750 smoke FAIL; 46227952848 serializer FAIL; 46227952767 shared core incomplete/failed jobs on inspection. |
| #278 c42bc3d8 | 46229455722 security PASS; 46229455742 serializer, 46229455754 shared core, 46229455712 smoke, 46229455750 finalization IN PROGRESS. Full/native/acceptance skipped. |

## Log-backed triage
- #271 PostgreSQL serializer job 141233882016: 1032 tests, 11 failures, 3 errors; operational-outages import, anonymity, payment notification isolation, booking safety and serializer pins. 141233881996 dependency audit reported new mutual app dependency. Shared core backend 141233881835: 399 tests, 2 failures, 9 skipped; PG 141233882094: 655 tests, 2 failures, 3 errors. Strict transport failure also observed. Do not use historical local 1044 green claim as exact-head hosted proof.
- #273 job 141235706891: actual owner login/refresh journey reached login redirect but waited in vain for logout POST response at session.e2e.ts:38; 1/3 failed. Source trace: logoutSession announces logout, tokenService clears tokens, AuthContext clears user, ProtectedRoute replaces document before revocation settles. Patch 29f0f10e preserves original real E2E assertion. Jobs 141236312888 and 141236312920 show Vite fixture missing getManagerWorkerPins/ManagerWorkerPins (12 failures) and Expo missing ReducedDatesReview/BookingChanges mocks (35 failures); route/auth change does not claim to repair these inherited areas.
- #278 old PG job 141237135809: 1044 tests, 3 errors all caused by retired shifts.tasks.async_task expectation after decision 51. Patch c42bc3d8 updates obsolete contracts and adds actual legacy no-op and frozen-occurrence tests. Await 46229455742 exact new run.
- Historical baselines from handover: earlier broad PostgreSQL 2796 same 27 failures as main; SQLite main attendance/notifications 31 failures, 18 errors; compare only like-for-like workflow/test selection. These numbers are historical, not rerun here.

No local execution of Django, TS, browser or native suites; no invented fail-before/pass-after. Retrieve jobs/logs and artifacts before classifying implementation as verified.
