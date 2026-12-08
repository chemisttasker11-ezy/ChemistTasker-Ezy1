# Phase 4 W212: connect Expo invoice-review alerts to the matching issued invoice

Source `06f1e16d2efd1684cc925c4d4dd5e0d273412031`, tree `91931aa633914fd3dea4fd86f07282c0bfba22dc`, based on `459dd3e3a3c7e2379dce71c4cd483e872242810c` (tree `372ad6c86294ba653e537e4177bd5c5869681f93`). Patch replay matched the product tree.

The local Expo inbox and notification-response harnesses reproduced three failures before the fix: worker invoice review alerts did not initiate authenticated lookup. Now the known correction and approval notices use a verified own-account alert receipt and the worker’s active role to open the authorised issued-invoice workspace. The privacy-redacted response never chooses the invoice. Controls deny inaccessible, wrong-family, wrong-ID, absent or conflicting invoice references, malformed destinations and stale sessions. The workspace test verifies that after its authorised list arrives, the matching invoice opens and Edit receives that same invoice. Legacy `invoice_issue` uses a different invoice model and is not routed through the worker-finance resolver.

The affected Expo TypeScript project passed full no-emit checking. Of 208 selected notification, ratings and finance harness cases, 206 passed. Two unrelated referral-profile harness cases failed with the same missing mocks on the exact prior tree; this change does not claim a green full suite. No notification provider delivery, installed-device behaviour or external finance action was tested, and no backend delivery policy changed. No new route keys.

W208’s signed APK remains a separate identity pilot only. It predates the notification source change and cannot accept W212; rebuild the exact candidate for installed acceptance.
