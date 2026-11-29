# M14 Alerts foundation: status for the owner's integration decision

29 November 2026, Brisbane. Owner of `m14/` this session: Claude (desktop, <owner-account-A-email>). Codex writer: account B (`~\.codex-b`, <owner-account-B>), `gpt-6.1-terra`, medium effort. No integration, commit or push has been done.

## Candidate identity
- Frozen manifest check: `source-manifest.py m14` reproduced the frozen `m14-source-manifest.tsv` byte for byte before any edit (25 source changes against `baseline.tar` at `7dd48c6b`).
- After this session's fix, the manifest was regenerated: `m14-source-manifest.tsv` (26 entries: the 25 before, plus `backend/workforce/tests/test_roster_shift_republish.py` modified). The previous copy is in the session scratchpad and was identical to the frozen one.

## Gates (new run identities, all on this candidate)
| Gate | Result | Log |
|---|---|---|
| PostgreSQL 16 `127.0.0.1:55433` (its own DB `test_chemisttasker_m14`), before fix: `notifications workforce.tests.test_publication_contract` | 76/76 OK | `m14-pg-20261129b.log` |
| PostgreSQL, after fix: same plus `workforce.tests.test_roster_shift_republish workforce.tests.test_roster_slot_concurrency` | 91/91 OK | `m14-pg-20261129c.log` |
| shared-core `tsc` build | pass | `m14-sc-build-20261129b.log` |
| shared-core vitest (`--maxWorkers=1`) | 72 files, 570/570 | `m14-sc-test-20261129b.log` |
| Vite `tsc --noEmit` | pass | `m14-web-types-20261129b.log` |
| Expo `tsc --noEmit` | pass | `m14-expo-types-20261129b.log` |
| Migration drift (`makemigrations --check --dry-run`) | No changes detected | `m14-drift-20261129b.log` |
| Architecture boundary audit | passed | `m14-audit-architecture-boundaries-20261129b.log` |
| API v1 cutover audit | passed | `m14-audit-api-v1-cutover-20261129b.log` |
| Shared-core boundary audit | SKIPPED by the script: the archive has no git base. I applied the audit's own route, request, escape-hatch and operational patterns to the 8 changed Vite and Expo files and found 0 hits. The strict changed-line run is still due on the integration branch. | `m14-audit-shared-core-boundary-20261129b.log`, `m14-shared-core-changed-scan-20261129b.log` |

How the backend gates were run: `run-local-backend.ps1` exits early under Windows PowerShell 5.1, because `$ErrorActionPreference='Stop'` turns Django's stderr line "Creating test database" into a terminating error. PowerShell 7 is not installed here. I ran the same commands with the same environment from a bash copy of the script (session scratchpad `m14gate.sh`). The shared script was left unchanged. The first attempt left `m14-pg.log` overwritten with that error.

The old "90 tests, 2 skips" SQLite figure used a wider label set than the PostgreSQL run recorded here. The after-fix PostgreSQL run adds the two roster republish and slot-concurrency suites.

## Combined M1 → M14 event path (read both candidates)
Full detail and the M1 asks are in `M14_FINDINGS_FOR_M1.md`. Summary:
- **Contract matches.** M1 `publish_booking_alert` sends on commit. M14 `NotificationsConfig.ready()` connects the receiver, so `booking_catalogue_handles_delivery()` is True in the combined tree. All 12 kinds M1 publishes are in the M14 catalogue. Event keys are stable and unique, and M14 deduplicates per (user, key).
- **Exactly one owner per notice.** This holds on every path I traced: card, Pills, rewards and free confirmation, acceptance awaiting payment, decline, reduced-date proposal and response, withdrawal, displacement, amendment, suspension cancellation and duplicate refund. The legacy sends there are suppressed. That covers the `users.task_dispatch` emails, whose automatic app notifications fire only when `suppress_auto_notification` is missing. The roster-container acceptance branch keeps its legacy notices, but `booking_confirmed` is never published for roster containers, so it causes no duplicate.
- **Open items for M1 (not M14 code):**
  1. `booking_confirmed` is published once per date, so a 10-date booking sends 10 identical mandatory alerts and emails. Recommended: one per confirmation.
  2. A time-based offer expiry (48 h or start) publishes nothing.
  3. People who only applied (no offer) no longer get "Shift filled" (owner decision; my call is a new optional `application_not_selected` kind).
  4. All M1 events send `action_url=''`, so the alerts open nothing.
- **Roster.** A whole-week first publish sends `roster_published`. A live-week reconciliation in `revisions.py` writes its own audit revision and sends `roster_republished`. `publish_roster_period` returns early for an already-published week, so there is no double notice. Recipients are the workers currently on the week.
- **Legacy single-shift republish (`republish_roster_shift`).** This was the one M14 gap: it called `notify_users` directly, so it ignored the person's Roster alert choices and had no deduplication. **Fixed** (see below). The manager's existing choice of worker, team or nobody (owner decision 2026-10-04) is unchanged.

## Fixes made this session (Codex account B, reviewed line by line)
The first Codex run failed in the Windows sandbox runner ("runner handshake task failed") before it read any file, and made no edits. A fresh retry succeeded.
1. `backend/workforce/roster/publication.py`: single-shift republish now sends `emit_alert(kind='roster_republished', event_key='roster-shift:{audit.pk}:republished')` per recipient, after commit and non-fatal, as before. The notice text is now the catalogue's generic "Your roster was updated". It used to name the date; the catalogue keeps content generic by design. The file's mixed CRLF/LF line endings were normalised to CRLF.
2. `backend/notifications/views.py` → `services.py`: the alert inbox filter and priority ordering (`alert_queryset`), the categories and the preference read/write rules (`alert_preferences`, `set_alert_preference`) moved out of the views, per the "no business rules in views" rule. Response shapes, messages and URLs are unchanged.
3. `backend/workforce/tests/test_roster_shift_republish.py`: the mocks now target `emit_alert`, plus one new test showing that a repeated alert for the same audit creates no second `AlertEvent`.
Gates after the fix: PostgreSQL 91/91, architecture audit passed (`m14-audit-architecture-boundaries-20261129c.log`). No frontend file changed, so the frontend gates above still apply.

