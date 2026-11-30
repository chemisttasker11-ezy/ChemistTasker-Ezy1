# M17 public privacy guide reconciliation

Source base: `1d0f80c58bbcefab296e063334c408e163759b43`.

The Vite and migrated Next `PrivacyPolicyPage.tsx` already render the same
`frontend_web/shared/InformationVisibility.tsx`. This bounded wording correction
updates that shared nine-part explanation, so the two routes receive identical
content. It does not create a second privacy policy or change an accepted legal
document, its version, or its content hash.

## Wording and source evidence

| Explanation | Existing authoritative source |
| --- | --- |
| Government identity images are removed after verification, with limited results and other required proof treated separately | `backend/onboarding/services/gov_id.py`, `backend/onboarding/services/account_erasure.py`, and the recorded ONR01 / decision60 boundary in `M13_PACKAGE_C_IMPLEMENTATION_20261130.md` |
| Account erasure removes private reference answers and matching nominee contact details; affected invitations are deleted or revoked; minimal completed outcomes can remain | `backend/onboarding/services/referee_erasure.py` and `M13_RECEIVED_REFEREE_ERASURE_20261130.md` |
| Thirty-day waiting period and seven-year required financial retention | Decision59 / GM-26-Q40 in `DECISION_REGISTER.md`, `backend/users/lifecycle.py`, and `backend/billing/retention_models.py` |
| The precise retention start remains pending, so no automatic financial deletion date is promised | `DECISION_REGISTER.md` and `AccountFinancialIdentity.clock_status`; `captured_at` is only the archive capture time |
| Encrypted name/email is retained only where required financial records would otherwise lose their holder identity | The finite record classes and three identity values in `backend/billing/account_retention.py`, composed by `backend/composition/account_erasure.py` |
| Required original invoice and confirmed-booking details remain | Canonical finance/assignment snapshots and exact-value preservation controls documented in `M13_COMPOSED_RETENTION_ERASURE_20261130.md` |
| Minimal support decision and administration action history is permanent, without private proof, message bodies or contact text | `backend/support/models.py` and the bounded values in `backend/support/domain_history.py` |
| Retention of private supporting evidence remains a separate owner decision | Unresolved deletion/retention intersections in `DECISION_REGISTER.md`; this copy does not classify raw attachments as permanent action history |

The text describes the implementation and confirmed owner policy; it makes no
new statutory claim and invents no retention start or purge date. A broader
accepted legal-policy revision still requires the ordinary owner/versioning
process. The shared explanation remains visibly separate from the legal
document above it, including when a visitor requests an archived version.

## Verification

- Existing `frontend_web/scripts/legal-agreements.test.mjs`: **12 passed, zero
  skipped**. It exercises deliberate consent, stale account/version responses,
  archived documents and both public route adapters using the actual components.
- Real React/MUI server rendering of the edited component succeeded. It produced
  the same nine section headings, with separate paragraphs for the additional
  retention explanation.
- `git diff --check` passed. This commit changes the shared explanatory component
  and this evidence note only; the archived legal-document JSON remains intact.

This is a draft Package C copy checkpoint. It neither grants release acceptance
nor resolves the pending retention clock, supporting-evidence disposition,
provider, device or staging requirements. The full 165-label PostgreSQL run is
separate evidence against the clean cumulative source base, and is not counted
as validation of a later combined candidate here.
