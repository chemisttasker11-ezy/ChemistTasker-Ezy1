# Phase 4 W62 — approved leave and prepared cover → individual republish → eligible worker

**PASS** for one connected J06 Chromium workflow. Product `ed0f9e05124f560505f3b5e0c0987b73697e14dd`, tree `5a12b4f0ae6786180dadce2e0b059297be260d49`, same production Vite build as W59–61. No source changes. Fixture starts with already-approved leave and already-prepared, unpublished cover; those prior mutations were not performed or credited here.

1. Owner (1440/dark) opens the approved leave list at `/dashboard/workforce/leave?pharmacy_id=101`. The case links to the actual `Review in roster` page for that site. In the week beginning 30 Nov 2026 the owner keyboard-opens the retained assignment. Current review shows **Unpublished · hidden from workers** and Fri 4 Dec 09:00–13:00 Sydney time, with browser set to Brisbane. No navigation attempted any mutation. The approved-leave card itself calls the vacancy “Cover open”; the roster explicitly distinguishes private preparation from worker-visible publication.
2. Owner selects **No notification** for the optional roster-change notice, then explicitly republishes only slot 77. Exactly one fixture `POST /api/v1/attendance/roster/shift/republish/` payload `{"slot_id":77,"notify":"none"}`. While the response is held, repeated Enter causes no duplicate. There is no second approval, cover open, booking, application, award, or fee operation.
3. Eligible favourite locum (390/light, site 101) is denied the exact existing announcement-style target `/dashboard/pharmacist/shifts/99` before and while the synthetic publication is unresolved; no private pharmacy, detail or Apply action is shown during that phase. Once committed, the same URL returns the single original Fri 4 Dec 09:00–13:00 opportunity and the Community board shows it under the same site. The leave worker’s name and leave details are not present in the opportunity projection; the cover is **open**, not booked.
4. Unrelated locum (390/light, site 144) sees only their own Brisbane Community record. After the site-101 republish, the same copied exact detail still returns unavailable, no Sydney private record or Apply action, and browser Back returns to the same site-144 Community board.


Raw synthetic screens and request receipts are not in the backup. Local fixture only; this tests who sees the released shift, not live delivery or server policy under real accounts.

[Exact product source](checkpoint-224.md) · [Final acceptance decision](PHASE4_FINAL_DECISION_BRIEF.md).
