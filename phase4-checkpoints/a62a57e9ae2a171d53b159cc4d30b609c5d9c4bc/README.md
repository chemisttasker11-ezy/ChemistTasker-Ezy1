# Verify password reset links before presenting the Web forms

Previous exact product source recorded in backup: `8ea50a731eb56549e2c5f8a0e28d672720efb26d` (tree `563520783b973630081c741596a581cbf6940c66`).

New exact product source: `a62a57e9ae2a171d53b159cc4d30b609c5d9c4bc`.

Expected tree: `f5d1b7b6c65910b3b92d723974f1df54836af3da`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Password reset link recovery — isolated verification

- Base: `5b961dd50627e4eb09560d58190e8aa914027017`. Commit: `e4866d1180c79e68f39328d7ecd5e790ca8abd3c` (tree `ad3e50b9908636d082aa3af37bf5687a0560da2e`). Clean isolated worktree.
- In Vite and Public Next, the form remains hidden until the shared Django link authority confirms it may be shown. Invalid/expired links have a direct fresh-link option and an instruction for invitations. Unavailable/rate-limited checks offer a deliberate read-only retry. A link that expires before submission leads back to recovery; the confirmation is submitted once. Existing reset/invitation eligibility, expiry, token consumption and mutation remain in the existing authoritative submit. No token, account-type or account-existence information in the response, nor provider delivery in preflight.
- **11 passed**: disposable SQLite, actual migration graph; focused preflight plus adjacent signup-correction/reset confirmation tests. Shared Core build and **50 focused tests passed**, including request transport and contract exports.
- **6 passed**: actual production Next and Vite builds exercised by local Chromium, using synthetic loopback responses only; the Next test uses the local production BFF. Includes initial/preflight gating, actionable invalid state, 429 with retry, one confirmation, and invalidation before confirmation at each host. Screenshots show the terminal recovery shell at 390px. Both production builds, Vite/Next type checks, UI audits and API boundary scanner unit tests passed.
- Strict whole-tree API boundary enforcement reports the same four existing Expo fixture calls as the detached exact-base comparison; no new findings.
- Not covered: live secrets, email or provider delivery, real staging, stricter installed-device/whole-journey acceptance or Postgres. No remote publication, merge or deployment performed by this lane.

The real Next public recovery frame at 390px was independently inspected: existing wordmark, navy text, violet action and footer remain, with truthful warning and separate invitation guidance. Only the previously uncredited Vite confirmation route is new; the Next counterpart has deeper evidence. Existing authoritative submission and enrollment remain separate from the read-only check. No live data, remote deployment, Postgres, full journey or device acceptance.
