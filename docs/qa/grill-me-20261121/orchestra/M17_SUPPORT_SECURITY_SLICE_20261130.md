# Package C: support history, kiosk binding, and privacy explanation

Status: reviewed implementation slice; M17 and release acceptance remain open.

## Authority and boundaries

- GM26-Q38 requires permanent administration history. This slice supplies a supplemental request ledger and export, not a claim that every domain action already records a reason and before/after decision facts. Domain adapters and the canonical M8 support queue remain next work.
- The final plan M17 security candidates B62/B63/B65 and the existing government-ID deletion/recovery requirements govern the security regression work.
- The current owner mandate authorizes isolated development and test objects only. No production administrator assignments, provider operations, ID purges, or release actions were performed.

## Implemented behaviour

The OTP administration wrapper records safe mutation metadata transactionally. It freezes the actor before logout; records raised permission-denied and not-found outcomes after rollback; and fails closed if the successful action cannot persist its audit entry. Registered bulk-action selection and select-across normalization match Django's actual ActionForm/response_action behaviour. The immutable model/queryset and permission-controlled export preserve metadata without copying raw request bodies, credentials, search terms, or arbitrary object identifiers.

Kiosk pairing now persists the intended WEB_ONLINE or NATIVE_OFFLINE target when issuing a code. Redemption and recovery must match that target. A native authorization cannot be consumed without its signed-device proof by claiming to be a browser. Existing issuer scope, expiry, one-device recovery, token rotation, and revocation gates remain in place. Vite and Expo request explicit target types. The Expo route remounts by account, session, and receipt; stale callbacks cannot expose or issue a previous account's pairing code.

Next and Vite share an information-visibility explanation alongside the existing versioned legal document. This does not alter the accepted legal-document version. It covers public and connected information, Explorer consent, team data, private calendars, finance/support access, identity checks, retention, and account choices. Visual review remains unavailable in this environment; no screenshots were approved.

## Review and local evidence

Root independently implemented and reviewed this slice. M8 reviewer identified the original missing target-kind parameter on the actual kiosk request handler and a stale Expo route/account problem; both were fixed. Independent M16 reviewer identified bulk action-selector/index and select-across normalization discrepancies; genuine Django response_action tests now exercise the executed action and affected queryset.

All following runs used the isolated M17 worktree based on A+B `5202032c571aa193499dc800393bce617e1d2dca`, with the exact dirty-source fingerprint retained by the PostgreSQL runner. They are local tests, not hosted exact-head acceptance. Subsequent committed-head checks supersede their source provenance rather than adding overlapping totals.

| Evidence file under the session evidence directory | Result and scope |
| --- | --- |
| m17-security-audit-pg.log | 59 passed, PostgreSQL 16, no skips; audit, pairing binding, B62, B65, roster administration, government-ID deletion and retry; unchanged source fingerprint |
| m17-native-pairing-components.log | 6 passed against actual Expo TSX; target selection, retry, rapid taps, same-role account switching, delayed response/notice, expired receipt |
| m17-kiosk-page-components.log | 24 passed against actual Vite page handlers; new unpaired browser and native setup tests plus retained double-clock/offline regressions |
| m17-pairing-code-standalone-recheck.log | 10 passed; the browser-tablet positive fixture explicitly requests WEB_ONLINE |
| m17-native-proof-standalone.log | 3 passed; native proof and recovery contracts retained |
| m17-web-pairing-components.log | 16 passed, including dialog target changes |
| m17-expo-pairing-final-ts.log | Expo TypeScript passed after account/session fence changes |

Retained negative and failed runs include the B63 downgrade control, logout control, the mistakenly placed request-variable failure (corrected), and the standalone browser fixture lacking an explicit target (corrected without weakening native proof assertions).

## Open gates

Complete domain-level administration reasons and before/after facts, canonical support resolution screens, per-case export, privacy field/audience inventory, provider and configuration checks, migration/backup/restore/rollback rehearsal, and final integrated acceptance. Local Chromium executable is absent; official browser download returned a network denial; connected browser context was unavailable; the cloud browser could not access the local preview. Android/iPhone/Windows physical acceptance, full native app introspection with authorized provider configuration, and all production-only owner actions remain separate evidence.
