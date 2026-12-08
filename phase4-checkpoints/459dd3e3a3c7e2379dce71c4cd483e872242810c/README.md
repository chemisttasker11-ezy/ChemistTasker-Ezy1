# Phase 4 W211: take the worker from a finance alert to the actual invoice

Source `459dd3e3a3c7e2379dce71c4cd483e872242810c`, tree `372ad6c86294ba653e537e4177bd5c5869681f93`, based on `5073b49bad56242a3e0dfb5231c4cd2334183f1d` (tree `5008a6e5e9627627ecbff77b04c5c08c7aeeb9f3`).
The patch was replayed from the preceding tree and matched the expected product tree.

In local production-built Chromium against an isolated real Django fixture, the pharmacist saved two invoice revisions, rendered both authentic PDFs and used captured email for only the sent revision. The pharmacy could view the sent document, not the unsent one, and submitted a correction request. The prior Web notification pointed to a nonexistent destination; the seeded browser test reproduced that exact failure.

The Web notification menu and full Alerts page now use the same role-scoped destination plus the validated existing invoice reference. The pharmacist's corrected path opened the existing revision editor, with the pharmacy's note visible. Two focused helper tests cover exact role routing, absent or invalid references, unsupported personas and unrelated alerts. No payment was processed, no live mail sent, and no visibility rule or backend code changed.

The four passing seeded Chromium scenarios are write, receipt/review and the two alert entry points; the first two ran before the Web-only routing fix. No installed Expo, provider, deployed or full journey acceptance is implied. No extra route keys: 546 scoped entries remain.
