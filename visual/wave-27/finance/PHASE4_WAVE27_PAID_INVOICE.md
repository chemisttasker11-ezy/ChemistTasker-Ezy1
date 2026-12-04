# Wave 27 | Show recorded payment, not payment instructions

Phase 4 scoped repair on Vite received-invoice document drawer only. Baseline source a2cffa4825e593a58ecba34ada8a28a47015fa79; final scoped source 2750fd29a20a6b8c67cab92395fc688490709c36 and tree 839dbeec576c01f77088486ad913c426f8e076ab. The [exact source and build receipt](source-and-build.txt) describes the reused local dependencies.

On the actual received-invoice detail, a currently displayed Paid document previously still said “Total payable” and “Pay to,” gave enabled bank-copy buttons, and highlighted “Amount due $0.00.” It now accurately labels the original invoice total and has a **Payment recorded** section with the existing amount paid and remaining balance. Bank details remain visible for the owner's records with no payment/copy controls. The drawer header no longer presents a due instruction; the original due date is still visible in document facts.

The same canonical Paid state as the existing indicator governs the shown, non-archived received document. A zero on an unpaid document does not trigger this display; payment and balance amounts are not recalculated. Manually recording or approving an already-paid invoice remains disabled and Ask for changes remains available. Do not infer that balance has been settled based on presentation; test data includes a non-zero balance on a canonical Paid case and the UI shows that supplied value. Archive selection and last sent version precedence, revision controls/PDF and issued-worker treatment are unaffected. No payment, mutation, provider, backend or permission change.

## Actual matched render pairs

Light theme, same synthetic owner, current revision 2, local Chromium at 900px height, stable fixture. No bank/customer information is real.

| State and viewport | Before | After |
| --- | --- | --- |
| Paid overview, 320px | [Baseline](before/paid-320-top.png) | [Candidate](after/paid-320-top.png) |
| Paid payment and bank section, 320px | [Baseline](before/paid-320-bank.png) | [Candidate](after/paid-320-records.png) |
| Paid overview, 390px | [Baseline](before/paid-390-top.png) | [Candidate](after/paid-390-top.png) |
| Paid payment and bank section, 390px | [Baseline](before/paid-390-bank.png) | [Candidate](after/paid-390-records.png) |
| Paid overview, 1440px | [Baseline](before/paid-1440-top.png) | [Candidate](after/paid-1440-top.png) |
| Paid payment and bank section, 1440px | [Baseline](before/paid-1440-bank.png) | [Candidate](after/paid-1440-records.png) |
| Approved/unpaid control, 390px | [Baseline](before/approved-390-bank.png) | [Candidate](after/approved-390-bank.png) |
| Approved/unpaid control, 1440px | [Baseline](before/approved-1440-bank.png) | [Candidate](after/approved-1440-bank.png) |

Approved/unpaid top and bank images were pixel- and byte-identical at both widths. Paired source-pinned paid images show unchanged violet and cyan cards, tabular amounts and source facts; removing the copy icons does not remove record information. At 320px a long fixture account name wraps within its column and no amount clips. View the [image hashes](SHA256SUMS).

## Scoped verification and limits

- [19 Chromium cases passed](browser-verification.txt): 10 new (current paid 320/390/1440, approved/unpaid 390/1440, partial, approved with zero, paid with supplied nonzero, selected paid archive, last delivered paid archive) and nine existing received/history cases. Strict received-list GET/read audit in the new cases; no financial write or external provider request.
- Factory axe WCAG scans on the changed payment section passed at 320, 390 and 1440 with no violations. Historical keyboard focus and download contracts passed in existing tests. Not a general compliance, assistive-technology, staging, or installed-device claim.
- Local actual browser captures inspected by the implementing lane. All before/after image names use synthetic bookkeeping placeholders, not a paid transaction receipt from an external provider.
