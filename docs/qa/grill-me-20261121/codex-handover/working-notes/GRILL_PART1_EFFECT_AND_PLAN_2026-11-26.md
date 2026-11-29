# Grill Me part 1: what your answers change, what's built, and the milestone plan
> **Superseded on 26 Nov (late) by [GRILL_FINAL_PLAN_2026-11-26.md](GRILL_FINAL_PLAN_2026-11-26.md).** These are the working notes, kept for their detail.


**26 November 2026.** This covers the 204 answers in `grill-me-answers (1).txt`.

Code is compared at two points:
- **Before the grill:** `main` `1f00f6b4`. This is the last PR before the grill (#268, which brought the pr257 web and Expo work into `main`).
- **After the grill builds:** the integration tip `7dd48c6b`.

Nothing is built from these answers yet. Building waits for part 2, as you asked.

Supporting files are in `playground/grill-part1-analysis/`:
- `report-a.md`: Codex A's research on GM-08, 09, 14, 15, 16 and 17.
- `report-b.md`: Codex B's research on GM-10 to 13, plus the earlier areas.
- `my-crosscheck.md`: my own notes.
- `remaining-by-area.txt`: the unanswered questions.

Both Codex reports say they are partial. I checked the important claims myself; the file references below are at `7dd48c6b`.

---

## 1. The four distinctions every rule now has to name

### 1a. Who is doing the shift

| Kind | What it is in the code | Rules from your answers |
|---|---|---|
| **Pharmacy staff members** (your own team) | Internal roster (`workforce/roster`) and own-team posts (`FULL_PART_TIME` tier). Staff can also "claim" an own-team shift straight away when their employment role covers it (`shifts/browse.py:283`). That claim is the "instant booking" you asked about in GM-12-Q07: it exists only for your own staff. | The owner decides. Credential problems produce a notice, never a block. No ratings (GM15-36). No reliability incidents (GM-04-Q11). Timesheets and payroll apply. |
| **Favourite locums** (your own locum list) | The `LOCUM_CASUAL` tier. The "notify favourites" switch exists for each tier (`shifts/announcements.py:332-348`), which confirms GM-04-Q07. | Posted-shift rules: offers, payment, invoices. Full credential check at apply, send, accept, just before payment, and finalise. |
| **Group staff covering** (same owner chain or organisation) | The `OWNER_CHAIN` and `ORG_CHAIN` tiers. | Active staff of that chain or organisation are exempt from the credential block; the owner gets a notice instead (GM02-Q21). Everyone else gets the full check. |
| **Public locums** | The `PLATFORM` tier. | Full check at every step. The pharmacy's name and address stay hidden until payment (GM-11-Q07/Q08). Ratings apply. Reliability incidents count (GM-04-Q11). |

### 1b. Internal roster shifts versus posted shifts

- **Internal:** roster shifts and own-team posts. No payment, no offer expiry, no cancellation fees. A cancellation notifies the poster and the roster manager, owner or admin (GM15-06).
- **Posted outside the team:** interest, then offer, then accept, then payment, then confirmed. During the 2-month trial, a confirmation step takes the place of payment (GM-16-W01). Everything about fees, cancellation bands, incidents, ratings and invoices applies only here.

### 1c. Invoices versus timesheets

- **Invoices** are about money between parties:
  - a contractor or ABN locum invoices the pharmacy;
  - ChemistTasker sends its own GST tax invoice for its fee (GM16-Q15);
  - cancellation pay is a labelled invoice line, with no super (GM17-Q05).
  - Invoice screens are the finance workspace (`worker_finance/views.py`; web `pages/finance/FinanceWorkspace.tsx`; Expo `roles/shared/invoices/FinanceWorkspace.tsx`).
- **Timesheets** are records of time:
  - clock-in and clock-out from the kiosk or the planned phone location stamp, roster corrections, and payroll export for your staff;
  - for a locum, the timesheet is only the pharmacy's record. The locum's invoice is what gets paid (GM-09 Q2/Q3);
  - code: `workforce/timesheet_*.py` and `attendance/`.

### 1d. Direct invite versus generated link

- **Direct invite:**
  - The owner or admin invites a named person, and it **expires after 7 days** (`DIRECT_INVITE_DURATION`).
  - New from Q-05: after it expires, Sara still sees the invite. She can't join directly any more, but she can **apply to join**.
- **Generated link:**
  - The owner or admin **chooses how long it lasts** when they create it (`expires_in_days`, default 14; validated in `memberships/views.py`). This confirms Q-08.
  - People apply to join through it.

---

## 2. Total effect by area: what's built and what changes

### A. Sign-in and accounts (GM-01, ON-Q02)
- **Built (grill builds):**
  - the 2-hour web session when the box is unticked; Expo keeps its long session;
  - the email-code sign-up flow;
  - two-factor sign-in on the server only (owners and organisation admins), switched off by `APP_TWO_FACTOR_ENROLLMENT_ENABLED=False`;
  - Expo biometric unlock (`utils/biometricAuth.ts`).
- **Your answers add:**
  - two-factor screens on web, Next and Expo (email code and authenticator now, WhatsApp later; backup codes; trust a device for 30 days);
  - a captcha after 3 wrong passwords; after 5, an email code or a 1-hour wait;
  - a list of signed-in devices, with "sign out everywhere";
  - all phone unlock options on Expo (face, fingerprint, PIN);
  - unverified users can't open the pharmacist hub at all until their AHPRA number is verified.
- **Clash:** none.
- **GM01-Q03 (your question):** yes, the question is about first sign-up. As you describe it, the email code comes first, so a mistyped address never becomes an account; Sara corrects it and asks for a new code. I haven't traced this flow line by line yet; it's the first check in M2.

### B. Worker onboarding and credentials (GM-02)
- **Built:**
  - AHPRA checks at apply, send, accept, just before payment (`billing/shift_payments.py`, added 26 Nov) and finalise (`shifts/finalize.py:66,112`);
  - the group-staff exemption with a notice;
  - ID and cover requests that hold the worker's *acceptance*;
  - the Explorer photo-ID path;
  - an annual AHPRA check in the background when there is an offer.
- **Your answers change:**
  - **One "requirement request" for ID, cover and other things such as vaccination** (ON-Q08, ON-Q09, GM-12-Q23). The owner asks, and the worker must finish it on their profile *before the final confirmation step* (payment, or trial confirmation), or decline. Built today it holds acceptance instead, so it moves later.
  - **Confirmed registration problems** (ON-Q07): block new applications, and support reviews the existing bookings and contacts both sides. Built today, a confirmed suspension **cancels bookings automatically**. See decision 10.
  - ID documents are deleted straight away; other documents are kept 7 years (ON-R01). This matches open call #15.
- **ON-P03 (you asked me to verify the office checker and its backups):** not verified yet. I haven't traced the Claude or Scrapling fallbacks in code, and a live check needs staging. Both are on M1's checklist.

### C. Pharmacy setup, chains and roles (GM-03, GM-04, GM-05)
- **Built:**
  - the first-pharmacy reminder (**web only**, per the ledger);
  - booking snapshots, so edits to a pharmacy don't change confirmed bookings, plus change notices;
  - document links on web and Expo;
  - acknowledgement before a member is removed;
  - invite expiry;
  - configurable link expiry.
- **Your answers add:**
  1. Tom sees which upcoming bookings an edit affects while he's editing (GM-03-Q09).
  2. Tom can send Sara a ready link to the pharmacy documents (GM-03-Q10).
  3. A named reviewer checks ID, pharmacy approval number, ABN, email, phone and address, and tells Tom (GM-03-Q12).
  4. A named proprietor pharmacist, with SMS and AHPRA checks (GM-03-Q07). **Discuss.**
  5. "Flying" tips while posting a shift and onboarding a pharmacy (ON-Q12).
  6. Before removing Ben or Ali, Tom chooses for each confirmed booking: keep it, cancel it or reassign it (Q-09, GM-05-OD-06).
  7. Group admins can invite and appoint within their own region; the chief admin covers the whole group (Q-06).
  8. The persona switcher works both ways (Q-11). **Discuss.**
- **GM-04-Q02 (you asked why we assumed several chains):** the code allows it. `Chain.pharmacies` is a many-to-many field (`organizations/models.py:509`), so one pharmacy can sit in several chains today. See decision 17.
- **Q-07:** admin levels exist, but I haven't yet traced every level's permissions against the matrix you described. I'll list them for you in the GM-05 milestone brief.
- **Expo:** the first-pharmacy reminder is web only. Everything else built here exists on both web and Expo.

### D. Posting and rates (GM-10)
- **Built:**
  - fixed, flexible and pharmacist rates, with a super choice, in the web and Expo posting wizards (`shared/postShift/`, `roles/shared/shifts/PostShift*`);
  - drafts;
  - past dates allowed in timesheets.
- **Your answers add:**
  - the award minimum for casual roles, plus a **$50/hr floor for locum pharmacists** (GM-10-Q02). **Discuss.**
  - times shown in the pharmacy's local time (GM-10-Q05);
  - a role change needs a new post; any change notifies interested workers, and a confirmed booking needs the other side to agree (GM-10-Q06). **Clash: decision 1.**
  - Tom can delete drafts (GM-10-Q09);
  - a withdrawn post reopens and interested workers are told (GM-10-Q10);
  - availability-match alerts. These already exist (`announce_availability_matches`, `shifts/announcements.py:444`), which confirms GM-10-Q11.

### E. Audience and escalation (GM-11)
- **Built:**
  - escalation at a set time, or by hand from active shifts (`shifts/escalation.py`); this confirms Q02, Q03, Q04 and Q10;
  - name and address hidden.
- **Your answers add:**
  - an email to workers when a shift goes public (Q05);
  - the name shown after payment (Q08; after confirmation in the trial);
  - a "starts within 24 hours" filter on the job board (Q09);
  - an email to Tom 48 hours before the start, asking whether to escalate or delete the shift (Q10);
  - no group broadcast; availability and area alerts keep working (Q01).
- **Clash:** Q01's option says to stop notifying at *reservation*, but your later answers say the shift stays open until it's *paid*. See decision 5.
- **Q03 (you said you didn't follow the scenario):** it asked what happens when Tom sets an escalation time *and* escalates by hand. Your answer, "set a time or widen manually at once", is today's behaviour. Nothing changes.

### F. Interest, offers and payment (GM-12, GM-13): the biggest change
- **Built today:**
  - when Sara accepts, the shift is **reserved for her**, and a second acceptance or checkout is refused (`shifts/offers.py:362-371`, `billing/checkout_reservations.py:26,105`);
  - offers last 48 hours (`shifts/assignment.py:148`), with no cap at the shift's start;
  - pay-by deadlines and an expiry task exist (`shifts/payment_deadlines.py`, `billing/tasks.py`).
- **Your answers change this to "open until paid":**
  1. Applying, an offer or an acceptance never stops the shift. Anyone can still apply, Tom can make more offers, and escalation carries on (Q10, Q15, Q17, D03).
  2. Several workers can accept, and **the first paid booking wins**. In the trial, the first confirmed booking wins. The others are told the shift is filled, and their clashing applications and offers close (Q12, Q15, Q21, GM13-Q13).
  3. An offer lasts **48 hours or until the shift starts, whichever is first** (Q10).
  4. Tom can try paying more than once inside the time window (Q24, GM13-Q08).
  5. A shift nobody books is removed at the end of its last shift time (Q26).
  6. Sara can withdraw without a penalty before confirmation, and Tom can withdraw an offer and tell her in the app and by email (Q16, Q20).
  7. Omar gets a warning about a clash but may go ahead (Q22).
  8. Applicants are shown earliest first, and their names appear when Tom makes an offer (Q08, Q09).
  9. The full terms and cancellation charges are shown at payment (Q25).
- **To change:**
  - the offer, acceptance and checkout locks (`shifts/offers.py`, `assignment.py`, `finalize.py`, `billing/checkout_reservations.py`, `shift_payments.py`);
  - an **automatic refund for a payment that loses the race** (decision 9);
  - the matching screens on web and Expo.
- This reverses carried decision D01 ("acceptance reserves") and the overlap test I fixed on 26 Nov.

### G. Terms, award, GST and super (GM-14)
- **Built:** terms are saved at acceptance and checked again at finalisation (`shifts/finalize.py:170`); the stale-terms guard is kept (W01).
- **Your answers add:**
  - the rate and super choice shown clearly in the post and when applying (Q04);
  - the agreement emailed and downloadable (Q06);
  - the agreed terms stay until Sara accepts a change (Q08);
  - a cancellation without a fee when both sides confirm it (Q09);
  - ChemistTasker keeps award rates up to date and tells owners to import them into their payroll; award rates apply directly to public other-staff shifts (Q12).
- **Clash:** decision 1 (changes after confirmation).

### H. Cancellations, disputes, reliability and ratings (GM-15)
- **Built:**
  - AHPRA-related cancellation (`shifts/cancellation.py:29`);
  - an old 10%/20% penalty checkout (`billing/shift_payments.py`), which your bands replace;
  - ratings, which need a completed relationship (`ratings/views.py:54`).
- **Not built:** a general cancellation of a confirmed booking, incidents, disputes and appeals.
- **Your answers:**
  - **Cancellation fee bands for posted shifts:**

    | Notice | Fee |
    |---|---|
    | More than 72 hours | 0% |
    | 48 to 72 hours | 5% |
    | 24 to 48 hours | 10% |
    | Under 24 hours | 15% |
    | At or after the start | 20% |

    The lower fee applies exactly at a boundary (FEES, GM15-04).
  - The fee is paid directly between the parties by invoice, and Tom agrees to the terms at payment (GM16-Q14).
  - Both sides confirm a mutual cancellation, and it isn't recorded (GM15-08, GM15-17).
  - Proof is asked for only in a dispute; the fee is waived with proof (GM15-09, GM15-10).
  - After a no-show, the worker has 48 hours to reply (GM15-13).
  - A worker who cancels can refer a colleague. If the colleague fills the shift and Tom waives it, nothing is recorded (GM15-17).
  - The manager decides about reposting, and can alert matching workers (GM15-15, GM15-16).
  - Everything goes to support, which sits with the admin reports. Appeals have 14 days, and support answers within 5 (GM15-23, GM15-24).
  - Reliability counts cancellations within 72 hours, over 6 months, from posted bookings only. There is notice and a chance to respond and appeal (GM15-26, GM15-28, GM15-30, GM-04-Q11).
  - Ratings open after the shift ends, for first-time parties only. The rating adds "would you work with them again?" as counts, plus reliability details such as shifts done. A pharmacy can block a worker privately (GM15-35, GM15-36, GM15-42, GM15-43).
  - Owner notes on a shift are new; messaging in chat works today (GM15-39).
- **Clashes:** decisions 2, 3, 7 and 8.

### I. Trial, subscriptions, Pills and fees (GM-16)
- **Built:**
  - the trial is date-based, set to 0 days (`core/settings.py:700`);
  - free confirmation exists (`shift_payments.py:61`);
  - seat changes go through Stripe (`subscription_operations.py:128`);
  - pay on the website and return to the app; Pills stay in the app (LAUNCH-01).
- **Your answers add:**
  - the 2-month trial: 2 shifts a week, 6 a month, 10 in total, with every feature;
  - fees charged per day booked, with a bulk price: 2 days $50, plus $20 for each extra day (GM16-Q01). **Discuss.**
  - the full cost shown before posting, with a note: locum fees are paid when a candidate is found, but full- and part-time posts are paid upfront (GM16-Q06);
  - 7 days' warning and grace when a payment is missed, keeping the discount for the period already paid (GM16-Q09, GM16-Q10, GM17-Q14);
  - cancel in the app at renewal (GM16-Q16);
  - keep 200 Pills, returned after cancellation (GM16-Q17);
  - one menu item for both (GM-16-OD-11);
  - a GST tax invoice from ChemistTasker (GM16-Q15);
  - Tom accepts the fee terms (GM16-Q18).

### J. Invoices and refunds (GM-17)
- **Built:**
  - invoice revisions, sending with the invoice attached, received invoices, and marking as paid (`worker_finance/views.py:174-330`); this confirms GM17-Q12, with one gap: there's no credit note for an invoice that's already paid;
  - the AHPRA check before payment and at finalisation; this confirms GM17-Q11.
  - The organisation invoice menu is **on Expo but missing on web**.
- **Your answers add:**
  - Sara sends a reminder with her own note and the invoice attached (GM17-Q13);
  - a cancellation-pay line on the invoice (GM17-Q05);
  - hourly rate, super, GST and total shown (GM17-Q09);
  - when the worker cancels: a refund, or a repost as urgent to a wider audience. The fee stays only if a replacement works, and nobody pays twice for the same day and shift (GM17-Q02);
  - clear cases handled automatically (GM17-Q03);
  - invoices in both menus (OD-12).
- **GM17-Q15 (you asked what the case was):** a card payment succeeds, but the app can't attach it to a booking, for example because the shift was already filled or the deadline had passed. A person then has to refund it or attach it by hand. Under "first payment wins" this will happen more often, so decision 9 proposes an automatic refund.

### K. Attendance and kiosk (GM-08)
- **Built:**
  - the web kiosk, with a local queue while offline (`KioskPage.tsx:667`);
  - QR scan and PIN settings on Expo;
  - the PIN locks after 5 tries for **15 minutes** (`attendance/models.py:176`).
- **Your answers add:**
  - an optional **location stamp on the phone for locums** (no QR) when they arrive; it's recorded with the shift. This is Expo-only by nature;
  - PIN: 5 tries, then a **5-minute** lock; 4 to 6 digits; not the birth year; a manager can unlock or reset it. **This changes the built 15 minutes.**
  - offline: keep recording and show a "no internet" warning;
  - differences of more than 15 minutes shown;
  - a note at clock-out;
  - workers can challenge a correction;
  - optional breaks in the roster (a paid 10-minute break, an unpaid 30-minute break);
  - "set as rostered" for each wrong entry;
  - a reminder from ChemistTasker if an invoice is unpaid after 4 days (GM-08-Q02). **Clash: decision 4.**

### L. Timesheets and payroll (GM-09)
- **Built:** submit, approve, reopen, comment, correct, and lock periods (`workforce/timesheet_transitions.py`). This was built before the grill.
- **Your answers add:**
  - an end-of-shift email to Tom: a short survey ("how was Sara?"), confirmation that she filled the shift, and "expect her invoice" (Q1);
  - staff can send their manager a note about a mistake, with the shift details attached (Q4);
  - a spreadsheet export for payroll (Q6); a payroll connection is a later step;
  - each person sees their own history: contractors their invoices, staff their timesheets and any payslips (Q9);
  - every shift shown, with no-shows marked, and a warning when nobody clocked out (Q10).
- Because clocking in is optional, a missing clock-in alone never proves a no-show; it goes through the 48-hour reply in GM15-13.

### M. Marketplace (GM-21-W01)
- Full goods marketplace: commitments, escalation and catalogue lookup, with chat as the contact.
- Ordinary S1 and regular stock for everyone, S2 for owners; no S3 and no ethical marketplace yet.
- Not traced in code yet. The ledger calls it a gap. It's its own milestone and doesn't share files with booking.

---

## 3. Decisions I need from you (clashes and "discuss" items)

Each one has my call. Confirm it or change it.

1. **Changes after a booking is confirmed** (GM-10-Q06 says the other side agrees; GM14-Q10 says no changes after confirmation).
   - *My call:* neither side can change a confirmed booking on its own. A change after confirmation happens only if both agree in the app, and it's saved as a new version of the agreement. Changing the role always needs a new post.
2. **When a reliability warning comes off** (GM15-29 says both 3 clear months and 6 months).
   - *My call:* a warning starts at 3 counted incidents within 6 months. It comes off after **6 months** with no new incident.
3. **The platform fee when the pharmacy cancels** (GM15-19 says no fee back and contact support; GM17-Q01 says refund early, credit late).
   - *My call:* if the pharmacy cancels, ChemistTasker keeps its fee, and support can give a credit case by case. If the worker cancels, GM17-Q02 applies: refund, or repost as urgent, and the fee stays only if a replacement works.
4. **Invoice reminders** (GM-08-Q02 says automatic after 4 days; GM17-Q13 says Sara sends it).
   - *My call:* both. An automatic reminder goes 4 days after the invoice was sent, and Sara can send her own with a note at any time.
5. **When escalation notices stop** (GM-11-Q01 says at reservation).
   - *My call:* each newly opened group is told until the shift is **confirmed** (paid, or confirmed in the trial). Group broadcast stays off; availability alerts carry on.
6. **Public posting on ABN versus reviewer** (ON-Q11 says post once the ABN is confirmed; GM-03-Q12 says a named reviewer checks).
   - *My call:* Tom can post publicly once the ABN is confirmed. The reviewer checks afterwards and tells Tom. Only a failed check pauses public posting.
7. **Ratings for favourite locums** (GM15-36 says only unknown first-time parties).
   - *My call:* the rating prompt appears only after the first completed posted shift between a pair. Later shifts only ask "would you work with them again?" (GM15-42).
8. **Which bookings count for reliability** (GM-04-Q11 says public only).
   - *My call:* every posted tier counts (favourite, group, public). Internal roster and own-team shifts never count.
9. **A payment that loses the race.** Under "first payment wins", a second card can be charged at almost the same moment.
   - *My call:* ChemistTasker refunds it **automatically** at once and tells the worker and Tom. Multi-day shifts (GM-13-W01): an offer is confirmed only if every one of its days is still free; otherwise the checkout is refused before any charge. This also settles open call #5.
10. **A confirmed AHPRA problem on a booked shift** (ON-Q07 says support reviews; built code cancels automatically on suspension).
    - *My call:* a confirmed **suspension or cancelled registration** still cancels the booking automatically, because she can't legally work, and support contacts both sides. An **expired** registration blocks new applications, and support reviews her existing bookings.
11. **PIN lock:** change from 15 to 5 minutes, as you said (GM-08-Q06).
12. **Offline kiosk "keep recording":** keep the limit already built on how long it can stay offline, for security. Show the warning.
13. **Trial end:** the trial ends at 2 months **or** at the 10th shift, whichever comes first. Shifts posted during the trial need no payment if their dates fall within 2 months after the trial ends (ledger).
14. **Fee per day (GM16-Q01):** "2 days $50, then $20 for each extra day". What does a **1-day** booking cost? Does the discount count days across different workers, or across shifts that aren't in a row? *My call:* a single day costs $30; the bulk price applies per booking (one worker, one post).
15. **$50/hr locum floor (GM-10-Q02):** *my call:* $50/hr as the minimum for locum pharmacists only; other casual roles use the award minimum for their column. Full and part time stay as they are.
16. **Persona switch both ways (Q-11).**
    - Today a worker who is later made admin gets both personas, but an admin added first can't also be a worker.
    - *My call:* the same pharmacy membership can carry a worker role *and* the admin flag, whichever came first, and the switcher shows both. No second account and no second membership.
17. **Chains (GM-04-Q02).** The code lets one pharmacy belong to several chains. *My call:*
    - one legal group (organisation);
    - one owner chain;
    - regions are only labels the group admin uses; they're not an escalation tier (deferred).
    - The schema stays as it is; screens and rules allow one chain per pharmacy.
18. **Proprietor pharmacist (GM-03-Q07).** *My call:*
    - if the person setting up isn't the pharmacist, they name the proprietor pharmacist, whose AHPRA number we check and who gets an SMS asking them to confirm;
    - pharmacy email and phone become required;
    - if the proprietor sets it up themselves, their own AHPRA check and the ABN check are enough.
19. **Open call #1** (a suspended worker on chain shifts): your GM02-Q21 says yes, with a notice, on group or chain posts only. This is already built. I'll close it unless you say otherwise.
20. **Open call #19** (your own staff on your anonymous public post): your GM02-Q21 says "only not public". *My call:* **reverse** the exemption, so your own staff on a public post get the full check, like anyone else. It's a small fix in the booking milestone.
21. **Two-factor screens:** two-factor stays switched off until the sign-in milestone ships the screens on web, Next and Expo together. That's milestone M2 below.

The other 12 open calls either match your answers (#5, #6, #9 to #11, #13 to #15, #17) or aren't touched by them (#2 to #4, #7, #8, #16, #18). #13 changes as in section 2B.

---

## 4. Milestones

### How each milestone runs
- **Before it starts**, I send you its exact change list to confirm.
- **During:** Codex writes the code; I review every diff.
  - New or changed screens are built with impeccable, ui-ux-pro-max and ponytail on **web, Next (where it has the screen) and Expo together**.
  - agy then checks the visuals (desktop and phone screenshots).
  - The full gate runs: backend on PostgreSQL, shared-core, the web, Next and Expo typecheck, lint and tests, the three audits, and API replay.
- **After it lands**, we confirm it together before the next milestone on the same files.
- Each milestone runs in its own session, under 40% context, on its own pool worktree.

**Starting several at once.** Each wave's milestones touch separate files, so they can run side by side. In practice that means **2 or 3 at once**: two Codex accounts, one run per session at a time. Area sessions can also run on the second Claude account.

### Wave 1: start together once you confirm
| Milestone | Covers | Main files | Why it's safe to run in parallel |
|---|---|---|---|
| **M1 Open until paid** (largest) | 2F; trial caps and confirmation step; requirement requests before final confirmation; decisions 9, 10, 13 and 20; open call #13 | `shifts/offers, assignment, finalize, payment_deadlines`, `billing/checkout_reservations, shift_payments, utils, tasks`; offer and active-shift screens | Only this milestone touches booking and payment code |
| **M2 Sign-in** | 2A; two-factor screens; captcha; device list; phone unlock options; pharmacist-hub gate | `users/`, `core/settings`, auth screens on web, Next and Expo | Sign-in code only |
| **M3 Attendance and timesheets** | 2K and 2L; decisions 11 and 12; phone location stamp (Expo) | `attendance/`, `workforce/timesheet_*`, kiosk and timesheet screens | No booking or payment files |
| **M4 Membership and pharmacy setup** | 2C; decisions 6, 16, 17 and 18 | `memberships/`, `organizations/`, `onboarding/`, pharmacy and membership screens | Removing a member with bookings only *calls* the booking service; it doesn't edit it |

### Wave 2: after M1 lands
| Milestone | Covers | Depends on |
|---|---|---|
| **M5 Posting and audience** | 2D and 2E; decisions 1 (the posting side), 5 and 15; 24-hour filter; 48-hour email to Tom | M1's "open until confirmed" rule (`escalation.py`, posting wizards) |
| **M6 Fees, invoices and subscriptions** | 2I and 2J (not cancellations); decisions 4 and 14; GST invoice; web organisation invoice menu; Pills | Uses M1's payment step for the per-day price |
| **M7 Ratings and reliability display** | 2H ratings part; decision 7; would-work-again; private block | `ratings/`, `talent/` only |

### Wave 3: after M5 and M6
| Milestone | Covers |
|---|---|
| **M8 Cancellation, disputes and refunds** | 2G and 2H cancellation part; fee bands; mutual cancellation; incidents; appeals; refund or credit; referring a colleague; decisions 1 (after confirmation), 2, 3 and 8 |
| **M9 Marketplace** (can join any wave; it shares no files) | 2M |

### Part 2 can still change this plan
Most of the 226 unanswered questions are in GM-06, 07 and 18 to 27. The ones that touch these milestones:
- GM-07 roster and cover swap affects M3;
- GM-19 availability matching affects M5;
- GM-22 notifications cuts across every milestone;
- GM-25 parity and GM-26 admin, privacy and security apply to all of them.

So I'll finalise each milestone's list only after part 2.

### Unanswered questions inside the areas you answered
Most are carried "decided items" that were shown for confirmation:
- GM-01: ON-Q01
- GM-02: ON-Q04
- GM-05: ON-Q03, ON-P01, Q-04
- GM-10: OD-10
- GM-11: E01, E01A, E01B, E03
- GM-13: D01, D02, F04, GM13-Q12
- GM-16: GM16-Q02
- GM-08: E17, E18, E1
- GM-17: F01, R1, D3
- GM-15: D04, D05, R04D, P02, P04 to P12, NOPEN

**D01 ("acceptance reserves") is reversed by your new answers**, so mark it changed when you answer part 2.


---

# Part 2 (added 26 Nov, evening)

Your part-2 file holds all 204 part-1 answers **unchanged**, plus 58 new ones:
- GM-06 (employment and leave);
- GM-07 (internal roster, cover and swaps), with R06;
- GM-18 (talent board);
- GM-19 (availability);
- GM-24 (Explorers and the public site).

Two Codex research runs checked them against the code (`grill-part1-analysis/report-a2.md`, `report-b2.md`). I re-checked their main claims in the code and the git history myself.

**Still to come in your last part.** The full list is in `grill-part1-analysis/remaining-after-p2.txt`:
- GM-19-Q13;
- GM-20 (chat and hubs);
- GM-21 (everything except W01);
- GM-22 (notifications);
- GM-23 (calendars);
- GM-25 (parity and UX);
- GM-26 (admin, privacy and security);
- GM-27 (mobile-only flows);
- GM-07-W03;
- a few carried items (D, E, F, R04, ON, IOS).

## 5. Total effect of part 2, by area

### N. Employment terms and leave (GM-06): own staff, internal roster only
**What your answers add up to:**
- Remind Tom before employment terms expire, and stop rostering on expired terms. An intern pharmacist is a classification of its own, with its own award rate, not a junior.
- Show the difference between agreed and rostered hours only for pharmacies that use ChemistTasker payroll. Everyone else keeps today's behaviour, with no warning.
- Keep the seven leave types and set a pay rule for each.
- When Tom approves leave, ask him what to do with the person's shifts. Show the person as on leave on the roster, the timesheets and payroll.
- Send leave notices and warn about clashes.
- When a member is removed, offer to open their shifts, and remind Tom to review them when he next opens the roster. This matches GM-05 Q-09 and OD-06.
- Show coverage gaps, and ask Tom to confirm before he publishes.

**Built already** (the same on web and Expo):
- Dated employment terms and the birthday rate review (`workforce/employment_engagement_service.py:43`).
- The seven leave types, leave requests and approval (`workforce/leave_service.py:305`).
- Approved leave **blocks** a clashing roster shift; it doesn't just warn (`workforce/roster/validation.py:71`).
- The coverage gap is calculated (`roster/revisions.py:91`).
- The screens:
  - web: `features/workforce/*`;
  - Expo: `app/my-leave`, `workforce/leave-requests`, `manager/roster/coverage`;
  - Next: none.

**Not built:**
- Expiry reminders, and the block on expired terms.
- Intern as its own classification.
- The hours comparison for payroll pharmacies.
- The "what about his shifts?" choice when leave is approved.
- Leave notices covering a date range.
- The confirmation of coverage gaps before publishing.
- Leave balances: no balance, accrual or entitlement exists anywhere.

### O. Internal roster, cover and swaps (GM-07, R06): own staff
**What your answers add up to:**
- Drafts are private, and Tom can change them freely.
- Tom can publish any week ahead: a week, a fortnight or a month.
- When a published shift changes, the people affected are told when it's republished.
- An internal roster shift needs no confirmation from the worker. Only posted shifts go through offers and payment.
- A swap keeps each worker's own rate.
- Omar, as an admin with roster rights, manages his own shifts.
- Suggesting the next audience to Tom is fine.
- A cover or swap request can still be sent late, but the worker is told to contact the manager.
- **R06:** when Tom opens a gap to outside workers, it stays the **same shift**, linked to the vacancy. If a favourite locum, group staff or a public locum fills it, it goes the posted way: open until paid, the fee for that tier, or confirmation during the trial.

**Built already:**
- Weekly publish, with a notice to workers (`roster/publication.py:36`).
- Unpublishing or republishing a single shift, with an optional notice (`roster/publication.py:266`).
- Swaps and cover, with manager approval.
- A booked shift goes to cancellation, not to a swap (`roster/worker_actions.py:58`).
- Screens on web and Expo.

**Not built:**
- The linked vacancy (R06). Today, releasing a shift detaches it from its roster slot.
- Cover invitations and consent (R04A to R04C).
- The store's "auto-show" setting: nothing in the code reads it yet.
- A deadline for cover or swap requests: there is none today.
- Publishing several weeks at once.

**Clash:** the publish notice says the roster "is ready for acknowledgement" (`publication.py:26`), which contradicts "no confirmation". See decision 28.

### P. Talent board (GM-18): favourite and public locums, and Explorers posting for themselves
**What your answers add up to:**
- **Names and contact details:**
  - Every post is anonymous at launch.
  - The worker's name reaches the pharmacy at the step before payment, including when the offer is made from a talent card.
  - Contact details are kept off cards, so bookings stay on ChemistTasker. You want to discuss detecting them, the way Airbnb and Airtasker do.
- **Filters and cards:**
  - Distance and pay filters, using the worker's own location and rate.
  - "No reviews yet" on every card at launch.
  - The heart saves a card privately.
- **Booking from the board:**
  - It works like posting a shift, with payment as the last step.
  - The credential check runs before payment.
  - Any admin or manager with roster rights can book, on phone and web.
- **Posting rules:**
  - One live post per person, with no boosting or resending.
  - Editing keeps the first-published date. After 30 days, the worker may repost to move up.
  - A dated post leaves the board after its last date. An undated post leaves after 30 days.

**Facts you asked me to confirm:**
- **GM-18-Q13 (names).**
  - **On `main`, the server still sends the real name.** The screens hide it, but anyone signed in can read it with the browser's developer tools.
  - **The grill builds fixed this for anonymous posts** (`f8e5d8dc`, `talent/post_visibility.py:12`). That fix isn't on `main` yet.
  - **Named posts still show the author to everyone.** Your Q26 ("hide names on every public post") means named posts go too; see decision 23.
- **GM-18-Q01/Q02 (anonymous posting).**
  - Anonymous posting exists (`talent/models.py:72`).
  - Revealing the name before payment isn't built.
  - On web, "book this person" passes the worker's user id. Now that the id is masked, this has to use a post reference instead. That change belongs in M1.
- **GM-18-Q16 (repo history).**
  - **Until 29 Sep 2026** the board fetched only the first 200 posts and filtered them in the app, so anything past post 200 silently went missing.
  - **Commit `df12691e`** ("load complete feeds") switched both apps to fetching every page and filtering in the app. That is still how it works.
  - **Filtering on the server was never built.** So what was tried was "first page only", then "everything".
  - *My call:* build the distance and pay filters you want (Q04) on the server in M12, with proper paging. They work better there anyway.
- **Q04:** the existing filters work on web and Expo. Distance and pay don't exist yet.
- **Q06:** the web card shows a "0" rating instead of "No reviews yet". Next's public card already handles this.
- **Q08:** the heart is a reaction today. A store for private saves exists, but nothing connects the heart to it.
- **Q11/Q14:** posts aren't re-checked against the author's credentials. The check before payment is still to build, in M1.
- **Q15:** web and Expo disagree on who may book from the board, and neither uses roster rights.
- **OD-13:** today an Explorer gets one post and can repost after 7 days, and undated posts never leave the board.

### Q. Availability (GM-19): favourite and public locums, plus own staff for Q11
**What your answers add up to:**
- Regular hours plus dates off.
- **Undated availability:**
  - after 2 months, the worker gets an email and an app notice asking her to confirm it's current;
  - with no reply, it's removed 7 days later;
  - the email links straight to her post and availability.
- New shifts that clash with a **confirmed** booking aren't sent to her.
- Past dates and invalid entries are blocked.
- An optional "last updated" tab, with a refresh and a reminder.
- Matching stays as it is, as anonymous as possible.
- Pharmacy staff can optionally mark dates and times they're unavailable, for each pharmacy.

**Built already:**
- Availability records and the opt-in to alerts (`talent/models.py:168, 184`).
- Overlap matching that takes travel into account (`shifts/announcements.py:194, 244, 444`).
- The roster checks availability (`roster/validation.py:86`).
- Availability editors on web and Expo. Next has none; GM-19-Q13 is still unanswered.

**Not built:**
- Skipping workers who already have a booking that clashes: `announcements.py:444` doesn't check.
- A timestamp for when availability was last confirmed, and the confirm action.
- Blocking past dates.
- Unavailable blocks for pharmacy staff.
- Freshness and renewal.

### R. Explorers and the public site (GM-24)
**What your answers add up to:**
- **Explorers:**
  - They browse freely, post only for themselves and apply for jobs.
  - Community Shifts are hidden from them.
- **Explorer upgrade:**
  - It starts when a pharmacy sends her a **direct staff invite**. Both sides are told it can happen.
  - They connect first, and she may send her CV and contact details. That applies to Explorers only.
- **Share links:**
  - Public shift links can be shared freely.
  - A link for a limited audience opens only after sign-in **and** a check that the person is in that audience.
- **Public site and posts:**
  - Next becomes the public home.
  - Every public post hides the name. Named posts can come back later as a paid feature for locums.
  - "New to pharmacy" joins the role filters.
  - A view counts once per viewer, per post, per day.
  - Grouping by wider region ("70 km north of Brisbane") comes later, after a discussion.
- **Referees:**
  - Referee pages move into the app too.
  - If the referee's email belongs to an account, they also get an app notice.
- **W01:** the Explorer accounts holding admin rows in production are test accounts, so those rows are simply ended.

**Built already:**
- The public shift board and share link, on web, Next and Expo.
- Explorer upgrade, but only as a change she makes herself (`users/api_account.py:104`, `onboarding/services/upgrade.py:28`).
- The guard that stops an Explorer being made an admin (`access_control/admin_roles.py:7`).
- The public limit of 10 a day (`shifts/limits.py:8`).
- Referee forms, on web only.

**Gaps:**
- Expo still shows Community to Explorers (`shiftSurface.ts:143`).
- The public job filters on web and Expo leave out "New to pharmacy".
- Share tokens are only issued for public shifts, so audience-limited links don't exist yet (`shifts/escalation.py:164`).
- The sitemap writes `?id=` links, but the landing page expects a token (`core/sitemap.py:34`), so those links are broken.
- Every view adds 1 to the count (`talent/views/explorer.py:280`).
- The upgrade isn't connected to the invite.
- No app notice for referees.
- **Referee forms are web-only.** This is the one real web/Expo gap in part 2.

## 6. New decisions from part 2 (my call: confirm or change)
22. **Who learns whose name, and when.**
    - The worker's name reaches Tom at the step before payment, when he chooses whom to pay, or whom to confirm during the trial. He has to see who he's paying for.
    - The pharmacy's name and address reach the worker once payment or trial confirmation is done (GM-11-Q08).
    - This joins GM-12-Q09, GM-18-Q01/Q02 and GM-11-Q08 into one rule.
23. **Talent names at launch.**
    - Every talent post is anonymous to everyone except its author, signed in or not. The name shows only as decision 22 says.
    - Named posts come back later as a paid feature (Q13, Q26).
    - Today's fix for anonymous posts goes to `main` with the grill release.
24. **Contact details.**
    - Phone numbers, emails and links are detected and masked in talent posts, shift cards and chat before a booking, with a gentle warning to the writer. Medium-sized.
    - Your GM-20 (chat) answers in the last part may adjust this.
    - **Exception:** an Explorer may share her CV and contact details with a pharmacy she's connected with (GM-24-Q27).
25. **Two different expiry clocks.**
    - **Talent post:** 30 days, with a reminder before.
      - A one-tap renew moves it up; editing keeps the first date.
      - One live post per person.
      - A dated post leaves after its last date.
    - **Undated availability:** confirmed at 2 months, and removed 7 days after no reply. Only the availability is removed, not the person's profile.
26. **Leave balances:**
    - They apply only to pharmacies that turn on ChemistTasker payroll, which is off by default (GM-03-Q11). Everyone else keeps request-only leave, shown on the roster.
    - It's large work: accrual, opening balances, corrections, and casuals accrue none.
    - **After launch**, since you asked to discuss the work first.
27. **Leave clashes:** **approved** leave still blocks a roster shift, as built. **Pending** leave and clashing requests get a warning (GM-06-Q07).
28. **Roster publish notice:** it becomes "your roster is published", with no acknowledgement step. Internal shifts need no confirmation (GM-07-Q03).
29. **Cover and swap deadline.** This is how I read "same day, or 24 hrs after the shift"; please confirm:
    - on the day of the shift, a request still goes through, with a clear "contact your manager directly" banner;
    - requests close 24 hours after the shift ends, and anything still pending then expires.
30. **R06 paid cover.**
    - A roster gap filled by someone outside the team uses the posted path for their tier: open until paid, that tier's fee, or trial confirmation.
    - Your own staff covering it stays an internal swap or cover, with no fee.
31. **Explorer upgrade.**
    - The direct staff invite starts the upgrade, and both sides are told.
    - Zoe can still finish her checks herself, as today.
    - Explorers still can't be admins.
32. **Share links.**
    - Public shifts can be shared freely.
    - Audience-limited links need sign-in plus the audience check, and they close when the shift closes.
    - The broken sitemap links get fixed.
33. **Existing Explorer admin rows (W01).**
    - They're ended in the release.
    - First I show you the production count and take a database backup.
    - It's a production data change, so it runs only on your word at deploy time.
34. **Booking from the talent board.**
    - The owner can book, and so can admins or managers who have roster rights at that pharmacy.
    - It's checked on the server, so web and Expo follow the same rule (GM-18-Q15).

Still unanswered:
- **GM-07-W03:** draft roster staff are deleted along with their shift.
- **GM-19-Q13:** does Next need an availability screen at launch?

## 7. Milestones, updated for part 2
| Milestone | Covers | Main files | When |
|---|---|---|---|
| **M10 Employment and leave** | 5N; decisions 26 (no balances at launch) and 27 | `workforce/employment_engagement_service, leave_service, models`, `shifts/engagement`, leave and terms screens (web, Expo) | **Wave 1.** It has its own files. Showing leave on timesheets waits for M3. |
| **M11 Roster, cover and swaps** | 5O; decisions 28 to 30; GM-19-Q11 staff unavailable blocks | `workforce/roster/*`, roster screens (web, Expo) | **Wave 2**, after M10, because both edit `roster/validation.py`. The R06 handoff to bookings goes last, after M1 and M5. |
| **M12 Talent board and availability** | 5P and 5Q; decisions 23 to 25 and 34; filters and paging on the server | `talent/*`, `shared-core/domains/talent`, talent and availability screens (web, Next, Expo) | **Wave 2**, after M1 settles the post reference and the reveal step. M7 (ratings) also edits talent files, so run M7 and M12 one after the other. |
| **M13 Explorers and public site** | 5R; decisions 31 to 33; referee pages on Expo; Next as the public home | `users/api_account`, `onboarding/` (upgrade, referees), Explorer and public screens, Next public routes | **Wave 3**, after M4 (memberships) and M5 (share links). |
| Added to **M5** | matching skips booked clashes (GM-19-Q05); audience-limited share links and the sitemap fix | `shifts/announcements`, `shifts/escalation`, `core/sitemap` | as planned |
| Added to **M1** | the reveal step before payment (decision 22); booking from a talent post by reference; the credential check before payment on talent bookings | booking and payment files | as planned |

**Updated waves:**
- **Wave 1:** M1, M2, M3, M4 and M10. M9 can join any wave.
- **Wave 2:** M5, M6, M11, and M7 then M12, one after the other.
- **Wave 3:** M8 and M13.

Realistically, 2 or 3 run at once.

**Your last part can still change this:**
- GM-20 (chat) affects decision 24 and M12.
- GM-22 (notifications) applies to every milestone.
- GM-23 (calendars) affects M11.
- GM-25 (parity), GM-26 (privacy and security) and GM-27 (mobile-only) apply to all of them.

The milestone lists are final only after your last part.


---

# Part 3 (added 26 Nov, night)

Your part-3 file contains every answer from parts 1 and 2, all unchanged. It adds 35 new ones, all in two areas:
- **GM-20:** chat and hubs.
- **GM-22:** notifications.

How they were checked:
- A Codex run compared them with the code; its report is `grill-part1-analysis/report-c3.md`.
- I re-checked its key facts myself.

Questions in these two areas that look unanswered:
- **GM22-01, 03, 04 and 07 to 16** were asked in other areas, and you answered them there.
- **GM20-Q15** (the unread count) is covered by your GM20-Q19 "fix the three chat problems".

The rest of the unanswered list is still waiting for your next part:
- GM-19-Q13;
- GM-21, except W01;
- GM-23 to GM-27;
- GM-07-W03;
- a few carried items.

## 8. Total effect of part 3, by area

### S. Chat and hubs (GM-20)
**What your answers add up to:**
- **Who can chat, and when:**
  - Tom can always chat with his own team and his favourite locums.
  - Anyone else, such as group staff or a public locum, gets a direct chat only once a booking is paid, or confirmed during the trial.
  - The pair gets one channel, and they can talk about anything in it.
  - The channel closes after the last booked shift. Your answers give two lengths for this (decision 35). The history is kept.
- **Groups and moderation:**
  - Only owners and admins can start group chats.
  - Staff can report, block and mute.
  - Muting works per chat, per group or for all chats. It runs for a preset time or "until I change it back".
  - Chat admins can remove messages.
- **Messages and files:**
  - Email addresses are hidden in every chat.
  - Files keep today's types and get a virus check.
  - The full emoji set, like Messenger.
- **Hubs:**
  - A member can message his pharmacy's chat and that pharmacy's owner and admins.
  - Posters are checked in the wider hubs only.
  - Tag emails can be switched on or off by each person.
  - Public hub reporting stays as it is.
- **Before launch:**
  - Fix the three chat problems.
  - On the phone, the public area opens in the browser.
  - The native public hub is planned after the grill.

**What's built:**
- **Direct chat:** a direct chat can open between any two members, and nothing checks for a booking or a relationship (`chat/views.py:245-259`).
- **Group chats:** anyone with a membership can create a group, and the server doesn't check whether they're an owner or admin (`chat/views.py:457`).
- **Email in chat:** every chat identity includes the email (`users/presentation.py:65`). Expo's new-chat search even searches by email.
- **Reactions:** limited to a short fixed list (`chat/models.py:138`).
- **Files:** uploads are checked for type and size, but no virus scanner exists.
- **Not built:** mute with durations, block, and admin message removal.
- **Q17 (the report area), confirmed:**
  - Next has report buttons on community posts and article comments.
  - The content workspace can hide and resolve reports.
  - Django admin lists them (`public_hub/content_views.py:329-361`).
  - This covers the public hub only. Chat has no report button yet.
- **Q19, the three chat problems:**
  1. Expo spells the role `OTHERSTAFF` instead of `OTHER_STAFF`. As a result, other staff fail the pin check (`roles/shared/chat/ChatPage.tsx:246`).
  2. Expo's unread badge asks the server for `?unread=1`, but the server ignores that, so the count is wrong.
  3. Expo's "new chat" only finds people you've already chatted with. Web finds new people.

### T. Notifications (GM-22)
**What your answers add up to:**
- **Offers:** if an offer is declined or expires, the shift stays open and Tom is told.
- **Reminders:**
  - Confirmed shifts get reminders 24 hours and 2 hours before they start.
  - When a shift changes, the people affected are told and the reminders are replaced.
- **Inbox:**
  - Web, Next and Expo all have the same inbox, with important notices on top.
  - There's a "see all" link to a page just for alerts.
  - Chat alerts stay separate from other alerts.
- **Your choices:**
  - Each person chooses how each kind of notice arrives (app, email or both).
  - We agree one complete list of notices.
- **Pills, money, ratings and checks:**
  - Every Pills change shows in the app.
  - Every money change sends an email and an app notice.
  - Ratings get app notices. Restrictions also get an email.
  - A credential problem tells Sara and the pharmacies affected.
- **Delivery:** no notice is sent twice, failed notices are retried, and every notice is recorded.
- **Pharmacy name:** a notice never shows the pharmacy's name before the booking is confirmed and paid.

**Facts you asked me to confirm (GM22-18, 19 and 28):**
- **App notices and emails today:** they are **not** the same alerts sent at the same time.
  - App notices and phone pushes go through one path (`notifications/services.py:88-104`).
  - Emails go through another. Some emails also create an empty app notice (`users/task_dispatch.py:31-69`).
- **Settings today:**
  - Phone pushes have categories and quiet hours (`notifications/models.py:55`).
  - There's no per-notice choice between email and app.
- **Chat alerts:**
  - Chat messages are stored with every other notice (`chat/signals.py:104`). They have their own push category.
  - Web's bell hides chat messages. Expo's notification screen mixes them in.
  - So they are separate on web only.
- **Reminders today:** one email about 12 hours before the shift (`shifts/tasks.py:21-70`). There's no 24-hour or 2-hour reminder.
- **Repeats:** each call creates a new notice, so nothing stops the same notice being sent twice.
- **Inbox on Next:** Next has no notification inbox.

**Something you didn't ask, but it matters for GM22-27 and GM-11-Q08:**
- **Today:** an anonymous pharmacy's name is shown to a worker as soon as **her offer is accepted**, which happens before payment (`shifts/pharmacy_visibility.py:18-27`).
- **Under "open until paid":** several workers can accept the same shift, so several would learn the name.
- **Fix:** it has to wait until she's actually booked, meaning paid or confirmed during the trial (decision 37).
- **Reminder emails:** they name the pharmacy, but they only go to booked workers, so they're fine.

## 9. New decisions from part 3 (my call: confirm or change)
35. **When the booking chat closes.** GM20-Q01 says "5 days after the last shift", but GM20-Q03 says "7 days". *My call:* **7 days** after the last booked shift ends, after which the chat becomes read-only history for both sides.
36. **Who can chat without a booking:**
    - your own team and your favourite locums, at any time;
    - group staff, public locums and anyone else, only once a booking is paid or confirmed during the trial.
    - Applying or receiving an offer never opens a chat.
37. **The pharmacy's name.**
    - It reaches a worker only once she's booked (paid, or confirmed during the trial), never on acceptance. This changes `pharmacy_visibility.py` and belongs in M1.
    - Every notice, email and push follows the same rule (GM22-27).
    - Decision 22 still stands: Tom sees the worker's name before he pays.
38. **Notices you can't switch off.**
    - Always sent by app and email: money changes, restrictions and account actions, security notices, and bookings being confirmed or cancelled.
    - Everything else: each person chooses, per kind of notice, app, email or both.
    - Tag emails can be switched on or off by each person.
    - Chat has its own mute, separate from alerts.
39. **The inbox.**
    - Web, Next and Expo get the same alerts inbox: important notices on top, and "see all" opens the alerts page.
    - Chat messages get their own badge and screen, and stay out of the alerts inbox.
    - Expo has to stop mixing chat messages into its alerts inbox.
40. **Reminders.**
    - Shifts get a reminder 24 hours before they start and another 2 hours before. This covers confirmed posted shifts, and published roster shifts for your own staff.
    - When a shift changes, its reminders are replaced.
    - Today's single email about 12 hours before goes.
41. **Decision 24, narrowed.**
    - There is no chat with outside workers before a booking, so contact details are masked only where they could appear before one: talent posts, shift cards and descriptions, and application or offer notes.
    - Email addresses come out of every chat and every chat search.
    - Chats between your own team and your favourites are not masked, since they already know each other.
42. **The virus check.**
    - The scanner (for example ClamAV) runs on the server.
    - Each upload is held until it's scanned, and anything infected is refused.
    - It's a new server component, so it goes on staging first.
43. **Emoji:** the full emoji picker in chat. Any emoji can be used as a reaction, not just the short fixed list.
44. **Removed and suspended members.**
    - A removed member loses the pharmacy's chats; the others keep the history.
    - A suspended registration doesn't affect team chat: it's about credentials, not team membership.
45. **The three chat fixes, before launch:**
    - Expo's role spelling.
    - The unread count: the server will honour `?unread=1` (GM20-Q15).
    - Expo's "new chat" finding new people, within the rules of decision 36.
    - On the phone, the public hub opens in the browser.

## 10. Milestones, updated for part 3
| Milestone | Covers | Main files | When |
|---|---|---|---|
| **M14 Notifications** | 8T; decisions 38 to 40; the list of notices; delivery log with no repeats and retries; alerts page; settings | `notifications/*`, `users/task_dispatch.py`, the reminder task in `shifts/tasks.py`, notification screens on web, Next and Expo | **Wave 1**, since it has its own files. Later milestones send their notices through it and don't edit its files. Replacing reminders when a shift changes waits for M1. |
| **M15 Chat and hubs** | 8S; decisions 35, 36 and 41 to 45; tag-email setting (through M14) | `chat/*`, `users/presentation.py`, `pharmacy_hub/`, chat and hub screens on web and Expo | **Wave 2**, after M1, because the booking channel opens on M1's "booked" event. The three Expo chat fixes can go first, as a small separate piece. |
| Added to **M1** | the pharmacy name revealed only when she's booked (decision 37); a declined or expired offer keeps the shift open and tells Tom | `shifts/pharmacy_visibility.py`, `shifts/offers.py` | as planned |
| Added to **M6, M7 and M8** | Pills, money, rating, restriction and credential notices sent through M14 | their own files | as planned |

**Updated waves:**
- **Wave 1:** M1, M2, M3, M4, M10 and M14. M9 can join any wave.
- **Wave 2:** M5, M6, M11, M15, and M7 then M12 one after the other.
- **Wave 3:** M8 and M13.
- **In practice:** 2 or 3 run at once.

**Your next part can still change this:**
- GM-21 marketplace: affects M9.
- GM-23 calendars: affects M11 and M14.
- GM-25 parity, GM-26 privacy and security, and GM-27 mobile-only flows: apply to all milestones.
