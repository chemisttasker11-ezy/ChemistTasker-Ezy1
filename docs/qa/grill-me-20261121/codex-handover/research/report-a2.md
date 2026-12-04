# Part 2 impact: GM-06, GM-07 and GM-19 — run a2

Evidence is from files read under `C:/dev/worktrees/ct-pool-6`; paths below are relative to that root unless prefixed `docs/` or `plan`. The area documents contain older claims: their correction tables and the current source take precedence. “Not found” describes the inspected paths, not proof that no other path exists. Sizes are rough. Milestones below must be sequenced where they share files; they are not independent parallel work.

## GM-06 — employment terms and leave

### A. Total effect

- [Own pharmacy staff / internal roster] Keep today's payroll-dependent engagement requirements [GM-06-Q01]. Remind the manager and stop rostering against expiring terms; junior and intern pharmacist are distinct classifications, not interchangeable [GM-06-Q02].
- [Own pharmacy staff / internal roster] Show and warn about differences between agreed and rostered part-time hours only when the pharmacy uses ChemistTasker payroll; otherwise retain today's no-warning behaviour [GM-06-Q03].
- [Own pharmacy staff / internal roster and payroll] Retain seven leave types and set their pay rules [GM-06-Q04]. Track and enforce balances from launch is the chosen option, but the owner explicitly wants to discuss the work first; do not treat delivery timing or the detailed entitlement calculation as settled [GM-06-Q05].
- [Own pharmacy staff / internal roster] At leave approval ask the manager what to do with affected shifts and show the person as on leave for timesheet/payroll purposes [GM-06-Q06]. Notify about leave and warn of clashes [GM-06-Q07]. On removal, offer to open the person's shifts and prompt review at removal and when the roster opens [GM-06-Q08]. Show coverage gaps and obtain manager confirmation [GM-06-Q09].

### B. Built already

- Backend: dated engagements and birthday-rate review exist (`backend/workforce/models.py:66`, `backend/workforce/employment_engagement_service.py:43`); payroll-on terms check differs from payroll-off (`backend/shifts/engagement.py:80`). Seven leave types and requests exist (`backend/workforce/models.py:216`); approval is handled in `backend/workforce/leave_service.py:305`. Approved leave is a blocking validation error (`backend/workforce/roster/validation.py:71`), not merely a warning. Coverage shortfalls are calculated in `backend/workforce/roster/revisions.py:91`.
- Shared-core: workforce API wrappers are consumed by web (`frontend_web/src/features/workforce/api.ts:1`); exact leave/payroll calculation coverage was not independently traced.
- Web: engagement, leave and coverage screens exist (`frontend_web/src/features/workforce/EmploymentEngagementsPanel.tsx:150`, `MyLeavePage.tsx:6`, `ManagerLeavePage.tsx:6`, `RosterCoveragePanel.tsx:10`). Expo: engagement, leave and coverage routes exist (`frontend_mobile/app/workforce/employment-engagements/index.tsx:3`, `frontend_mobile/app/my-leave.tsx:67`, `frontend_mobile/app/workforce/leave-requests.tsx:29`, `frontend_mobile/app/manager/roster/coverage.tsx:3`). Next: no equivalent management screens verified; do not assume parity. Both web and Expo share backend validation, but screen-level parity of every action remains unverified.

### C. Still to build

- **New M10, employment and leave, L:** `workforce/employment_engagement_service.py`, `shifts/engagement.py`, roster validation and scheduled notifications: expiry reminders/blocks, distinguish intern from junior, payroll-only hours comparison, coverage confirmation, range leave notices and approval choice. Web workforce/roster screens and Expo equivalents; shared-core contracts; Next scope unresolved. Coordinate with M3 for leave representation on `workforce/timesheet_*` and payroll export; sequence rather than edit those files concurrently.
- **M4 then M10, M:** membership removal prompts and review state in membership service/screens; hand off future roster changes to M10 roster service. Preserve booked outside shifts separately under M1/M8. The specific leave-balance ledger, accrual, opening balances, corrections, carryover, enforcement exceptions and payroll integration are **L and require discussion** [Q05].

### D. Clashes

