# Phase 4 W217: roster and attendance integration recheck

Source `1b19cf9d1a588185c997eb0afc69febb50d59b92`, tree `9b759cc734e698a22643d69c1a89ea1a521eb59c`; parent `d984847260a8ab8b1e620785d569d051a01eb61a`, tree `afaa56fcb1c07f0d1de691a594c1becb9bd72309`. Recovery patch replays to the exact product tree.

Eighteen local Django integration checks passed: the full seven-scenario attendance matrix plus eleven Roster V2 cases. Two old matrix scenarios had failed in the initial run: one still expected a manager to move a shift without the replacement's consent, and the other lacked the billing models that the current emergency-cover settlement helper uses.

The matrix now drives real invitation, explicit reviewed consent and manager approval, checks the old assignment remains attached to its original worker and the new worker receives the terms they reviewed, identifies the new assignment on the same occurrence, and verifies a later release opens a reviewed outside-cover vacancy without publishing or duplicating the shift. The cross-site clock-in/out and approval use the real settlement model graph with a disposable in-memory SQLite database, no provider key and no external billing signals. Existing no-consent, roster visibility, PIN, timezone and immutable event/correction assertions are retained. No transaction reached a real payment, provider or device.

Only two standalone test files changed. No new route count, production behavior, hosted workflow, full integrated acceptance or deployment.
