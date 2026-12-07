# Verify Expo welcome and Web Chat and Calendar read entries

Previous exact product source recorded in backup: `f581dcced12b31592e7f46b76b25076bb16a73c3` (tree `c54c4c44d732c25030069f9e4e90c05e29dc99f5`).

New exact product source: `95114487bac3f2275693ff124cc0f7bf66ccb40c`.

Expected tree: `d736aac809d050fb677e162f73ea1b90e706f05d`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

Expo: two exact mounted signed-out profiles cover all three actual wrappers, with actual welcome hero/portrait, correct selected chip at 320/140%, actual preselected vs neutral register, and one in-memory read-only legal manifest retry. Existing radio/checkbox state is now explicit for RN Web without changing native checked state, artwork or account rules. At 390 the real Back and Login link render, no entering email/password or accepting terms. Expo TypeScript and architecture strict pass. No actual login, account, OTP, provider, writes, installed or launch.

Web: three production Vite Chromium cases plus 9/9 earlier combined J12 read-only scenarios, exact app/Core identical. Explorer bare Chat held then confirmed empty, no Start CTA. Other Staff bare initial 503 retries the same synthetic metadata collection and shows only its authorized team room label; never enters a thread, reads a message, marks read or opens a chat socket. Explorer bare Calendar ordinary scope read 503 then same Retry reaches confirmed unavailable and doesn't read a calendar feed or open a provider. No Web runtime changes. Both integrated audits pass; no provider, writes, hosted CI, main writes, merging or deployment.
