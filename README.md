# ChemistTasker Phase 3 local-work backup

Checkpoint only. No source branch or PR to merge, no tests dispatched and no release significance.

Frozen remote parent: 81b59bcc300e472203e359b3f5424f437741d1fb
Frozen local handoff parent: 0bc74f3926df990b971a3788e1ad8547feb84497

Create a scratch checkout at the remote parent and run a normal no-commit merge of the handoff parent. A conflict exit is expected. Verify the exact parents before recovery. For the existing paths in resolved-paths.txt, restore their file and index entry from the remote parent. Two new migration paths do not exist on that parent; leave them absent. Run git apply --index on resolutions.patch from the repository root. The exact-remote resolutions intentionally have no patch hunks. Verify that the remaining 37 unmerged paths match open-conflicts.txt and that the published 306-file handoff archive is unchanged. Historical tests do not establish acceptance of this checkpoint.

The backup branch stores only these recovery files and has no workflow definitions. Keep acceptance and PR publication separate until reconciliation and local verification are complete.

Checkpoint 2 adds the Expo collapsed-card all-dates requirement and positive/negative mounted regression cases. This is a source checkpoint; the test result is not asserted by this backup.

Local fixture-mounted Expo board suite: 18 passed, including three new all-dates disclosure checks. No remote tests, full native checks, or acceptance.

Checkpoint 3 restores the structured posting-pattern API, authorised historical-copy projection, focused copy/role tests and the pattern dialog's touch/focus treatment. Ordinary assigned history retains its filter. This is not full integrated test evidence.
