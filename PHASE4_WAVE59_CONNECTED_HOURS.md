# Phase 4 W59: roster manager recovery → worker's My Hours

**PASS, one connected local Chromium operational scenario.** Tested product `ed0f9e05124f560505f3b5e0c0987b73697e14dd`, tree `5a12b4f0ae6786180dadce2e0b059297be260d49`. Evidence only; tracked product unchanged. Production Vite build passed. This does not establish backend ACL enforcement, live operations or installed Expo/signed Windows behavior.

1. Worker, 390px/light, `/dashboard/my-hours?timesheet=811`: own revision 3 is missing a finish; no manager controls.
2. Separate roster manager, 1440px/dark, `/dashboard/workforce/timesheets?pharmacy_id=101&timesheet=811`: `MANAGE_ROSTER`, no `MANAGE_STAFF`. Review shows **Fri, 4 Dec 2026, 12:15 am–4:45 am Sydney/AEDT**, although both devices use Brisbane/AEST and would put start on Thursday at 11:15 pm. No submission on open or fill. Explicit worked-hours confirmation and a reason cause **one** intercepted `POST /api/v1/workforce/timesheets/811/use-rostered-times/` for assignment 23, attendance session 81 and expected revision 3. Hold the result and activate with the keyboard again: zero duplicates.
3. Shared fixture advances only to revision 4, **Ready to approve**. Manager sees the current result; worker independently reloads own history and detail, sees Friday with actual finish and 4h 30m. Nothing approved, paid, locked, or exported. No approval/recovery/recalculate action in worker view.
4. Unassigned Brisbane site: worker alternate direct link for timesheet 812 requests bounded own history only and no detail/corrections. Manager’s direct alternate detail returned 403 once, with no stale primary name, private alternate content, recovery CTA, or additional write. **Low-risk residual:** denied manager drawer reads like a connection failure and offers retry, but its close affordance is present; no fix claimed or attempted.


The worker's rendered hours show Friday 4 December and 4h 30m worked, with no paid or approved claim. The unrelated deep link leaves the original own-history row available but does not expose the other detail. Raw fictional actor captures and request receipts are not archived. Tests used intercepted local synthetic requests only, with no live actors, providers, API, or financial operation.

[Product source](checkpoint-224.md) · [Related browser regression batches](PHASE4_FINAL_BROWSER_REGRESSION_BATCHES.md).
