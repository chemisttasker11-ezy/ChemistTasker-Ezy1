# Availability review → Add dates fixture

Mounts the actual Expo pharmacist and Explorer availability route files and Shared Core transport in local Chromium. Native navigation, device services and external map assets are seamed; all synthetic reads are account-scoped, and unexpected requests or writes fail the check.

Run `CT_CHROMIUM_PATH=/path/to/chromium node frontend_mobile/scripts/fixtures/availability-review-route/check.mjs` with the mobile, Shared Core and Web E2E dependencies installed. Optionally set `CT_AVAILABILITY_REVIEW_EVIDENCE` for PNGs. Use the same harness on the pre-change source with `--baseline` to reproduce the confirmed-empty dead end and compare normal healthy renders.

Set `CT_AVAILABILITY_REVIEW_ROLE=otherstaff` to run the exact Other Staff availability wrapper with verified empty, review-only retry and healthy availability fixtures. At compact width the empty state takes keyboard users directly to the existing Add dates controls. The failed read retries only the review endpoint; no availability is confirmed, saved or changed.
