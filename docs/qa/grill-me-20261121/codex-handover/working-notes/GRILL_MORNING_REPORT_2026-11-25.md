# Morning report, 25 Nov 2026

## Where things stand
- All 15 Grill Me build branches are joined on `integration/grill-20261124` at `a0b8d01e` (worktree `C:\dev\worktrees\ct-pool-6`, 57 commits on `1f00f6b4`).
- **Nothing pushed, nothing merged into `main`.** Both wait for your word.
- The full detail is in `GRILL_REVIEW_FIX_SESSIONS_2026-11-24.md` under "Result D".

## Gate on the final commit, compared with `main` (`1f00f6b4`)
- **Backend, PostgreSQL 16, every app:** 2,796 tests. The same 27 tests fail as on `main`; there are no new failures.
- **Frontend:**
  - Shared-core: 570 of 570 pass.
  - Web, Next and mobile: typecheck, lint, tests and both builds pass.
  - All three architecture audits pass.
- **Migrations:** no drift. They replayed cleanly on a copy of `smoke_live`, and row counts were unchanged.
- **API replay:** nothing removed. 112 responses added and 25 changed, all from the approved answers.
- **URLs, OpenAPI, Celery:** only additions, apart from the GM-01 sign-in changes.
- **Identity re-check on `a0b8d01e`:** same as the earlier run: the same URLs, Celery tasks, beat entries, migrations and OpenAPI operations, and an identical API replay. No migration drift. That clears session D's caveat about the earlier commit.
- **Not run:**
  - live Stripe, staging and real devices
  - signed-in browser end-to-end tests
  - CodeQL and the backend dependency audit
  - the kiosk Rust tests

## Problems found while joining, now fixed
- **Two real deadlocks in booking, now fixed.** PostgreSQL deadlocked when:
  - a suspension ran at the same time as a paid booking being finalised;
  - a worker accepted one shift while another shift of theirs was being finalised.

  Every booking path now takes its locks in one order. New tests fail on the old code and pass now.
- **Invited users couldn't set their first password.** The new sign-in work also cut their 7-day invite links to one hour. Invite links now last 7 days again, and password-reset links stay at one hour.
- **Every outside offer's terms would have crashed.** A constant was missing.
- **The web and Next apps didn't typecheck.**
- **Roster edits could block bookings.** On PostgreSQL, a roster edit in progress could get a worker's booking refused. Now the roster edit is asked to retry, and the booking goes through.
- **One credentials notice per worker per shift.** Each manager now gets at most one notice per worker per shift, not one per offer.

## Needs your word
1. **`GRILL_OPEN_CALLS_2026-11-24.md`** now has 19 decisions. The new one is #19: your own staff applying to your *anonymous public* shift skip the credential check, so a suspended employee could apply. Before this build, the check refused them. #1 (suspended workers on chain shifts) is still the one to look at first.
2. **Two-factor sign-in has no screens yet.** The backend and shared-core parts are built, but no web, Next or Expo screen shows the code prompt. Keep it switched off, and give nobody a way to turn it on, until the screens ship with the GM-01 release.
3. **Migration `notifications/0005` changes stored data.** It removes kiosk secrets from old notices. Take a database backup and give your OK before it runs on staging or production.

## Next, once you've answered
- Cross-check your GM-06..27 answers and the 19 decisions against the built code, then make one plan by code area.
- Split the integration into the five release slices, each with its own PR and staging soak:
  1. launch and kiosk
  2. booking and payment
  3. GM-01
  4. GM-02
  5. GM-03/04/05

## Housekeeping
- **Docker:** the test containers are stopped. Nothing was pruned and no volumes were removed. `ct-grill-pg` and the `ct-grill` network are kept; they hold a throwaway copy of the test data.
- **Codex and Claude runs:** none are left running.
- **Session D's own notes.** D said these about its run:
  - Its `npm ci` emptied the main checkout's `shared-core/node_modules`. D restored it from the lockfile, and no tracked file changed.
  - D force-stopped its own gate scripts without listing them first.
  - D may have gone past the 40% context limit.
- **The PC was shut down** after this report, as you asked.
