# Public community navigation and contextual recovery

Previous exact product source recorded in backup: `0c26006777cc8739f23d657441dcef8f1ab81f2b` (tree `4c1f694146c62af06f5cbbe381d586393e777d4b`).

New exact product source: `108b77856e0c54ec186cebe42676792ab89101b5`.

Expected tree: `ddf60b78fbfe7c8ee27a926dfea44fd0b85fcd7d`.

Restore the previous checkpoint, verify its tree, then run sha256sum -c SHA256SUMS and apply wave-a.patch with git apply --index. Compare git write-tree to the expected tree above.

# Public J12: signed-out community navigation and recovery

- Inherited tested source: `0c26006777cc8739f23d657441dcef8f1ab81f2b` (reviewed GitHub main `5695f0b0` ancestor). Exact isolated candidate: `6dd0aee5b0b113a6113dc0790fa4c52496057306`, tree `ddf60b78fbfe7c8ee27a926dfea44fd0b85fcd7d`. Only two product boundary files, a durable fixture and its instructions changed. No push.
- Production Next build and TypeScript passed at unchanged candidate product source. Actual local Chromium candidate **9/9**; baseline **8/8 executed**, one candidate-only alternate-link case skipped. One scoped Axe WCAG 2A/AA and 2.1AA check on the temporary conversation state passed; retry target is at least 44 CSS px and fits within the 320 px viewport.
- All six healthy paired full-page captures, at 320 px/140% and 1440 px for each of directory, feed and conversation, are byte-identical. Actual screenshots retain the white branded directory and cards, navy/violet hub hero and editorial typography. Additional baseline/candidate boundary captures are provided. No broader visual change.
- Role and HTTP handling are unchanged. Confirmed missing hub/conversation or malformed conversation URL now offers a real community-directory route, not generic home/shift search. Temporary failures remain distinct and a keyboard retry reloads the exact URL including its query, causing an actual fresh scoped server read. A nested temporary failure can reach the real community directory; the directory’s error state has an existing home destination.

| Exact route pattern | Verified scope |
| --- | --- |
| `/hubs` | Actual signed-out directory opens the visible Pharmacist Hub link at both widths. Re-enter through existing All communities action; 503 retry preserves the exact URL/query and reads the directory again. |
| `/hubs/:hub` | Actual hub selected through visible directory link, loads only the requested feed/polls, opens an exact linked conversation, and returns to the directory. Known missing link leads to the real directory; temporary feed outage retries the same scoped route and query. |
| `/hubs/posts/:id` | Actual conversation opens from visible thread link, loads scoped conversation/comments, shows signed-out guidance and no enabled write controls, and returns to its hub. Confirmed missing and malformed links recover via the directory without treating them as temporary; malformed ID sends no conversation read. Temporary outage retries the same exact route and preserves query or returns through a working directory link. |

All operations are synthetic loopback GET/HEAD. Browser traffic is blocked off the fixture host; no real account, messages, comments, reactions, edit, publish, permissions, deployment, installed devices or complete J12 sign-off.

Integrated files match isolated tested product and fixture. The complete signed-out public read slice spans three exact keys; it is not authenticated community authoring, reporting or full J12 acceptance.