- [Own staff / roster] [GM-06-Q07] asks for a warning; existing validation blocks approved-leave conflicts (`backend/workforce/roster/validation.py:71`, publication `:64` in `backend/workforce/roster/publication.py`). Decide whether approved leave should remain a hard block or become an acknowledged warning; do not silently weaken it.
- [Own staff / roster] [GM-06-Q06] asks the manager to choose while also marking leave for payroll; [R04C] preserves the original assignment until replacement accepts and a manager approves (`docs/LEDGER-integration.md:25`). Represent leave separately from coverage so neither a vacancy nor pay record loses its history.
- [Own staff / payroll] [GM-06-Q05] selects enforcement at launch but asks to discuss work; [GM17-Q05] says pharmacy handles staff payroll. Decision needed: whether balance tracking is limited to pharmacies opting into ChemistTasker payroll and whether it is launch-critical.

### E. Confirm / discuss / today

- [GM-06-Q01] Yes, payroll-off can omit engagement; payroll-on requires dated terms and payroll details (`backend/shifts/engagement.py:80`, `:99`).
- [GM-06-Q05] No balance enforcement found in the leave model/service (`backend/workforce/models.py:216`, `backend/workforce/leave_service.py:305`); decide the payroll boundary and balance rules before estimating a commitment.
- [GM-06-Q06/Q07] Approval currently updates leave rather than resolving each affected assignment (`backend/workforce/leave_service.py:305`); the validation hard block above already exists. Date-range notice should be verified against `_notify_slot_leave_created` in that service before implementing.
- [GM-06-Q09] Yes, gap calculation exists; confirmation at publication is not established by the coverage calculation itself (`backend/workforce/roster/revisions.py:91`, `backend/workforce/roster/publication.py:64`).

### F. Unanswered

No GM-06 question IDs in the area queue lack an answer. GM-06-Q01 appears in both answer files with KEEP; it is not an additional answer.

## GM-07 — internal roster, cover and swaps

### A. Total effect

- [Own staff / internal roster] Drafts remain private and editable. Publish any desired future week or weeks, including a fortnight/month ahead; notify affected workers when changed shifts are republished [GM-07-Q01]. Existing scoped roster powers remain [GM-07-Q02, W02]. No worker confirmation is required for an internal assignment; posted outside shifts use their separate confirmation and payment pathway [GM-07-Q03].
- [Own staff / internal cover] Carried R04A–C: pharmacy controls worker-initiated publication; named eligible colleagues may be invited, target accepts and manager approves; manager widens to favourites/public [GM-07-Q04–Q06; R04A–C]. The owner's auto-show setting controls visibility [GM-07-Q07].
- [Own staff / internal cover or swap] Requests can still be sent late but must clearly instruct the worker to contact the manager; owner mentions same day or 24 hours after shift, an unresolved cutoff [GM-07-Q08]. Replacement retains their own staff rates [GM-07-Q09]. Manager may be offered the next audience [GM-07-Q10]. Keep existing roster planning window [GM-07-W01].
- [Own staff to favourite locum / owner chain / organisation chain / public locum; internal roster to posted cover] R06 is the same shift and slot, with a linked needs-cover vacancy, no duplicate. Higher-tier filling is paid and follows open-until-paid, or trial confirmation, rather than an internal roster assignment [R06; GM-07-Q03; GM-12-Q12/Q15; GM-16-W01]. The original worker remains assigned until the applicable release or replacement action is settled.

### B. Built already

- Backend: weekly publish, worker notices and single-shift unpublish/republish exist (`backend/workforce/roster/publication.py:36`, `:154`, `:233`, `:266`); current publish text asks for acknowledgement (`:26`). Direct swaps and cover, manager approval and separate cancellation for booked work exist (`backend/workforce/roster/worker_actions.py:58`, `:84`, `:149`). R04A–C and linked vacancy are recorded as implementation gaps (`docs/LEDGER-integration.md:23`). Existing release detaches roster slots, so same-slot linkage requires care (area trace `docs/areas/GM-07-internal-roster-cover-swap.md:295`).
- Shared-core: workforce and roster clients exist; precise parity of each cover action was not verified. Web: roster worker route (`frontend_web/src/main.tsx:502`) and roster planning components (`frontend_web/src/components/roster/RosterPlanningToolbar.tsx:624`). Expo: `frontend_mobile/app/my-roster.tsx` and manager roster routes. Next: roster workflow not verified. Republish supports optional notification (`backend/workforce/roster/publication.py:266`); whether each client forces notification of all affected previous and new workers is unverified.

