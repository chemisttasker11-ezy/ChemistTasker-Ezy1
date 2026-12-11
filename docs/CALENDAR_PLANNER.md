# Calendar Planner

Planner is a manager view in the existing Pharmacy Calendar on Web and Expo. Staff keep their normal Calendar. Select the pharmacy before making changes; a publish call never crosses pharmacies. Work from other pharmacies, including working-day-only locum access, does not grant access to drafts or planner controls.

## Plan and share

1. Choose a pharmacy and week. Add a private draft, use a saved starter, duplicate a draft, or copy published one-off work from a day or the previous week. Copy keeps task instructions and checklist labels but not staff, ticks, sign-off or series. Nothing is shared by copying.
2. Add assignees manually or use **Fill from roster**. Review the people suggested; the tool does not automatically publish. Due time is pharmacy-local. Repeat and shift-start reminders are optional.
3. **Review & publish** shows the selected notes, people and checklist details. Membership and roster are rechecked at publication. Managers may explicitly confirm flexible roster exceptions. Tasks requiring an on-duty registered pharmacist are one-off and need a due time and eligible coverage; they cannot be overridden. Future occurrences of an ordinary recurring task are not confirmed by its first review.
4. For a future repeat affected by a roster change, use **Change just this occurrence**. That creates one replacement and leaves the rest of the series alone. Completed or already checked occurrences cannot be rewritten using this action. Direct **Share now** is separate from the private review workflow.

## Completing and signing off

Each assignee completes their own checklist and marks their one-off task done. The manager signs off against completion evidence, not the badge alone. Reopening or changing signed work invalidates the sign-off and is audited. Recurring series are not signed off as a single unit. Checklist writes specify their desired state, so retrying the same action cannot flip a recorded tick.

This feature is a planning and work-coordination tool. Do not put patient information in notes and do not treat a checklist or sign-off as a replacement for a regulated clinical record.

## Release acceptance

Run the backend Calendar suites with PostgreSQL, the Shared Core calendar contracts, the Web browser checks and the Expo Calendar checks. Rehearse a signed-in manager and staff workflow on a synthetic candidate: copy work at two scoped pharmacies, handle an assignee going on leave, change only the affected recurring occurrence, publish store by store, and verify staff visibility and safe retries. On installed Android and iOS, check large text, navigation back to Calendar, device/pharmacy time-zone differences, and the checklist after a lost connection.

### Pharmacy KPIs

Calendar, Planner and KPIs are separate views of the same pharmacy workspace. Targets do not create calendar events or work notes. Start from a preset or a custom target, choose a pharmacy-local daily, Monday–Sunday weekly, monthly, or exact date range, then select eligible roles for count targets. Daily, weekly and monthly targets can repeat; exact date ranges are one-off. The explicit start date may create a partial first period. Previous periods stay available by selecting a date.

Presets suggest a name, unit and roles, never a quota. Scripts, customer app sign-ups, services and campaign activity are counted. Sales and gross profit are separate AUD measures visible only to managers. Contributions are manually recorded aggregate values; no patient information, dispensing integration, claims or staff rankings. Clinical count presets still require appropriate professional eligibility independently of the target. Eligible staff can see team progress and their own entries only. Managers can review and void an entry without deleting its audit history. Retry keys are scoped to the target and pinned to the original pharmacy-local period.

Managers and owners can select more than one authorised store when setting a target. This creates a target at each selected pharmacy in one operation, not a single quota shared among stores. **Across stores** compares the same measure, unit and date range. Different first/last partial periods, including stores on different sides of a local period boundary, are not combined. Standalone owners can compare stores they own; an organisation or area manager sees only stores where they have current full management authority.

A manager can adjust the goal, pause recording, resume, or end a target. Choose the next period by default for a recurring target; closed periods retain their original goal and results. Pausing or ending never deletes a contribution or its audit history. Staff still see only targets they are eligible to contribute to, the shared total and their own entries. Financial amounts and management controls remain restricted to full scoped managers.
