# P4-B contender and polish source — read-only exact path overlap
- Candidate #288: `82e4e46892daeb94a0a3878d0e254b8d0ebe5bc8`.
- Polish source: `ed0f9e05124f560505f3b5e0c0987b73697e14dd`.
- Common ancestor via Git merge-base: `3a20cda85026d9940505b4589e3ba1231c405126` (#287).
- Separate name-only diffs from that ancestor: 88 paths to #288, 358 paths to W58, 9 intersection. Read-only object access, not a merge trial, source edit, ref update or promotion.
- Prioritize Web compose/draft preservation + Expo auth fence; independently run tests for least privilege, draft ownership, recovery, cancellation and boot canonicalization after the accepted integration.

| Shared path | #288 +/- | W58 +/- |
|---|---:|---:|
| backend/shifts/test_cancellation_admin_routes.py | 50/0 | 18/0 |
| frontend_mobile/context/AuthContext.tsx | 19/5 | 12/2 |
| frontend_mobile/scripts/posting-purchase-clients.test.cjs | 4/1 | 18/0 |
| frontend_mobile/utils/authSession.ts | 91/5 | 9/1 |
| frontend_web/e2e/frontend-posting-purchases.spec.mjs | 5/0 | 24/7 |
| frontend_web/shared/postShift/PostShiftForm.tsx | 232/52 | 63/24 |
| frontend_web/shared/postShift/PrivatePostingDrafts.tsx | 29/14 | 20/5 |
| frontend_web/src/main.tsx | 8/4 | 2/2 |
| frontend_web/src/pages/dashboard/shiftCenter/m4Explorer.test.mjs | 2/0 | 7/2 |
