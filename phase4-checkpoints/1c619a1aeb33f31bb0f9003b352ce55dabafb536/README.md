# First integrated Wave A delivery

Previous exact product source: `eb1b87a363e16001b387bda667ff3230021df1ff`.

New exact product source: `1c619a1aeb33f31bb0f9003b352ce55dabafb536`.

Expected tree: `78146ec76fea26cec114cecaa51ce73ce3eebca7`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

## Included and tested

| Lane | Source contribution | Verified scoped outcome |
|---|---|---|
| Web | 1ada4ed8 | Team Cover distinguishes no requests, lost access, failure and uncertain action. An unclear response needs a same-board read before another decision. Attendance stays on the linked managed pharmacy; an inverted range cannot be approved. |
| Expo | c6fa78fd | Issued invoice opens its exact manual payment-recording route. A lost reply checks the same invoice and remains unconfirmed; no record is replayed and this flow does not transfer money. |
| Public Next | cb2f796e | Login, OTP and password recovery keep an approved local return path. Rejected paths do not travel. Existing Job and Talent board designs are unchanged. |
| Windows kiosk renderer | 5e5cdc80 | Clock/break receipt differentiates local, queued, recovered and confirmed outcomes; asks staff to check ambiguous outcomes without another clock action. Scoped renderer only. |
| Design system | 67effe25 and 9bb38b7e | Inline recovery pilot limited to selected-period timesheet errors and filtered-empty states. Existing centered component variants and healthy controls matched their reference renders. |

## Verification

- Final integrated production Vite build and application TypeScript; 20 built Chromium cases for Team Cover, delegated and owner attendance review, adjacent roster/timesheet controls and the exact timesheet recovery pilot.
- 68 focused integrated Expo tests plus Expo TypeScript; 14 synthetic RNW controls on the owned-invoice payment route (matched 320 enlarged and 390 where relevant).
- Public Next production build and TypeScript; 7 synthetic Chromium cases and six matched mobile/desktop visual/axe pairs. Integrated Next source and test are identical to the reviewed lane.
- Kiosk TypeScript and 45 focused Node controls in the integrated slice; the independently built kiosk renderer ran 19 Chromium and 91 targeted Node checks on its unchanged inputs. Matched terminal and enlarged-text screenshots and scoped axe were checked.
- Design proof included nine built component controls with three default centered screenshots byte-identical. The opt-in does not propagate across other screen families.

No family or journey is fully signed off from this batch. No live payment, live attendance, staging, deployment or installed Windows/Expo result. A pre-existing adjacent timesheet concern is queued: hide previous-period summary counts when a new period read fails, and verify late responses cannot replace current scoped data. The released/source contract and service permissions were not changed on this batch.
