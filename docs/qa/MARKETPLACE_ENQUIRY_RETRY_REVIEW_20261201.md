# Marketplace enquiry retry review — 1 December 2026

The Next item enquiry now retains one saved request while its outcome is
uncertain, serializes submissions and prevents a completed stale handler from
creating another enquiry. The existing strict backend, current authority checks
and canonical initial agreement terms are unchanged.

## Source and observed defect

The source continues local `904176cb5b8ebf0ab6f8d4d0e21c0f22ddf3316d`, after the
obsolete initial `terms.intent` body was removed. The initial correction is
`0ea002f724c9097631d9e65aeccc0baf3f569fab`; the independently reviewed final source
is `9ceda6cab98e6fa7bed66815f0b45efc18e2df53`. Only the actual Next enquiry
component and its already-registered marketplace component test are changed.

The previous form created a new UUID on each submit and lacked a synchronous
in-flight guard. Actual-component controls reproduced overlapping submissions
and an uncertain retry changing its request identity/body. The existing endpoint
deduplicates by actor, action and request identity; a new identity can represent
a separate enquiry. This correction does not change that backend contract.

The small enquiry child is scoped to listing, verified account and current
session generation. Its synchronous command state retains the exact UUID,
message and buying pharmacy before sending. While pending, fields are disabled;
an uncertain response offers **Retry saved enquiry** with the same body. A
confirmed result consumes that form's command. The initial optional `terms`
object remains omitted so the server freezes its canonical listing terms.

An initial definitive input/authority refusal can permit correction with a new
identity. Independent review identified a further edge: after an earlier lost
response, a later `403` or `404` cannot prove that the earlier write failed,
because the endpoint checks current authority and listing state before reading
the prior receipt. The final source therefore never clears an already uncertain
command on a later refusal. It also retains uncertainty when a response arrives
during a temporary unavailable state in the same session generation. Once that
account recovers, the saved command remains available for confirmation.

The established `SessionProvider` already remounts descendants when the verified
account changes. The child key and generation guards preserve that boundary;
this review does not claim a pre-existing cross-account disclosure. Saved retry
state lasts for the current mounted form. Persistence through navigation,
reload or a new authenticated account is not claimed.

## Verification and retained failures

| Source stage | Observed result |
| --- | --- |
| Original actual component with new reproduction controls | 11 run: seven passed, four failed, zero skipped; exit one. |
| Initial correction | 11 component controls passed; an overlapping Next/Expo/parity cohort passed 25 controls. |
| Review-added later-refusal reproduction against the initial correction | 12 run: 11 passed, one failed, zero skipped; exit one. |
| Final frozen source and controls | 27 affected Next/Expo/parity controls passed, zero failures/skips/cancellations; 3.234307 seconds, exit zero. |
| Final Next typecheck | `npm run typecheck` exited zero. |

The final affected command was:

```sh
node --test frontend_web/landing_next/features/marketplace/agreementTerms.test.mjs frontend_mobile/scripts/marketplace-agreement.test.cjs frontend_mobile/scripts/marketplace-parity.test.cjs
```

These are actual component and existing parity controls with isolated transport
ports, not installed browser or provider journeys. The seven existing native
agreement controls and seven existing parity controls are retained coverage,
not newly repaired native failures. Successive counts overlap and must not be
added into a unique platform total. The fresh hosted marketplace browser cases
remain required on the integrated source.

The independent recovery reviewer inspected the final source, backend
precondition order, existing account remount boundary, all final results and
hashes. It found no remaining source blocker. The Next guidance bundled with the
installed dependency was read before the component change.

## Evidence identities

Raw execution logs and command receipts remain local. Final source hashes:

| Path | SHA-256 |
| --- | --- |
| `frontend_web/landing_next/app/(public)/marketplace/items/[id]/[slug]/marketplace-item.tsx` | `e8db49179f08927f04cf3a37c205459c6e5c078087aa9e83e2b846f63fd6a56c` |
| `frontend_web/landing_next/features/marketplace/agreementTerms.test.mjs` | `328fc58a7c0d94beffbdf7c8f08cdf19a84124d76ab8fd90d5692c468d0f35ad` |

| Retained log | SHA-256 |
| --- | --- |
| Original reproduction | `1794f3139607d09a24cf85668786886f48852fc5ba0d562d414a9c5b25656c5e` |
| Initial corrected component | `eaa399705251d804606d2ca2aae4fdf081c1c4123d040e81924bda98158d237b` |
| Initial affected cohort | `a76d479402b20669a40ee499f38fd61373b598b5b78276e434106d81f6d5e75f` |
| Review-added later-refusal failure | `f877e3f3c0b46fdaedcbad7a0abe2bd39dc1eee18544027bf0980250d0fd61c3` |
| Final 27-control cohort | `876495c29e45a9bf10974006c9776410e1fd34934bfe991b66c0776c7670208b` |
| Final Next typecheck | `c78e414d6b3bacf3ae970477f0bd3177f3f906f60573f4fd779c35edb967978e` |
