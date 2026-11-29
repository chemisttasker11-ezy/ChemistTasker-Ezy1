# Grill Me: final plan

**26 November 2026.** This plan covers all four parts of your answers, 379 in total. They're all in `grill-part1-analysis/answers-part4.txt`.

It's written so that you and the developer can go through it together before anything gets built. The developer's side (code state, how each milestone runs, gates, guard rails) is in [GRILL_DEVELOPER_HANDOVER_2026-11-26.md](GRILL_DEVELOPER_HANDOVER_2026-11-26.md).

**What this plan compares against:**
- **Before the grill:** `main` at `1f00f6b4`, the last PR before the grill (#268).
- **The grill builds so far:** the local branch `integration/grill-20261124` at `7dd48c6b`. Its 60 commits are not pushed and not merged.
- Every "built" line below describes that branch. A line says when something exists only there and not in `main`.

**Nothing in this plan is built yet.** It starts only after three things:
1. You confirm or change the decisions in section 3.
2. You agree the milestone order in section 4.
3. You confirm the change list of the first milestone.

**How to read it:**

| Section | What it holds |
|---|---|
| 1 | The four distinctions every rule has to name |
| 2 | The total effect of your answers, area by area, and what's built in each |
| 3 | Every decision in one numbered list. Most are "my call: confirm or change" |
| 4 | The milestones, the waves that run in parallel, and what each one changes |
| 5 | What to discuss together, and the questions that are still open |

**Where your answers clashed or were unclear,** section 3 gives my call for you to confirm or change. Nothing is decided silently. The research behind each area is in `grill-part1-analysis/report-*.md`, with file and line references.

**Revised 27 Nov after an independent review.** Two built-code facts were wrong, and the grill branch already does both: the pharmacy name is revealed only once she's booked (37), and ID files are deleted after the check (60). Reliability goes back to public bookings only (8). A confirmed suspension now blocks every audience (19, 10). Decisions 1, 2, 9, 13 and 14 are reworded, and the waves now name their dependencies (section 4).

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

## 2. Total effect by area: what changes and what is built

Areas A to L come from part 1, N to R from part 2, S and T from part 3, and M and U to X from part 4. Where a later answer changed an earlier rule, section 3 records it.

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

### M. Marketplace (GM-21): pharmacies and members trading goods, not shifts
**What your answers add up to:**
- **Launch scope (W01):**
  - A full goods marketplace, with commitments, escalation and catalogue lookup.
  - Contact is by chat.
  - Everyone can list everyday stock and S1. Owners can also list S2.
  - All the categories we made stay.
  - No S3 and no ethical marketplace yet.
- **Listing rules:**
  - Everything publishes at once, photos included. Anything reported is checked and removed if needed (Q07, Q17, Q02 reports).
  - Group-level listings: only checked members can buy, and the public preview hides the seller (Q04).
  - Sellers can change the price until a deal is accepted. No GST, and no limit on free items (Q08).
  - If the terms change, everyone who accepted them is emailed (Q06).
- **Deals:**
  - The seller can relist; the buyer can cancel their interest or offer (Q10).
  - The receiving manager decides on an internal transfer (Q13).
  - Every update goes by app and by email (Q16).
  - Sellers can suggest products for the catalogue, for approval (Q18).
  - No ChemistTasker fee on trades (Q20).
  - Payment and handover stay between the two sides, as today.
- **Platforms:** the same features on web and phone at launch (Q19).

**What's built:**
- **Backend:** listings, categories, audiences, exchanges, versioned terms and the reports admin are all there. But every switch that matters is **off by default** (`core/settings.py`):
  - new listings, contact, commitments, escalation and catalogue lookup are off;
  - ethical access applications are **on**, which goes against W01.
- **Public list:** it shows every published listing, whatever its audience (`marketplace/views.py:90`). So group-level listings show publicly today. The seller's name is hidden for all listings, and contact checks the buyer's group (`marketplace/services.py:21`).
- **Review step:** today listings go through a category review, and only approved photos show. Your Q07 and Q17 remove that review step.
- **Prices:** a published listing can't be edited (`marketplace/views.py:184`), so changing the price until a deal is accepted is new.
- **Screens:** Next and Expo both have the catalogue, composer, listing and exchange screens. Vite web has no marketplace; it links to Next. Expo's owner menu still shows the ethical entry (`app/owner/_layout.tsx:123`).
- **Not built:** the receiving manager's decision, update notices, product suggestions, and a verified feature-by-feature match between Next and Expo.

**Clash:** Q15 ("allow private trades between verified pharmacies") versus W01 ("no ethical marketplace yet"). See decision 47.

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
  - Your later GM-23-26 limits these reminders to bookings from outside the team. Own staff hear only when the roster is published (decision 51).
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
- **Corrected 27 Nov:** on the grill branch the name is already hidden until she's **booked**. A paid offer stays "awaiting payment" until it's paid, and only a paid offer or a trial confirmation reveals the name (`shifts/pharmacy_visibility.py:18-27`, `shifts/offers.py:422`). In `main` before the grill it showed on acceptance.
- **Under "open until paid":** M1 removes the single hold, and it must keep this rule so that several workers waiting to pay never learn the name (decision 37).
- **Reminder emails:** they name the pharmacy, but they only go to booked workers, so they're fine.

### U. Calendars and operations (GM-23): own staff and booked locums
**What your answers add up to:**
- **Posting:**
  - Keep the all-dates option (13).
  - Repeating posted shifts can run up to 6 months (14).
  - A past shift can be repeated both ways: copy it, or repeat its pattern (15).
- **Views:** keep today's calendar and roster views (18, 28).
- **Leave:**
  - Leave shows on the roster and blocks new assignments.
  - Omar's regular shifts stay on the roster, marked with his leave type, for timesheets and payroll (20).
- **Labels:** clear shift labels everywhere, which keep open posted shifts apart from the internal roster. If that gets confusing, keep today's labels (21).
- **Daily overview:** owners and managers get one (22).
- **Locum access:** locums see the pharmacy calendar only on the days they work there (24).
- **Personal calendars, Android and iOS, linked both ways (25):**
  - The pharmacy's communication calendar (events, notes, birthdays) is **never** linked to a personal calendar.
  - A worker's personal availability calendar has to be built.
- **Notices:**
  - **No notification for each roster shift of your own staff.** They hear only when the roster is published or republished, by email and in the app (26, 27).
  - Reminders are for locums and people covering from outside.
- **History:** every calendar change is kept (29).

**GM-23-18, your description of today, checked:**
- **Monthly calendar:** the team calendar of events, notes and birthdays exists on web (`PharmacyCalendarPage.tsx`) and Expo (`roles/shared/calendar`). Birthdays are filtered by role.
- **Web roster:** it opens by week, with day, fortnight and month views (`calendarViews.tsx:7`). Omar sees the named team shifts.
- **Phone roster:** it shows his own week. It also lists open roster slots (`app/my-roster.tsx`).
- **Next** has no calendar or roster, and that's right: they're signed-in tasks.

**What's built:**
- **Leave:** approved leave blocks a roster shift (`roster/validation.py:71`). There's no "regular shift shown as leave" record.
- **Calendar access:** it's limited to the pharmacy (`team_calendar/views.py:67`). There's no working-day limit for locums.
- **Phone calendar:** Expo has a one-off "Add to calendar" button on next shifts (`app/next-shifts.tsx:135`). There's no two-way link and no personal availability calendar.
- **History:** roster actions are audited. Calendar events and work notes have no full change history.
- **Not built:** the daily overview, the 6-month limit on repeating posts, and a "needs cover" state.

**Clash:** your 26 and 27 reverse my decision 40 (reminders for roster shifts too). Decision 51 replaces it.

### V. Web, Next and Expo working the same (GM-25)
**What your answers add up to:**
- **Same everywhere:**
  - All three shift boards work the same way, using the best current behaviour (Q03).
  - Common rules apply to all work tasks, but your more specific earlier answers win (Q04).
  - Each role gets the same tasks (Q06), and visitors get the same boards and steps (Q08).
- **Explorers:** Zoe sees no shifts in her learning hub; she gets the public learning area for now (Q05).
- **Phone:**
  - Saved shifts show offline, and actions are kept until reconnected (Q09).
  - Payment opens in the browser and comes back to the app (Q10, LAUNCH-01).
  - Phone users are guided between the website and the app (Q16).
- **Notices:** they go by email, web and app at once, and one read on any device counts everywhere (Q11).
- **Checks before launch:**
  - larger text (Q13);
  - clear recovery steps (Q14);
  - a readiness checklist for each app (Q17);
  - C08 to C11 fixed or dealt with (see below).
- **Keep as today:** the kiosk (Q12), the landing page, text and error choices (OD-20 to 22), and the menu, with darker text (OD-21).
- **Owners and group admins** see the shifts of their own pharmacies, and can still use the public area on Next (OD-18).

**What you asked:**
- **Q02, the recommendation explained:**
  - Next becomes the single home for public pages: the public shift board, the talent board, explore and organisation pages, the hubs and content, the legal pages, and the sign-in and register entry. The Vite web app stays as the signed-in dashboard.
  - Today Vite and Next each have their own copy of the public boards (`frontend_web/src/main.tsx:161`, `landing_next/app/(public)/shifts/public-board`). Shared links can land on either.
  - Your GM-24-Q24 already chose "make the newer site the public home". So Q02's "keep it" only means no redesign: the Vite copies redirect to Next. See decision 56.
- **Q05, every unfinished screen.** Listed in section 5 for you to decide one by one.
- **Q11:** yes. The server keeps one read state for each notice (`notifications/models.py:31`), so another device sees it on its next refresh. What's missing is live refresh on a screen that's already open (M14).
- **Q18, the check:**
  - A contract test for the public routes exists (`landing_next/lib/public-route-contract.test.mjs`), but nobody is named to keep the twins in line.
  - From now on, every milestone ends with the web, Next and Expo readiness checklist (Q17). The orchestrator owns it.
- **OD-19, older iPhones, explained:**
  - The app needs iOS 16.4 or later (`app.json:128`), which means an iPhone 8 or newer.
  - Supporting older phones would mean keeping an older Expo version alive alongside the new one. That's real cost and security risk for very few phones.
  - "Keep support" therefore means keep today's minimum. See decision 63.
- **C08 to C11, what each one means:**
  - **C08:** Expo's add-profile path might drop rate or bank fields. The fix is to offer and save only what's supported.
  - **C09:** screens that lead nowhere.
  - **C10:** "profile complete" isn't the same as "verified". Label each one correctly.
  - **C11:** the pharmacy's "auto-publish" setting promises something that approving a request doesn't do (`organizations/models.py:251`). Make the setting and the behaviour match, on web and Expo.

### W. Admin, privacy, security and release (GM-26)
**What your answers add up to:**
- **Support:** support tools go in the existing ChemistTasker admin area (Q37). Every admin action is kept permanently and shared on request (Q38).
- **Privacy:**
  - A page says who sees what, and anything shared by mistake gets fixed (Q39).
  - The same documents everywhere, with each agreement recorded (Q41).
- **Deleting an account (Q40):**
  - Offer a pause first, then ask the reason.
  - Tell Sara about her booked shifts. Her interests and offers close at once.
  - After a waiting period, her personal details are deleted.
- **Security:**
  - Secrets are stored safely and checked before launch (Q42).
  - No copies of ID are kept: Azure OCR checks the ID (Q42, ON-R01).
  - Security codes go by email. The app notice only tells Tom or Ali to check their email (Q44).
  - The three security candidates are checked before launch (Q45).
- **Release:**
  - Practise the full launch and recovery first (Q46).
  - You test on a real iPhone after the code and emulator checks (IOS).
  - You handle dependency updates (W02).
  - Keep today's resend protection and accept the three small risks (OD-23, OD-24).

**What's built:**
- **Admin area:** Django admin handles public-hub and marketplace reports, with resolve and hide (`public_hub/admin.py:60`, `marketplace/admin.py:34`). There's no support area for disputes, appeals or cases yet.
- **Deleting an account:** it's immediate today (`users/account_deletion.py:91`). There's no pause, no waiting period and no warning about booked shifts.
- **ID files (corrected 27 Nov):** the grill branch already deletes the ID files once the check result is recorded (`onboarding/services/gov_id.py:65-87`). It also has a purge for older copies (`purge_recorded_gov_id_files`, dry run by default). In `main` before the grill, the files stayed until the account was deleted. Still to check: what happens when a delete fails, the copies already stored in production, and how long the OCR provider keeps images.
- **Security codes:** the current kiosk-pairing and worker-code notices carry a link, not the code (`attendance/credentials.py:353,902`). The pairing email still needs checking.
- **Security candidates (Q45):** they're from the earlier audit:
  - B62: organisation roster checks;
  - B63: a native sign-in link that can be used on the web;
  - B65: a rate preview that skips the pharmacy check.
  - Each needs a current check and a test.
- **Release practice:** there's a staging migration and rollback procedure on paper, but no record of a rehearsal for this release.

### X. Mobile-only flows (GM-27)
**What your answers add up to:**
- **Keep as today:**
  - post recovery in Post Shift (Q01);
  - the reusable QR invite link, which is a generated link, not a direct invite (Q05);
  - the offline session and draft protections (OD-01, OD-02).
- **Offline:** saved shifts show offline for up to 14 days (Q02). The booking is checked live before Calendar or Maps opens (Q06).
- **Unlock:** face, fingerprint or PIN, with better wording on the offer screen (Q03, GM01-Q11).
- **After sign-in:** reopen the last work area the person can use (Q04).
- **Contacts:** online contacts are kept. Private invitations are cleared at sign-out and when they expire (Q07).

**What's built:**
- **Offline shifts:** Expo saves confirmed shifts and warns when the copy is old (`app/next-shifts.tsx:138`). But:
  - nothing makes the copy expire after 14 days;
  - Calendar and Maps open straight from the saved copy (`:135`).
- **Sign-out:** it clears the saved shifts (`utils/authSession.ts:299`), but errors are swallowed.
- **Private invitations:** they sit in secure storage, and nothing clears them at sign-out or expiry (`features/share/savedContacts.ts`).
- **App lock:** it uses the phone's own face, fingerprint or passcode (`components/security/AppLockGate.tsx`). The offer wording and the protection across pop-up screens still need fixing (see `EXPO_AGENT_PLAYBOOK.md`).
- **Last work area:** organisation routing and a fresh sign-in can override the saved choice.


---

## 3. Every decision, in one list

These are the points where your answers clashed with each other, contradicted the code, or asked me to settle something. Each one has **my call**. Confirm it or change it. Tick them off as you go through them with the developer.

**Status:**
- **My call:** waiting for your word.
- **Replaced:** a later answer overrides it; the replacement is named.
- **Settled by you:** your answers already decided it; it's listed so nothing gets lost.

### Booking, payment and names (M1)
| # | Decision | Status |
|---|---|---|
| 1 | **Changes after confirmation.** Nobody changes a confirmed booking alone. Pay, site and time zone stay as agreed. A change to times, breaks or notes is proposed in the app, the revised pay is shown, and the other side accepts or declines. It's saved as a new version, and the original stands until it's accepted. A change of date or role needs a new post. | Confirmed by you, 29 Nov |
| 9 | **First payment wins, for each shift date.** The winner is the payment the server records first. The order in which the provider says "complete" doesn't decide it. A charge that loses is refunded automatically, and both sides are told. **Some dates from a multi-day offer:** Tom may book only some of the dates a worker accepted, but only after **the worker agrees to the reduced dates**; until she does, nothing is charged. Dates he doesn't book stay open. The final assignment keeps one winner per date and the server-side check against the worker's overlapping shifts. | Confirmed by you, 29 Nov (ask the worker first) |
| 10 | **A confirmed registration problem on a booked shift.** A missing document, a pending check or an unreadable register never cancels a booking. A **confirmed** suspension or cancelled registration **cancels her future posted bookings at once**. Tom is told straight away and offered an urgent repost with no extra fee, and support contacts Sara. An expired registration blocks new applications, and support reviews her existing bookings. | Confirmed by you, 29 Nov (option B) |
| 13 | **Trial.** 2 months, with **10 shift-days in total** and no weekly or monthly cap; each day booked counts as one. A shift posted during the trial can be confirmed for free until it starts, even after the trial has ended, as long as trial days are left. After the trial ends, its date can't be changed: a new post is needed, and that one isn't covered by the trial. A trial confirmation waives the ChemistTasker fee, and the worker is still owed the agreed pay. | Confirmed by you, 29 Nov |
| 20 | **Your own staff on your anonymous public post** get the full credential check, like anyone else (open call #19). | My call |
| 70 | **Own staff booked through your public post.** Public eligibility checks and manager booking still apply. The advertised outside rate is hidden from the staff member and their agreed rate applies. No ChemistTasker fee, and no trial day used. | Confirmed by you, 29 Nov |
| 22 | **Who learns whose name, and when.** Tom sees the worker's name at the step before payment or trial confirmation. The worker sees the pharmacy's name and address once she's booked. | My call |
| 37 | **The pharmacy's name is revealed only when she's booked** (paid, or confirmed in the trial). The grill branch already does this. M1 must keep it when it removes the single hold. Every notice, email and push follows the same rule. The worker's name reaches Tom at his offer or the step before payment (decision 22). The exact step for a job-board application and for a talent-card offer is set in M1's change list. | Built on the grill branch; M1 keeps it |

### Sign-in and accounts (M2)
| # | Decision | Status |
|---|---|---|
| 21 | **Two-factor stays off** until web, Next and Expo all have the code screens. The setup API is live today, so the server must refuse new sign-ups to two-factor until then. | My call |
| 58 | **Phone unlock:** face, fingerprint, or the phone's own passcode as the PIN option. No separate app PIN, because it would be weaker and is one more thing to forget. The offer screen wording gets fixed (GM27-Q03, GM01-Q11). | My call |
| 68 | **Phone numbers (GM01-Q18).** Omar keeps his old number until he confirms the new Australian one. An overseas worker with no Australian number shows photo ID, which is built for Explorers. Overseas numbers checked by WhatsApp come after launch, together with WhatsApp two-factor. | My call |

### Pharmacies, chains, memberships and onboarding (M4)
| # | Decision | Status |
|---|---|---|
| 6 | **Public posting:** Tom posts publicly once the ABN is confirmed. A named reviewer checks afterwards and tells Tom. Only a failed check pauses public posting. | My call |
| 16 | **Persona switch both ways.** The same membership can carry a worker role and the admin flag, whichever came first. The switcher shows both. | My call |
| 17 | **Chains and regions.** Each pharmacy belongs to **one owner chain** and at most one organisation. **Regions become a separate, custom level** inside an organisation: the region manager defines which pharmacies are in her region, as she prefers (Grace manages only her region, Q-06). The database stays as it is; screens and rules allow one owner chain. *My reading:* a region can also be an audience and escalation step between the owner chain and the whole organisation. This replaces your earlier "defer regions" (GM-04-Q02). It's in M4 (defining regions) and M5 (the escalation step). | Confirmed 29 Nov; **my reading of the region step needs your yes** |
| 18 | **Proprietor pharmacist.** If someone else sets up the pharmacy, they name the proprietor pharmacist, who gets an AHPRA check and an SMS to confirm. The pharmacy email and phone become required. | My call |
| 19 | **The group warning instead of a block** (GM02-Q21) applies only to a genuine, current group relationship (built), and only to conditions you accept as warnings: a missing document, a pending check or an unreadable register. A **confirmed** suspension or cancelled registration blocks pharmacist work for every audience, the group included (see 10). This reopens my earlier "settled". | My call |
| 60 | **ID documents are deleted as soon as the check gives a result.** This is built on the grill branch. Still to do: handle a delete that fails, purge the old stored copies (after a backup, and with your word, because it's production data), and confirm how long the OCR provider keeps images. Other documents are kept 7 years; that record is separate work in M4. | Built; M4 finishes |

### Posting, audience and matching (M5)
| # | Decision | Status |
|---|---|---|
| 5 | **Escalation continues until the shift is confirmed** (paid or trial-confirmed). Today automatic escalation skips any shift that has interest (`shifts/escalation.py:90`), so one application stops the widening. M5 changes that. Each newly opened group is told; group broadcast stays off; opt-in availability alerts carry on. | My call |
| 15 | **The $50/hr floor** is a ChemistTasker minimum for locum pharmacists. If the award gives a higher minimum for that classification and time band, the higher figure applies. Other casual roles use the award minimum for their column. Full and part time stay as they are. | My call |
| 32 | **Share links:** public shifts share freely. Audience-limited links need sign-in plus the audience check, and they close with the shift. Fix the broken sitemap links. | My call |
| 55 | **Repeating posts** run up to 6 months. A past shift can be copied, or its pattern repeated (GM-23-13 to 15). | Settled by you |
| 64 | **Owners and group admins** see their own pharmacies' shifts in their workspace. The public board on Next stays open to them, but seeing a shift there gives no right to manage it (OD-18). | My call |

### Money: fees, invoices, subscriptions and cancellations (M6, M8)
| # | Decision | Status |
|---|---|---|
| 2 | **Reliability warning.** It starts at 3 counted incidents within 6 months, and comes off after **6 months** with no new incident. | Confirmed by you, 29 Nov |
| 3 | **When the pharmacy cancels,** ChemistTasker keeps its fee; support can give a credit case by case. **When the worker cancels,** Tom gets a refund, or the shift is reposted as urgent, and the fee is kept only if a replacement works. | My call |
| 4 | **Invoice reminders:** an automatic one 4 days after sending, and Sara can send her own with a note at any time. | My call |
| 8 | **Reliability counts public bookings only**, as your GM-04-Q11 says. *Corrected 27 Nov:* my earlier call counted every posted tier. It goes by **how the booking was made**: a favourite who books through a public post counts. The booking's source is saved when it's confirmed (`shifts/engagement.py`), so later membership changes don't rewrite it. Every support case is recorded, even when it counts as no incident. | My call |
| 14 | **Fee per day:** **$30** for 1 day, **$50** for 2, and **$20** for each extra day, per booking (one worker on one post). Two workers on different days pay as two bookings. | Confirmed by you, 29 Nov (option A) |

### Ratings, talent and availability (M7, M12)
| # | Decision | Status |
|---|---|---|
| 7 | **Ratings** appear only after the first completed posted shift between a pair. Later shifts only ask "would you work with them again?". | My call |
| 23 | **Every talent post is anonymous** at launch, to everyone except its author. Named posts come back later as a paid feature. | My call |
| 24, narrowed by 41 | **Contact details** (phone numbers, emails, links) are detected and masked in talent posts, shift cards and descriptions, and application and offer notes, with a gentle warning to the writer. Emails come out of every chat and chat search. Exception: an Explorer may share her CV and contact details with a pharmacy she's connected with. | My call |
| 25 | **Two expiry clocks.** A talent post lasts 30 days, with a reminder and a one-tap renew. An undated availability is confirmed at 2 months, and removed 7 days after no reply. | My call |
| 34 | **Booking from the talent board:** the owner, plus admins and managers with roster rights, checked on the server. | My call |

### Leave, roster, cover and calendars (M10, M11, M16)
| # | Decision | Status |
|---|---|---|
| 26 | **Leave balances** come only with ChemistTasker payroll, after launch. | My call |
| 27, refined by 52 | **Leave clashes.** Approved leave blocks *new* assignments. Pending leave and clashing requests get a warning. | My call |
| 52 | **Leave on the roster.** When Tom approves leave, he chooses what happens to Omar's shifts on those days (GM-06-Q06). They stay on the roster, marked with the leave type, for timesheets and payroll, and Tom can open them for cover. | My call |
| 28 | **Roster publish notice:** "your roster is published", with no acknowledgement step. | My call |
| 29 | **Cover and swap deadline.** On the day, a request still goes through with a "contact your manager" banner. Requests close 24 hours after the shift ends. | My call |
| 30 | **R06 paid cover.** A roster gap filled from outside the team uses that tier's posted path: open until paid, the tier's fee, or trial confirmation. Your own staff covering it stays an internal swap with no fee. | Settled by you |
| 53 | **Calendar access.** A booked locum sees the pharmacy's communication calendar only on the dates she works there, enforced on the server and with no birthdays. Owners and managers get a daily overview. Every calendar change is kept. | My call |
| 54 | **Personal calendar link, both ways, at launch.** Out: a worker's own shifts (booked and rostered) appear in her phone calendar on Android and iOS and update by themselves. In: busy times from her phone calendar come in as "unavailable" blocks in her availability, if she turns that on. The pharmacy's communication calendar is never linked. | Confirmed by you, 29 Nov (both at launch) |
| 69 | **Draft roster staff (GM-07-W03).** A draft is private and Tom can change it freely (GM-07-Q01). So deleting a draft shift removes its draft assignments only, never the person's membership. | My call |

### Notices, chat and hubs (M14, M15)
| # | Decision | Status |
|---|---|---|
| 35 | **The booking chat** closes **7 days** after the last booked shift, and stays as read-only history. | Confirmed by you, 29 Nov |
| 36 | **Who can chat:** your own team and favourites at any time. Anyone else only once a booking is paid or trial-confirmed. Applying or an offer never opens a chat. | My call |
| 38 | **Notices that can't be switched off** go by app and email: money changes, restrictions and account actions, security, and bookings confirmed or cancelled. Everything else, each person chooses app, email or both. Tag emails can be switched off. | My call |
| 39 | **One alerts inbox** on web, Next and Expo, with important notices on top and "see all". Chat gets its own badge and screen. | My call |
| 40 | Reminders for roster shifts too. | **Replaced by 51** |
| 51 | **Reminders.** 24 hours and 2 hours before, only for posted shifts booked by someone from outside the team: favourites, group cover and public locums. Your own staff get no notice for each shift, only "roster published" or "roster updated" (email and app) for the shifts that changed (GM-23-26/27). A shift change replaces its reminders. Today's single 12-hour email goes. | My call |
| 42 | **Virus check:** a scanner on the server (for example ClamAV). Each upload is held until it's scanned. It goes on staging first. | My call |
| 43 | **Full emoji** in chat, and any emoji as a reaction. | Settled by you |
| 44 | **Removed and suspended members.** A removed member loses the pharmacy's chats. A suspended registration doesn't touch team chat. | My call |
| 45 | **Three Expo chat fixes** before launch. On the phone, the public hub opens in the browser. | Settled by you |
| 62 | **Security codes** go by email only. The app notice just says "check your email". | Settled by you (GM26-Q44) |
| 65 | **Read on one device means read everywhere.** Open screens refresh straight away. | Settled by you (GM25-Q11) |

### Attendance (M3)
| # | Decision | Status |
|---|---|---|
| 11 | **PIN lock** changes from 15 to 5 minutes. | Settled by you |
| 12 | **Offline kiosk:** keep the limit already built on how long it can stay offline, for security. Show the warning. | My call |

### Explorers, public site and accounts (M13)
| # | Decision | Status |
|---|---|---|
| 31 | **Explorer upgrade:** the direct staff invite starts it, and both sides are told. Explorers still can't be admins. | My call |
| 33 | **Existing Explorer admin rows** are ended in the release, after a backup and the production count. They change only on your word at deploy time. | My call |
| 56 | **Next is the public home** for public boards, explore and organisations, hubs, legal pages and the sign-in entry. Vite stays the signed-in dashboard; its public copies redirect to Next. All three boards behave the same. | My call |
| 59 | **Deleting an account.** Pause is offered first; then she gives a reason. Her booked shifts must be cancelled under the normal rules first, and interests and offers close at once. After a **30-day** waiting period, her personal details are deleted. Invoices and the records the law needs are kept for 7 years. | Confirmed by you, 29 Nov |
| 67 | **Availability on Next (GM-19-Q13):** not at launch. Availability is a signed-in task in Vite and Expo, and Next links to it. | My call |

### Marketplace (M9)
| # | Decision | Status |
|---|---|---|
| 46 | **Launch scope.** The goods marketplace runs on Next and Expo, and Vite links to Next. Everyone can list unscheduled, general-sale stock (what you called "S1": vitamins, skincare, first aid) and everyday items. **S2 is pharmacy to pharmacy only:** a verified pharmacy account sells, and only another verified pharmacy buys. Turn on listings, chat contact, commitments, escalation and catalogue lookup. Turn off ethical access applications, and hide Expo's ethical entry. Before S2 is switched on, check the state rules on supplying S2 between pharmacies. | Confirmed by you, 29 Nov (A, A) |
| 47 | **GM21-Q15 (private trades between verified pharmacies)** is the rule for the future ethical marketplace, not for launch. W01's "no ethical yet" wins. | My call |
| 48 | **Publish at once.** The automatic prohibited-items check at submit stays. The human pre-review goes. Reports go to the ChemistTasker admin area, which removes items. Product suggestions wait for admin approval. | My call |
| 49 | **Who sees a listing.** A public listing shows to everyone, with the seller hidden until a chat starts (as today). A group listing's public preview hides the seller, and only checked members of that group can contact or buy. Today the public list ignores the audience, so this needs a fix. | My call |
| 50 | **Prices and updates.** The price can change until a deal is accepted. No GST and no ChemistTasker fee on trades. Changed terms are emailed to everyone who accepted. Every update goes by app and email, through M14. | Settled by you |

### Phones, parity and release (M17, M18)
| # | Decision | Status |
|---|---|---|
| 57 | **Offline.** Saved shifts show for up to 14 days and are cleared at sign-out. Only safe actions queue while offline: notes, availability edits and the clock-in location stamp. Applying, offers, payment and booking need a live connection, because "first payment wins" can't be decided offline. Calendar and Maps re-check the booking before they open. | My call |
| 61 | **Support area.** Disputes, appeals, reports and support cases all go to the existing ChemistTasker admin area. Every admin action is recorded permanently and shared on request. | Settled by you (GM26-Q37/38, GM15-23) |
| 63 | **Older iPhones:** keep today's minimum, iOS 16.4 (iPhone 8 or newer). | My call |
| 66 | **Readiness checklist.** Every milestone ends with the same checklist for web, Next and Expo: same tasks, larger text, recovery steps, and the phone-to-web handoff. The orchestrator owns it (GM25-Q17/Q18). | My call |

**From the earlier open calls:** #5, #6, #9 to #11, #13 to #15 and #17 match your answers. #2 to #4, #7, #8, #16 and #18 aren't touched by them.

---

## 4. Milestones

### How each milestone runs
The details are in the developer handover, section 3. In short:
1. **Before it starts,** you confirm its change list.
2. **Codex writes the code,** and I review every diff myself.
3. **Screens change on web, Next and Expo together.** agy checks the visuals.
4. **The full gate runs,** and we confirm the result together.
5. **It merges into the integration branch.** Nothing goes to `main` without your word.

### Waves
Milestones in the same wave touch different files, so they can run side by side. In practice that means **2 or 3 at once**: two Codex accounts, one run per session at a time, plus the second Claude account for orchestrating sessions.

| Wave | Milestones | Starts when |
|---|---|---|
| **1: first slots** | **M1** booking and payment, the **M14** delivery and inbox foundation, **M3** attendance basics | Once you confirm section 3, and once M1 and M14 agree the "booked" event that M1 sends and M14 delivers. If M1's money decisions (9, 13, 14) take longer, M3 takes its slot. |
| **1b: independent** | **M2** sign-in, **M4** pharmacy and membership, **M10** employment and leave, **M9** goods catalogue | Two at a time. M2 owns the shared sign-in and settings files; M10 owns roster validation while it runs. M9 starts once you confirm its scope (decision 46). |
| **2: after booking settles** | **M5**, **M6**, **M11**, **M15**, **M18**, and **M7 then M12** | M1 has landed. M14's reminders use M1's "booked" event. M11 needs M10, and its R06 outside cover needs M1 and M5. M15's booking chat uses the same event. M18 needs M2 (sign-out cleanup) and M1 (the booking check). |
| **3: cross-area** | **M8**, **M13**, **M16** | M8 needs M5 and M6, and it brings the minimum support case workflow forward. M4's "remove a member with a paid booking" finishes once M8's cancellation service exists. M7's reliability display needs M8's incident data. M13 needs M4 and M5. M16 needs M11, M1 and the availability work. |
| **Last** | **M17** release readiness | Every launch milestone has landed. It's the integrated rehearsal and sign-off. |

**Who owns what:** booking (M1) owns the "booked" event; notifications (M14) own delivery; each area owns the decisions that create its own events. Every milestone has two approval points: its change list before it starts (role journeys, Vite, Next and Expo screens, API and migration effects, notices, acceptance cases), and the evidence after it finishes, before it's merged in.

**Phone checks:** a phone-sized browser screenshot only proves the web layout. Expo changes also need Expo captures and native checks: navigation, permissions, keyboard, accessibility, app lock and the payment return. Expo work uses the Expo native skills on top of ponytail, impeccable and ui-ux-pro-max.

### What each milestone changes
"Kinds" says which of the section 1 kinds a milestone covers, so they don't get mixed up.

**M1 Open until paid** (wave 1, largest; Codex sol). Kinds: posted shifts, all outside tiers.
- **Booking:**
  - Applying, an offer or an acceptance never closes a posted shift. The first paid booking, or trial confirmation, wins; the others are told it's filled.
  - Losing payments are refunded automatically. Multi-day offers are checked in full (decision 9).
  - A declined or expired offer keeps the shift open and tells Tom.
- **Trial and requirements:**
  - The trial caps (2 a week, 6 a month, 10 in total) and its confirmation step (decision 13).
  - Requirement requests (ID, cover, vaccination) must be done before the final step.
- **Names:** the reveal step: the worker's name before payment, the pharmacy's name once booked (decisions 22, 37). Own staff on public posts get the full check (20). The AHPRA rule (10).
- **Payment:** booking from a talent post by reference. The pay link opens the browser and comes back to the app (LAUNCH-01). Pills payments stay in the app.
- **Files:** `shifts/offers, assignment, finalize, payment_deadlines, pharmacy_visibility`, `billing/checkout_reservations, shift_payments, tasks`; offer, active-shift and checkout screens on web, Next and Expo.

**M2 Sign-in and phone security** (wave 1). Kinds: all accounts.
- **Two-factor:**
  - Code screens on web, Next and Expo: email and authenticator now, WhatsApp later.
  - Backup codes, and trusting a device for 30 days. Two-factor stays off until all three apps have the screens (decision 21).
- **Sign-in:**
  - A captcha after 3 wrong passwords. After 5, an email code or a 1-hour wait.
  - The 2-hour session when "keep me signed in" is unticked.
  - A list of signed-in devices, with sign-out everywhere.
  - A gate on the pharmacist hub until AHPRA is checked.
- **Phone:** unlock wording and options (58), the last work area (GM27-Q04), and phone-number changes (68).
- **Records:** one versioned set of terms, with each agreement recorded (GM26-Q41).
- **Email correction:** carried through the sign-up screens; the old address loses any claim once corrected (GM01-Q03).
- **Profile fixes:** C08 and C10.
- **Files:** `users/`, auth and profile screens.

**M3 Attendance and timesheets** (wave 1). Kinds: own staff (timesheets and payroll); locums (optional location stamp).
- **Clocking:**
  - The optional phone clock-in by location (Expo).
  - Differences of more than 15 minutes are flagged.
  - A note at clock-out.
- **Corrections:**
  - "Set as rostered" for each wrong entry.
  - Workers can challenge a correction.
  - Break length, and whether the break is paid.
  - A warning when there's no clock-out.
- **PIN and kiosk:** PIN rules (5 tries, then a 5-minute lock), and the offline warning (11, 12).
- **Exports and history:** the payroll spreadsheet export. Each person sees their own history.
- **Codes and security:** kiosk and security codes go by email only (62). Security candidate B63.
- **Files:** `attendance/`, `workforce/timesheet_*`, kiosk and timesheet screens.

**M4 Memberships, pharmacy setup and onboarding records** (wave 1). Kinds: own staff, admins, Explorers; direct invite versus generated link.
- **Invites:** an expired direct invite can still be used to apply to join.
- **Admins:** group admins invite, and chief admins appoint.
- **Removing a member:** confirmed bookings must be sorted out first.
- **Decisions:** 6, 16, 17, 18 and 19, plus the group-membership check.
- **Pharmacy setup:** the setup reminder visible on Expo too, and the hints while onboarding.
- **ID files:** finish the deletion that is already built: failed deletes, purging old copies (backup and your word first), and the OCR provider's retention (60). A separate 7-year record for other documents.
- **Security:** candidate B62.
- **Files:** `memberships/`, `organizations/`, `onboarding/`, pharmacy and membership screens.

**M10 Employment and leave** (wave 1). Kinds: own staff, internal roster only.
- Seven employment types, with pay rules.
- Expiring terms remind Tom and stop rosters.
- A contracted-hours difference warning, only with ChemistTasker payroll.
- At leave approval, Tom chooses what happens to the shifts (52).
- Leave notices and clash warnings (27).
- Balances wait until after launch (26).
- **Files:** `workforce/employment_engagement_service, leave_service`, leave and terms screens.

**M14 Notifications** (wave 1). Kinds: everyone; it carries every other milestone's notices.
- **The list:** one agreed list of notices. The must-send list (38). A choice of app, email or both for everything else.
- **Delivery:** a delivery log with no repeats and with retries. Read state shared everywhere, with live refresh (65).
- **Inbox:** the alerts inbox and the alerts page on web, Next and Expo. Chat comes out of Expo's alerts (39).
- **Reminders:** 24 hours and 2 hours, outside bookings only, and replaced when the shift changes (51).
- **Roster notices:** publish and update notices for own staff (28, 51).
- **Files:** `notifications/`, `users/task_dispatch.py`, the reminder task in `shifts/tasks.py`, notification screens.
- Other milestones only *call* it.

**M5 Posting and audience** (wave 2, after M1). Kinds: posted shifts.
- **Posting:**
  - Minimum pay and date checks (15).
  - The pharmacy's local time.
  - Private drafts.
  - Changes notify interested workers.
  - Repeating posts up to 6 months, and repeating a past shift (55).
- **Audience:**
  - Escalation, automatic and manual, continues until the shift is confirmed, even when there is interest (5).
  - Emails when a shift goes public.
  - A filter for shifts starting within 24 hours.
  - An email to Tom 48 hours before an unfilled shift.
  - Availability matching that skips booked workers and includes escalated shifts.
- **Sharing:** share links and the sitemap (32).
- **Owner and group-admin scope:** owners and group admins see their pharmacies' shifts (64). Security candidate B65. The auto-publish setting (C11).
- **Files:** `shifts/escalation, announcements`, posting wizards, `core/sitemap`.

**M6 Fees, invoices and subscriptions** (wave 2, after M1). Kinds: invoices only, not timesheets.
- **Prices:** the per-day price (14). The full cost shown before posting.
- **Invoices:**
  - The ChemistTasker GST tax invoice.
  - Invoice reminders (4).
  - The organisation invoice menu.
  - Cancellation pay as a labelled invoice line, with no super.
- **Subscriptions:** seats bought on the website; grace periods of 7 days, with warnings; Pills held and returned.
- **Files:** `billing/` (not checkout), `worker_finance/`, finance screens.

**M7 Ratings and reliability display** (wave 2). Kinds: posted tiers only.
- Ratings for first-time pairs (7).
- "Would you work with them again?" counts.
- Reliability details, such as shifts done.
- A private block.
- **Files:** `ratings/`, part of `talent/`.

**M12 Talent board and availability** (wave 2, after M7). Kinds: favourite and public locums, and Explorers posting for themselves.
- **Talent posts:**
  - Anonymous posts (23).
  - Masking contact details (24, 41).
  - One live post per person, with the 30-day clock (25).
  - Booking rights (34).
  - Distance and pay filters.
  - The heart saves a post privately.
  - "No reviews yet".
  - Filters and paging on the server.
- **Availability:**
  - Blocked dates.
  - The 2-month confirmation.
  - Past dates are blocked.
  - Unavailable blocks for own staff (GM-19-Q11).
- **Files:** `talent/`, `shared-core/domains/talent`, talent and availability screens.

**M11 Roster, cover and calendars** (wave 2, after M10). Kinds: own staff, internal roster; plus booked locums for calendar access.
- **Roster:**
  - Draft versus published.
  - Notices on republish.
  - The cover and swap deadline (29).
  - R06 paid cover through the posted path (30).
  - Draft staff (69).
- **Leave and labels:** leave labels (52), and clear labels for roster versus posted shifts.
- **Calendar:**
  - Working-day calendar access for locums (53).
  - The daily overview.
  - A history of every calendar change.
- **Files:** `workforce/roster/*`, `team_calendar/`, roster and calendar screens.

**M15 Chat and hubs** (wave 2, after M1). Kinds: own team and favourites at any time; everyone else only after a booking.
- **Who can chat:** the booking channel opens at payment and closes 7 days after the last shift (35, 36).
- **Groups:** only owners and admins start groups.
- **Moderation:**
  - report, block and mute, with set durations;
  - admins remove messages.
- **Messages and files:** emails hidden (41); the virus check (42); full emoji (43); removed members (44).
- **Hubs:** posters are checked in the wider hubs only.
- **The three Expo chat fixes** (45). These can go first as a small separate piece.
- **Files:** `chat/`, `users/presentation.py`, `pharmacy_hub/`, chat and hub screens.

**M18 Phone-only fixes** (wave 2, after M2). Kinds: workers on Expo.
- Saved shifts expire after 14 days and are reliably cleared at sign-out.
- Calendar and Maps re-check the booking first.
- Private invitations are cleared at sign-out and on expiry.
- The offline queue for safe actions only (57).
- **Files:** `frontend_mobile/app/next-shifts.tsx`, `features/nextShift`, `features/share`.

**M9 Marketplace** (any wave; it shares no files). Kinds: goods trading between members.
- Decisions 46 to 50.
- Switch settings and the ethical entry off.
- A public list that respects the audience.
- Publish at once, with reports.
- Price changes until acceptance.
- Relist and cancel.
- The receiving manager's decision.
- Product suggestions.
- Update notices through M14.
- The same actions on Next and Expo.
- **Files:** `marketplace/`, Next and Expo marketplace screens.

**M8 Cancellation, disputes and refunds** (wave 3, after M5 and M6). Kinds: posted shifts only.
- The fee bands and the lower fee at a cutoff.
- Mutual cancellation confirmed by both sides.
- Proof only if disputed.
- Incidents counted within 72 hours.
- Warnings (2, 8).
- 14 days to appeal, and 5 days for an answer.
- Refund or credit (3).
- Referring a colleague as a replacement.
- The minimum support case workflow, brought forward from M17: disputes and appeals are recorded as cases in the ChemistTasker admin area (61).
- **Files:** `shifts/cancellation.py`, a refund service in `billing/` (new; M1 owns `checkout_reservations` and `payment_events`, so M8 calls them), dispute screens.

**M13 Explorers, public site and accounts** (wave 3, after M4 and M5). Kinds: Explorers, visitors, all accounts for deletion.
- **Explorers:**
  - The Explorer upgrade by direct invite (31).
  - Ending Explorer admin rows (33).
  - Referee pages and notices in the app.
  - The learning hub without shifts (GM25-Q05).
  - "New to pharmacy" as a role choice.
  - Views counted once per post per day.
- **Public site:** Next as the public home (56).
- **Accounts:** account deletion with pause and a waiting period (59).
- **Files:** `users/api_account, account_deletion`, `onboarding/` (upgrade, referees), Next public routes, and the Explorer and account screens.

**M16 Personal calendar link** (wave 3, after M11). Kinds: workers' own shifts only.
- Shifts go out to the phone calendar, at launch.
- Busy times come in as availability blocks, at launch (54). M16 must land before M17.
- Never the communication calendar.

**M17 Release readiness** (last).
- **Support:** the support area in the ChemistTasker admin, and the permanent action record (61).
- **Privacy:** the "who sees what" page (GM26-Q39).
- **Security:**
  - Re-check the three security candidates.
  - Check secrets and configuration.
  - Collect the earlier security test as evidence (GM26-Q43).
- **Readiness checklist:** for each app (66).
- **Release practice:**
  - A launch and rollback rehearsal on staging.
  - Your real-iPhone test after the emulator checks.
  - Production reCAPTCHA keys (GM-26-W01, your action).
- **Owner checks:** ON-P03, the office checker and its Claude and Scrapling fallbacks, verified live.

---

## 5. What to discuss together, and what's still open

### Decide one by one: unfinished screens (GM25-Q05)
For each screen, choose keep, finish, hide or remove. The list comes from the area research and one extra find. It isn't proven to be complete; M17's readiness checklist catches anything else.

| # | Screen | Today |
|---|---|---|
| 1 | Generic hub placeholder (Expo) | A placeholder screen |
| 2 | Owner hub (Expo) | Now uses the shared hub screen |
| 3 | Pharmacist learning (Expo) | Fetches resources |
| 4 | Explorer shifts (Expo) | Opens the shared Shift Centre. Your Q05 says no shifts in her learning hub |
| 5 | Owner onboarding steps and review (Expo) | Partly built |
| 6 | Legacy owner "create shift" (Expo) | An older path next to Post Shift |
| 7 | Organisation create (web) | Exists but has no route |
| 8 | Pharmacist interests (Expo) | Shows "Coming soon" (`roles/pharmacist/interests.tsx:20`) |

My suggestion:
- Hide 1 and 8.
- Remove 6 (Post Shift replaces it) and 7 (organisations are set up by ChemistTasker).
- Keep 2 and 3.
- Change 4 so it shows the public learning area.
- Finish 5 in M4.

### Points you confirmed on 29 Nov
Decisions 1, 2, 10, 13, 14, 17, 35, 46, 54 and 59 are confirmed, as written in section 3. Still open from them: whether a region is also an escalation step (17).

### Things you said you'd like to discuss (my call is in section 3)
| Item | Where it's settled |
|---|---|
| Proprietor pharmacist and SMS (GM-03-Q07) | 18 |
| Chains and regions (GM-04-Q02) | 17. Grouping by wider region ("70 km north of Brisbane") comes later. |
| The $50 floor (GM-10-Q02) | 15 |
| Persona switch both ways (Q-11) | 16 |
| Multi-day offers (GM-13-W01) | 9 |
| Leave balances (GM-06-Q05) | 26 |
| Contact-detail detection, Airbnb-style (GM-18-Q03) | 24, 41 |
| Overseas numbers and WhatsApp (GM01-Q18) | 68 |
| Connecting payroll (GM-09-Q6) | After launch. The spreadsheet export is in M3. |

### Questions with no answer yet
- **Covered elsewhere:** most ids without an answer were asked again in another area, and you answered them there. For example, GM-23-01 to 12 are covered by GM-19 and GM-22, GM21-Q01 and GM25-Q01 by LAUNCH-01 and GM-21-W01, and GM-24-Q32 by GM25-C09. Nothing needs answering for these.
- **Owner actions:** GM-26-W01, the production reCAPTCHA keys. GM-26-W03 and W04, the node-forge patch and the minimatch exception; your W02 says you'll handle updates.
- **Deferred by you:** GM-23-W01, the simplified versus original planner.
- **Carried decisions** (D, E, F, P, R04 and NOPEN) were shown for confirmation. They stand as decided, except **D01, "acceptance reserves", which your answers reverse** ("open until paid", M1).
- **GM-07-W03 and GM-19-Q13:** my calls are decisions 69 and 67.