### C. Still to build

- **New M11 roster/cover, L, after M10 where shared:** `workforce/roster/worker_actions.py`, `publication.py`, `periods.py`, roster models/views and shared-core roster contracts; web roster/cover screens and Expo equivalents. Implement R04 invitations and consent, owner setting, linked vacancy, request warnings and affected-worker republish notices. Avoid implying internal assignment needs acceptance. Add review when opening roster after removal.
- **M1 then M5 then M11, L:** expose a booking-service handoff for the same vacancy and slot, with tier-specific offers, fee/trial confirmation and first-paid winner. M1 alone owns booking/payment files, M5 alone owns escalation files; M11 calls their stable interfaces after both land. Do not duplicate a shift or convert a paid booking into an internal swap. Next roster scope needs a separate decision.

### D. Clashes

- [Own staff / roster] [GM-07-Q03] “no confirmation” conflicts with current notice requesting acknowledgement (`backend/workforce/roster/publication.py:26`) and the area's weekly acknowledge framing. A read receipt may be distinct from acceptance, but whether to remove the acknowledgement UI is not explicitly settled.
- [Own staff / cover] [GM-07-Q07] says auto-show is already the store's choice; [R04A] says the setting controls worker-initiated cover publication and the ledger identifies no evidenced consumer (`docs/LEDGER-integration.md:23`). This is an implementation gap, not evidence that auto-show is currently effective.
- [Own staff / cover] [GM-07-Q08] says “same day, or 24hrs after the shift”; these are different cutoffs. Both allow submitting late while telling the worker to contact the manager. Decide the exact trigger and timezone.
- [Outside cover / posted shift] [R06] “if filled at higher level, it should be paid”; [GM-16-W01] substitutes final confirmation for payment during eligible trial. Apply trial exception; fee and worker remuneration are separate concepts and which payment R06 means needs confirmation.

### E. Confirm / discuss / today

- [GM-07-Q01] Yes, weekly periods can be published and individual shifts republished; the code provides a `notify` option (`backend/workforce/roster/publication.py:266`). It does not prove every affected person is always notified. Publishing several weeks as one action is not established.
- [GM-07-Q03] Current notice asks for acknowledgement, but publication itself does not await it (`backend/workforce/roster/publication.py:26`, `:36`).
- [GM-07-Q07/R06] No, the ledger marks the linked needs-cover vacancy unbuilt (`docs/LEDGER-integration.md:26`); the setting's actual cover consumer is likewise not evidenced (`:23`).
- [GM-07-W02] Scoped roster managers can publish (`backend/workforce/roster/publication.py:46`); booked/payment-pending work is directed to cancellation, not swap (`backend/workforce/roster/worker_actions.py:58`). Permission alone does not prove all self-booking cancellation actions are supported.

### F. Unanswered

GM-07-W03 has no answer in either answer file. GM-07-Q04, Q05 and Q06 have no new answer lines, but are carried decisions R04C, R04B and R04A respectively, not unresolved owner policy (`docs/LEDGER-integration.md:23`).

## GM-19 — availability and matching

### A. Total effect

- [Locum / posted shifts] Regular hours plus dates off [GM-19-Q01]; recurring availability without an end date gets email and in-app confirmation after two months, then deletion after seven days without reply; link opens the post and availability to confirm or update/repost [GM-19-Q02/Q06]. Define whether the availability record, post, or both are deleted before implementing.
- [Locum / posted shifts] Keep today's matching: overlap for alerts, while roster validation uses full containment [GM-19-Q03]; preserve anonymity as far as possible [GM-19-Q04]. Skip shifts clashing with confirmed bookings [GM-19-Q05]. One notification opt-in and existing distance preference, no new minimum-rate filter [GM-19-Q08/Q09].
- [Locum / talent post] Casual/full-time/part-time posts without updates stop showing after 30 days, with prior reminder and one-tap renewal [GM-19-Q06]. Keep current freshness behaviour except Q12's optional last-update/refresh tab and reminder [GM-19-Q07/Q12]. Reject past dates and invalid availability [GM-19-Q10].
- [Own pharmacy staff / internal roster] Optional pharmacy-specific unavailable date/time blocks [GM-19-Q11]. This is distinct from public-locum availability and does not itself decide whether a manager may override a conflict.

