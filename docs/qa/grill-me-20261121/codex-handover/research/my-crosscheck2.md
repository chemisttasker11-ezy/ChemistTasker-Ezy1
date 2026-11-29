# Part 2 cross-check (orchestrator notes, before Codex reports a2/b2)

Part 2 file = all 204 part-1 answers unchanged + 58 new: GM-06 (8), GM-07 (9), R06, GM-18 (15), GM-19 (12), GM-24 (13).
Still unanswered after part 2: GM-19-Q13, GM-20, GM-21 (except W01), GM-22, GM-23, GM-25, GM-26, GM-27, a few stragglers (D/E/F/R04/ON/IOS). `remaining-after-p2.txt`.

## Clashes / clarifications
1. Identity reveal direction. GM-11-Q08 (pharmacy name to worker after payment confirmed) vs GM-18-Q01/Q02 ("reveal step changes to the step before payment"; C = when Sara accepts a firm offer). My call: the worker's identity reaches Tom when she accepts (he must see who he pays for); the pharmacy's name/address reaches the worker once payment or trial confirmation is done. Same as GM-12-Q09 (names to Tom at offer).
2. Contact details. GM-18-Q03/Q07 keep everyone in our channels, mask contact info in cards (Airbnb-style) vs GM-24-Q27 Explorer sends the pharmacy her resume and contact details. My call: masking covers shift cards, talent posts and pre-booking chat; an Explorer job connection (employment, after the pharmacy's direct invite) may share a resume and contact.
3. Expiry clocks. GM-18-OD-13 (talent post: one live post, repost/edit moves it up only after 30 days; dated post leaves at its last date; undated leaves after 30 days) vs GM-19-Q02/Q06 (undated availability: confirm after 2 months, deleted 7 days after no reply; casual/PT/FT posts hidden after 30 days without update, reminder + one-tap renew). My call: talent post = 30 days with a reminder and one-tap renew (renew moves it up; edit keeps first-published date); availability = 2 months confirm + 7 days.
4. Leave balances. GM-06-Q05 "track and enforce from launch, discuss the work first" vs GM-09-Q7 and GM-06-Q03 (payroll data only when ChemistTasker is the payroll gate). My call: balances only for pharmacies that turn payroll on (off by default, GM-03-Q11); others keep request-only leave shown on the roster as leave.
5. Cover/swap deadline GM-07-Q08 "same day, or 24 hrs after the shift": reading = requests open until the shift day; after that they can still be sent but show "contact your manager directly". Confirm.
6. R06 "if filled at a higher level, it should be paid": a roster gap opened as a vacancy and filled by a favourite locum / chain / public worker follows the posted path (open until paid). Need: does chain-tier cover pay a fee? (fees area, part 1 said per booking).
7. GM-18-Q13 owner believes names are hidden today. Area doc evidence: signed-in API list/retrieve/feed return real names (`ExplorerPostReadSerializer`); only signed-out public_feed masks. Screen may hide it but the API sends it. Fix = server masking.
8. GM-24-W01 production explorer admin rows: owner says all test accounts, just end them. That is a production data change: backup first, at deploy time, owner's word.

## Placement
- GM-06 leave + GM-07 roster + GM-19-Q11 staff unavailable blocks -> internal roster/workforce milestone (new M10 or merged into M3 attendance/timesheets? They share workforce/ roster files: likely M3 conflict).
- GM-18 talent + GM-24 explorers/public -> talent/public milestone; reveal rule touches M1 (offers/payment) files.
- GM-19 availability matching -> M5 (posting/audience) as planned.
