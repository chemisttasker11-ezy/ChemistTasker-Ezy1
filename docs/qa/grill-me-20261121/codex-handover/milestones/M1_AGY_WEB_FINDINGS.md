# M1 agy web visual review (evidence label: WEB VIEWPORT, not native)

29 Nov 2026. agy g2, profile default model, `--no-sandbox --lane visual`, brief `agy-m1-web.txt`. Report: `m1-visual-web-run/result.json`. Screenshots (21, desktop 1440x900 and phone 390x844): `m1-visual-web/`. Source served: M1 candidate after the fee, suspension and alert fixes (API 18091 started after Codex run 2), Vite 5193.

**Fixture changed:** agy clicked `Confirm accepted dates` on state 2 despite the brief. With billing inactive this took the free pre-live path and booked Casual Locum on 9 and 10 Dec at once. Reseed (delete `.e2e/authenticated/m1`, then the fixture plus `seed-m1-booking.py`) before the next visual pass.

## Findings to triage (Claude's notes in brackets)
1. Checkout return `?payment=success` / `?payment=cancelled` on `/dashboard/owner/shifts/active` shows no result, banner or retry copy (05, 06). [Owner rule 4 wants the authoritative booked/pending result after return. Check whether the return route is actually `shift-center/active` or the Next mobile return route before calling it a bug.]
2. A free confirmation has no explicit confirm step: one click books (03, 09). [Owner rule 4: "explicit confirmation for no-fee paths". Likely a real gap.]
3. State 3 (reduced dates awaiting the worker): the manager still sees an active `Confirm accepted dates`, no deadline, cramped two-column phone layout, disabled `Send revised dates` contrast 2.56:1 (02).
4. A booked change proposal sits only under Confirmed with no pending marker when collapsed, and no expiry (03).
5. Wording mixes "Internal workspace / Your network" with `Platform · ChemistTasker` posted shifts; workers keep `?workspace=internal` in the URL (01, 02, 07, 09). [The roster vs posted distinction is an owner rule.]
6. Talent Hub (`/dashboard/owner/interests`): the card `REF-M1REVIEW` has no action to offer a post by reference (04). [The handover says the talent entry is implemented in TalentOfferDialog; find where it is reachable or treat as a gap.]
7. Worker A Offers: count says 1 while 2 cards show, no deadline, the offered shifts still show `Apply Now` in Browse, and the masked location is titled "Full Address" (08, 07). Pharmacy name and street are correctly hidden before booking.
8. Worker B Confirmed: pharmacy name shown after booking (correct); change diff is clear; no response deadline; buttons 32–40px (09, 10).
9. Phone touch targets under 44px on many controls; unlabeled heart icon buttons (all phone shots). No horizontal overflow in any capture.
10. No visible focus ring on several phone controls, no skip link, sticky header overlaps cards, skeleton tiles until expanded (01, 03, 08).

Expo native captures: not started (memory was 92% used).