### B. Built already

- Backend: availability rows and opt-in (`backend/talent/models.py:168`, `:184`); overlap matching and travel checks (`backend/shifts/announcements.py:194`, `:244`, `:444`); roster checks booking overlap, approved leave and availability (`backend/workforce/roster/validation.py:59`, `:71`, `:86`). Talent visibility logic is `backend/talent/models.py:119`. Serializer currently lists fields without the requested validation (`backend/talent/serializers/availability.py:7`); owned availability API `backend/talent/views/availability.py:8`.
- Shared-core: exact availability client coverage was not verified. Web: availability route and matching dashboard (`frontend_web/src/main.tsx:506`, `frontend_web/src/components/dashboard/DashboardOverviewTemplate.tsx:277`). Expo: availability routes exist (`frontend_mobile/app/explorer/availability.tsx:1` and role availability screens). Next: no availability screen found in the traced migrated dashboard; live routing is unverified (`docs/areas/GM-19-availability-matching.md:246`). Web and Expo both have availability editors; Next parity is an identified gap, not proof of launch routing.

### C. Still to build

- **New M12 availability, L, before M5's final matching integration:** `talent/models.py`, `serializers/availability.py`, `views/availability.py`, scheduled jobs/notifications, shared-core availability types, web `SetAvailabilityPage` and Expo role availability screens: exceptions, valid dates, refresh, reminders, per-pharmacy staff unavailability. Talent post freshness and renewal need coordination with GM-18 and M7's `talent/` ownership; sequence changes to shared files.
- **M5, M:** `shifts/announcements.py` and matching callers: suppress confirmed-booking clashes (not mere interest/offers); preserve overlap matching and opt-in, handle escalations per [GM-11-Q01]. Coordinate with M1's final booking state and M12's exceptions. Privacy masking belongs to the GM-18 post/identity work and M1 reveal; avoid duplicating it here. Next screen only after scope decision.

### D. Clashes

- [Locum / talent post] [GM-19-Q02/Q06] two months plus seven days for open-ended availability versus [GM-19-Q06] 30-day hide for casual/full/part-time posts and [GM-18-OD-13] removal after 30 days for no-end-date posts. Clarify whether 30 days applies to the post while the 67-day timer applies only to the underlying calendar; deletion is stronger than hiding.
- [Locum / talent post] [GM-19-Q06] allows one-tap renewal; [GM-18-OD-13] says “cannot boost or resend” and can repost after 30 days while editing keeps original publication date. Decide whether renewal restores visibility without resetting rank/date, and when repost may change rank.
- [Own staff / internal roster] [GM-19-Q11] requests unavailable blocks but does not answer the original warning-versus-block question; [GM-06-Q07] requests leave warnings while current approved leave is a hard block. Do not infer the same enforcement for optional unavailable blocks.
- [Locum / posted shifts] [GM-19-Q04] wants anonymity; authenticated talent list identity exposure is documented in `docs/areas/GM-19-availability-matching.md:160`. Reveal timing is before payment under part 1, not at application or offer.

### E. Confirm / discuss / today

- [GM-19-Q03] Yes, two matching rules currently coexist: overlap in `backend/shifts/announcements.py:194`, versus roster warning in `backend/workforce/roster/validation.py:76`. KEEP preserves that difference.
- [GM-19-Q05] No, match announcements do not currently suppress an already-booked worker in the inspected matching path (`backend/shifts/announcements.py:444`); roster overlap is separately blocked (`backend/workforce/roster/validation.py:59`).
- [GM-19-Q06] No, automatic 30-day freshness enforcement is not established in the visibility method (`backend/talent/models.py:119`). [GM-19-Q02/Q12] No confirmation timestamp or reconfirm action is present in the inspected availability model/serializer (`backend/talent/models.py:168`, `backend/talent/serializers/availability.py:7`).
- [GM-19-Q09] Distance/travel filtering exists (`backend/shifts/announcements.py:244`); minimum-rate filtering is not in the inspected matcher (`:444`). [GM-10-Q11] matching alerts exist when opted in, but escalation re-announcement is a separate gap documented in `docs/areas/GM-19-availability-matching.md:205`.

### F. Unanswered

GM-19-Q13 has no answer in either answer file: decide whether Next needs an availability surface at launch. Q01–Q12 are answered in part 2.
