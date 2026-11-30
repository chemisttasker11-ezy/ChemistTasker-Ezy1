# Package C isolated implementation checkpoint 01

Date: 30 November 2026 (Australia/Brisbane). Mode: Light Senior Review during implementation. **Package C and cumulative release acceptance remain incomplete.**

## Authorization and source

The owner's current Package C instruction supersedes historical HOLD text only for isolated development/testing/preparation. Work uses a separately cloned Git repository, four isolated worktrees and three real implementation agents plus root integration/QA. No operation modifies or pushes the active A/B candidate branches.

A remains `5caa191befb3c66bf08d99a98f4a941d1c735bb2` (draft PR #279). Latest independently fetched B is `698f0f4c8aeda3bbe0d4200a2bb7aca8376dc5e7` (draft PR #280); its final acceptance is not established. C started from `5202032c571aa193499dc800393bce617e1d2dca`, then incorporated the seven-commit upstream delta preserving full ancestry.

## Implemented and independently reviewed slice

Source `ed0a17e05e127e7948d65c3d5f3d75f1cc180117` implements GM-24-Q30 daily unique authenticated views: one durable receipt per viewer/post/local day, atomically committed with the counter increment. Current object visibility and authentication are checked for every request. Tests cover retries, distinct people, next day, Sydney daylight-saving boundary, rolled-back operations, hidden posts and four concurrent PostgreSQL HTTP requests.

GM-24-Q23 sitemap links now contain actual share tokens and exclude dedicated, hidden, internal-roster, audience-limited and tokenless postings. A test follows the emitted token through the real public API. Canonical Next public route remains `/shifts/link?token=...`.

Root independent review inspected all nine changed files, API permissions, database constraints, transaction failure behavior and meaningful tests before merging the actual commit. No implementation history was rewritten.

## Evidence

Exact source `ed0a17e05e127e7948d65c3d5f3d75f1cc180117`: 33 targeted tests PASS on disposable PostgreSQL 16 with durable WAL/fsync enabled. Log: [m13-daily-sitemap-exact.log](evidence/package-c-20261130/m13-daily-sitemap-exact.log). Start/end source fence is unchanged. Command and environment are reproduced in the log and lane runner; Django labels are `talent.test_daily_views`, `shifts.test_public_sitemap`, and existing Explorer/public audience coverage.

The earlier fixture failures and later dirty-tree pass are retained beside the exact-source log. Overlapping cohorts are not summed. This evidence does not assert an integrated-head, hosted CI, provider, physical-device or full-package pass.

## Active implementation and integration responsibilities

M8 implements canonical booking cancellation, no-shows, disputes/appeals/support, financial remedies and frozen-origin reliability. M13 continues explicit Explorer upgrade consent and account lifecycle. M16 continues consent-bound private busy-interval synchronization, minimal own-work export and foreground native interfaces. Root implements M17 audit/privacy/security and independently reviews integrations. Requirements and open dependency categories remain in the single DECISION_REGISTER and DEPENDENCY_REGISTER.

Before integrating migration-bearing slices, reconcile M13 `client_profile/0107` with upstream `0106`, M16 talent `0016` with M13 `0015`, and review composition/notifications/shared-core additions. No already published migration is edited.

## Remaining acceptance

All remaining M8/M13/M16 implementation, final A+B reconciliation, all 379 answer dispositions, all 18 milestone gates, exact final-head CI, full handbook testing, staging/provider/recovery evidence and physical Android/iPhone/kiosk acceptance remain to be completed. Production-only actions and owner approval remain outside this authorization. This checkpoint publishes recoverable implementation progress and makes no production-readiness claim.
