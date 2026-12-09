# Expo message-link fallback fixture

Run `CT_CHROMIUM_PATH=/path/to/chromium node scripts/fixtures/chat-detail-route/check.mjs`.
Optional `CT_CHAT_DETAIL_PROFILE` selects one exact route alias and `CT_CHAT_DETAIL_EVIDENCE` saves local screenshots.

Mounts the seven actual admin, explorer, organization, otherstaff, owner, pharmacist, and shared `/messages/:id` Expo entry modules. At 320 px / 140% text, a malformed link does not read a room. A named synthetic room failing with a 503 retries the same two GETs by keyboard, then stops retrying when denied or unavailable. In both cases the Back to messages action opens that persona's real inbox. Raw transport diagnostics, an untrusted URL title, and the composer are not rendered in these states.

The router, device integrations, and authenticated transport are fixture seams. Only exact synthetic GETs are accepted. This intentionally never supplies verified matching room content: it would begin live-room activity and acknowledgements. The suite rejects mutation, room sockets, media and external requests and does not establish successful room, real account, device, or full journey acceptance.