## Evidence
- **Web (existing, still current):** `m14-visual-web-wrap/result.json` (agy, completed) and PNGs `m14-visual-web-retry/01..06-*.png`. No Vite, Expo or shared-core file has changed since those captures. The backend fix does not change any response the web uses.
- **Expo (new, agy g3, profile default `gemini-4-hydrogen-high`, conversation `63928754-2a6f-42f9-a277-821c87d677ff`):** report `m14-visual-expo-run/final.txt` and `result.json` (completed), screenshots `m14-visual-expo/01..07-*.png`. Label: **Expo web export, phone viewport 390 x 844 (not native)**, built from the exact M14 `frontend_mobile`.
  - Proven: Notifications opened from the Home bell (01); the important "A booking was confirmed" sorts first, unread and read rows look different, and the chat fixture row is absent (01). Alert settings opens from the visible control and shows offers and roster with In-app and Email switches plus the mandatory notice (02). A toggle survives leaving and reopening the screen, and was set back afterwards (03). Mark one read (04→05) and Mark all read (07) work, and the Home bell badge clears.
  - Shared read state with web: agy's first Vite attempt (06) hit my restored preview's bad API base (Git Bash rewrote `/api/v1` into a Windows path). That is fixed. I checked through the Vite origin that the worker has 0 unread and all three alerts are read after the Expo mark-all (decision 65). agy then resumed the same conversation (`m14-visual-expo-vite-run/final.txt`) and captured `m14-visual-expo/08-vite-alerts-after-expo-mark-all.png` at `/dashboard/alerts`, 1280 x 800. It shows the bell at 0, all three rows read, the important row first and the chat row absent. No blockers.
  - agy findings, Expo UI polish. None blocks the foundation; all are candidates for a small follow-up before integration:
    1. Hit areas are below 44 pt: the row "mark read" button is 36 px, and Alert settings / Mark all / Back are 38 px high.
    2. The settings switches are 40x20 px and stacked with no gap.
    3. The mandatory categories appear only as one sentence, not as locked always-on rows.
    4. Category titles show raw lowercase keys ("offers", "roster"), and the screen has no standard header or back icon.
    5. On web, hidden Dashboard controls stay in the Tab order behind Notifications. This is a web-export artefact; check it natively.
    6. Mark all stays visible with 0 unread, and there is no gap above the first card.
    7. "· Important" wraps alone onto its own line and is not shown as a chip.
    8. The bottom tab highlights More when the screen is opened from the bell, and tab labels are 11.5 px.
  - Contrast passed (7.7:1 to 18.2:1).
- **Native Android capture: not done.** At the time, commit charge was 29.5-30 GB of a 33.6 GB limit, with 1.1-2.3 GB free RAM, and other sessions were running. The CT_PR165 emulator (2 GB guest) plus a Metro dev-client server would have breached the playbook's 90% ceiling and risked other sessions' processes. When memory allows, follow the playbook's dev-client flow: dev APK `C:/dev/ctexpo-build/.../app-debug.apk`, then Metro from `m14/frontend_mobile` with `EXPO_PUBLIC_API_URL=http://127.0.0.1:18092/api`, then `adb reverse tcp:18092 tcp:18092` and `tcp:8081`. Native fetch ignores CORS, so no API change is needed. The owner previously saw Notifications briefly redirect to Home on the native app (playbook, 5 Nov). Only a native run can clear that.

## Services
- PostgreSQL `ct-grill-review-20261129-postgres-1` on 55433 was left running and was not restarted.
- The M14 preview (API 18092, Vite 5191) had **stopped by itself** by 13:15. Neither port was listening and I had not touched them. Because I own M14, I brought it back from the already-seeded fixture with no reseed (logs `m14-serve-api-20261129.log`, `m14-serve-web-20261129.log`). It now runs the post-fix backend.
- For the Expo evidence I added an Expo web export (`m14-expo-web-export/`, log `m14-expo-web-export-20261129.log`) and a local static server and proxy on 5197 (session scratchpad `expo-web-proxy.mjs`). The proxy forwards `/api` and `/ws` to 18092 under the API's trusted 5191 origin, so the API config did not need changing.

Services still running at handover: API 18092, Vite 5191, and the Expo export proxy 5197 (session scratchpad `expo-web-proxy.mjs`). Stop the proxy once the owner has looked; it serves nothing else.

## Open questions for the owner
1. Interest-only applicants and "Shift filled": accept losing it, or add `application_not_selected`? (My call: add it.)
2. Single-shift republish notices are now generic ("Your roster was updated"). Is that OK, or should catalogue alerts carry the date? (My call: generic, consistent with the catalogue.)
3. After a single-shift republish, the week's draft revision moves ahead of the published one. If the manager then presses "Publish week", the whole team gets `roster_republished`, even if they chose "nobody" for the single shift. (My call: keep it. Publishing the week is an explicit act.)
4. Reminders: see `M14_REMINDER_SLICE.md`. Not built, waiting on M1 approval.

## Not done here, by design
Integration, the strict changed-line shared-core audit (it needs a git base), native Android capture (see Evidence), the reminders slice, commits and pushes.
