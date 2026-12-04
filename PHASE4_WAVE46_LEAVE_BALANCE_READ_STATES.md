# Wave 46: leave balances and pharmacy access retain distinct states

- Surface: Expo J06, /workforce/leave-balances.
- Base fca170b59badd330a4192a3edf04717d2342d867; exact local candidate 689d5be12df9cc57cddd15ae60d1d045c661e178; tree 0e168601dc7fdb4acd03eb60ab7c617870d9078a.
- In the baseline, a failed pharmacy-access GET still said no pharmacy authorized the account. A failed personal-balance GET rendered as if a successful read found no recorded balance.

The screen identifies the failed read and offers only the appropriate read retry. A worker’s successful balance stays useful during an unrelated authority outage; a failed balance refresh retains the last recorded value and date with a freshness warning. Only successful empty reads show genuine empty states.

A first-page authority recheck temporarily withholds private manager content and actions, including on 503 or 403. The last selected pharmacy has wrapping static text, not a disabled selector. A synchronous authority gate also prevents late private reads or exporting under the previous verification. When a successful recheck removes the selection, the first newly eligible site is selected, or none if the result is empty. A failed next page does not revoke earlier verified access. An uncertain command remains in its existing workspace/session, with no automatic retry or storage clear. On confirmation of the same scope, the existing manual recovery action is available again.

Verified on the actual Expo route through RNW/Chromium at 320×920 and 390×920. Twelve matched baseline frames; 20 worker/read-state candidate frames; 14 additional mounted manager frames using the real Shared Core workspace and deterministic mocked transport. The manager fixture invokes the existing pull-refresh callback without simulating a native gesture. Included initial manager controls, 503 with scope replacement, 403 with no restored scope, failed pagination with still-valid prior scope, and late pending-command restore with no manager read while paused. Both scopes' keyboard retries were checked. Fourteen scoped worker-state axe passes (zero findings), exact Expo TypeScript passed. No live API, client-side policy change, write, preview, download, storage clear, remote gate or deployment. Installed-device and live API coverage remain separate.


[Exact integrated source replay](checkpoint-213.md). The underlying matched screenshots and detailed request receipts were reviewed locally and are not carried in this backup. The source patch and this summary contain no leave records or request payloads.
