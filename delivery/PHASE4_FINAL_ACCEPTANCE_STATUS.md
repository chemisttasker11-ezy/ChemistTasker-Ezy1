# Phase 4 acceptance status

## W256: roster-manager browser gate reproduced and corrected in isolation

- [Hosted Vite Playwright](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48291736647/job/148260875623) on [#294](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/294) `f4bc70a536d2165271365e1457e2d4f896faa4ee` scored 1,062 passes and one stable failure. Shared Core and Serializers subsequently passed; nine hosted workflows passed in total, one failed and four were skipped.
- Built a production Vite bundle and Shared Core from that exact source in an isolated checkout. The focused Chromium spec reproduced the same result: two scenarios passed, and the delegated roster manager made no PIN reads where the old spec expected two. The corrected assertion explicitly requires zero PIN reads while preserving the two selected-pharmacy reads for each of queue, kiosk reviews and periods, and the one actual recovery write assertion. The corrected run passed **3/3** on the same product source. This is a proposed **test-only** correction, not a remote PR change or a new green hosted run.

```js
expect(reads.filter(([kind]) => kind === 'pins')).toEqual([]);
for (const kind of ['queue', 'kiosk', 'periods']) {
  expect(reads.filter(([read]) => read === kind)).toEqual([[kind, '102'], [kind, '102']]);
}
```

## W257: combined-candidate status rechecked

- The new [#302](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/302) draft `c1c79f3e29734cc14e5d1d79a982face102c0bac` targets the #300 branch. Git independently verifies #300 `6166efd57ccf07191215fc700fbf2792d48793b7` as an ancestor, and **not** the observed #294, #299 or #301 heads. The older named Phase 4 acceptance branch also does not contain those heads. No final combined candidate was found in the published Phase 4 refs checked. Do not use #302 as an installed-device target or count #300 twice if #302 is selected later.
- #300 and #302 still conflict with #294 in the same five Web/Expo timesheet files, including one test. #299 still has its two cancellation conflicts; its own applicable hosted workflows passed. The #302 draft adds an optional, manager-reviewed step to include otherwise missing approved TFN cover in payroll, not a blanket automatic inclusion. Keep these tests and the distinction between retaining actual clock times and explicitly replacing them with rostered times. Preserve #294's visual, permission and accessibility work when resolving the overlaps.
- Exact #302 tree `e6dfa1de3157e639e0308c7f10867373657f0c28`: **55/55 local PostgreSQL 16.16 tests passed, zero skips**, across `test_overnight_period_payroll`, `test_payroll_activation_locking` and `test_payroll_cover`. The optional TFN path kept 60 cover minutes out until the authorised manager acted, included them once, and preserved the existing export row; replay also exercised the latest leaver boundaries. The first run lacked the shared registry because only the backend directory had been extracted, so that startup is not product evidence; the clean full-source archive ran successfully. The named overnight/cover modules were not found explicitly in the hosted workflow files, so preserve explicit coverage in the combined run. No build or live payroll change was made.

## W255: fresh signup through to the right workspace

- **2/2 connected local Chromium journeys passed** at 390 px on unchanged W251. A fresh synthetic owner and pharmacist each completed API registration, entered the generated email code on the actual Next page, signed in, cleared the mobile gate through the actual local phone-verification UI, and reached their own role's Vite setup/dashboard after reload. This extends W253 rather than adding two more route entries.
- Independent database reads confirmed one user per synthetic identity, the correct role, both verification flags persisted, both codes consumed and no pharmacy, organisation or admin assignments added. The CAPTCHA provider was a test fixture; email was captured locally and SMS was simulated using the application's existing exact-account fixture in disposable settings, with external SMS credentials unset. Browser requests were confined to loopback. No live CAPTCHA, delivery, Expo UI, installed device, or staging claim.
- The first full-workspace attempt was not counted: the copied base seed refused the custom settings module, and a subsequent concurrent Chromium attempt crashed before completion. The corrected serial run used fresh synthetic accounts and asserted both role workspaces and persisted state. No product source change.

## W254: organisation-only application and pending offer

- **1/1 connected local Chromium journey passed** at 390 px on unchanged W251. A pharmacist employed by a different pharmacy in the same organisation used the real Community aggregate board without selecting a single site, applied to one organisation-only opening (HTTP 201), and saw Applied. The unrelated worker's aggregate response did not include that opening. The owner found the named candidate, sent an offer, and the pharmacist could read its pending state after reload. Separate database reads checked one matching application and pending offer, no direct membership at the posting site, and no booking, checkout or charge.
- The separately seeded real local API walk confirmed an idempotent duplicate application, denied read and application for the unrelated worker, and upheld per-recipient offer access. The first browser attempt crashed, and a retry using a mixed Public and Community link correctly showed the existing recovery screen. That invalid link was not evidence of a product failure. The final run used the canonical Community aggregate and a fresh shift.

## What to carry into the combined candidate

- [PR #294's latest Vite Playwright job](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48291736647/job/148260875623) had 1,062 passes and one persistent J07 assertion at `f4bc70a5`. The roster-only fixture declares only `MANAGE_ROSTER`; the old scenario expects two PIN requests, but received zero after W232. The correct expectation is no PIN reads for that role while retaining both scoped queue, kiosk-review and payroll-period assertions, the single recovery mutation and same-queue return. Do not restore PIN access to make the test pass. Re-run this exact scenario on the combined candidate. At the final read, Shared Core and Serializer were still running.
- The newer [PR #300](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/300) at `664fd338` includes the missing attendance test schema table and a runtime-ledger update. It also adds material changes to link-only clock-preserving recovery, payroll and leavers; old-head pass counts do not cover that. Its workflow was pending; no hosted workflow change in its new diff explicitly adds the overnight suite. A read-only merge-tree against #294 detected five timesheet-recovery conflicts spanning Web and Expo, including one test. Preserve the two distinct actions (link and keep real clock times versus explicit rostered-time recovery), role and lock guards, existing visual/accessibility treatment, and confirmation and reload checks. Replay the exact integrated overnight exports and leaver end-date behaviour. #299's two cancellation conflicts are separate.
- These are local pre-integration receipts, not a full 15-journey integrated run. Bring the verified changes together on the agreed candidate first, then replay release-critical paths, run full Senior Package checks and test newly generated Android, iPhone and Windows kiosk builds. Real providers and controlled staging remain separate.

## W253: fresh registration, email verification and role boundary

- **2/2 connected Chromium cases passed** at 390 px on exact W251 `f36eaafe6ba2a5b50cad71616326ace60cb6adc2`, tree `effb94b573352bc3f49c98819e7dd30ddef880e2`. The registration API created a fresh owner and pharmacist in an isolated database using the same synthetic CAPTCHA seam as the repository's signup tests. Each entered the locally captured code in the real Next email verification page, returned to Login with their email carried forward, signed in and reached the required mobile check with their correct role and no administrative assignments. Reload kept the mobile gate in place. This is not a check of the registration form's real CAPTCHA widget, external provider delivery, a completed phone check or Expo UI.
- **67/67 PostgreSQL 16.16 checks passed, zero skips** after correcting an assertion key in the scratch fixture. The five linked signup controls covered the four public account types, one-time email verification, role-specific next step, denial of pending accounts and unverified privileged signup, plus the distinct Web and Expo API session contracts. The other cases cover account/security and legal agreements, ordinary post edits and cancellation/withdrawal notification boundaries. Email and SMS delivery were captured or simulated, not sent.
- Ordinary advertised edits preserve role-change/new-post and referenced-slot safeguards, and notify interested workers when an edit is accepted. The separately verified booked agreement flow still requires both sides for confirmed work. The current ordinary editor does not ask applicants to reconfirm individual changed advertisements. The written owner answer to GM-10-Q06 explicitly calls for notice to interested workers and agreement on booked and confirmed work; do not introduce a separate applicant-consent feature from the short answer label alone.

## W252 follow-through: favourites-only application to pending offer

- **1/1 compact local Chromium journey passed** on unchanged W251. A synthetic favourite locum found the internal shift at the intended pharmacy, applied once from the real community board (HTTP 201), and saw the applied state. A worker with access only to another pharmacy loaded their own board and did not receive the posting. The owner opened the matching applicant and sent one offer (HTTP 200). The intended locum saw that pending offer after reloading.
- Independent Django reads found one application and one pending offer for the same posting and worker, with no assignment, checkout or payment. The worker did not accept the offer in this case. **43/43 separate PostgreSQL 16.16 checks passed, zero skips**, covering audience access, owner/worker offer handling and offer requirements. No scope change, device test, actual provider delivery, integration, merge or deployment.

## Latest exact product checkpoint (W251)

- [Booking change time-zone label](../phase4-checkpoints/f36eaafe6ba2a5b50cad71616326ace60cb6adc2/README.md) on Web and Expo manager views. The accepted booked site determines the label even when the pharmacy's current zone is different; unknown stays unknown. The same authoritative field supplies the Web worker label. Proposal/consent writes and the viewer-local response deadline are unchanged.
- **1/1 connected Chromium replay, 37/37 PostgreSQL cases, and six mounted client checks passed**, with no skips. A Perth browser displayed Sydney on both sides for a booked Sydney occurrence even though the current pharmacy was set to Brisbane. Web and Expo TypeScript and the runtime ledger passed on this change. No route-count change, installed acceptance, integration, merge, or deploy.

## W250 follow-through: both parties agree to a booked shift change

- **1/1 connected Chromium case passed** on unchanged W247, with actual local Next/Vite development clients and disposable Django/SQLite. At 390 px on Perth browser time, the owner proposed moving an already confirmed Bendigo booking from 9 am to 10 am and adding a 30-minute break. The original terms stayed current while the proposal was pending. The same-pharmacy worker who was not booked saw no booking or agreement action. The booked worker agreed once to the exact proposal version, and both parties saw the revised hours after reload.
- Independent reads checked the original agreement remained unchanged, exactly one revised agreement and one assignment existed, and the revised base estimate was $487.50. The agreement recipients were the booked worker, owner, and authorized delegated manager, not the unrelated worker. No checkout or payment record was created and test delivery remained local.
- **36/36 separate PostgreSQL 16.16 cases passed, zero skips**, covering booking agreements, notes, scoped recipients, retries and amendment consent. This closes the tested confirmed-occurrence branch only; wider ordinary material-advertisement reconfirmation, installed Expo and final combined acceptance remain open. Code review also found the manager’s amendment control does not explicitly identify the pharmacy time zone on Web or Expo. The canonical wall times persisted correctly in this test; verify a clear manager-facing label independently without changing booking logic.

## W249 follow-through: one internal shift posted and reopened

- **1/1 connected Chromium case passed** at 390 px with reduced motion and a Perth browser, using actual local Next/Vite development clients and an isolated Django/SQLite database on exact W247. After signing in, an owner completed the wizard for the Bendigo pharmacy, selected its internal team and a pharmacist LOCUM shift, entered a 10 am–4 pm pharmacy-local slot with a $75 hourly rate, and submitted once. The real API returned 201 and a fresh ID outside the baseline. The owner was returned to Shift Centre and reopened the same shift editor after a reload. A separate database read confirmed one new shift, one matching slot, and no new posting purchase, private draft or assignment.
- **15/15 separate PostgreSQL 16.16 checks passed, zero skips**, on the same product tree. A change cannot replace a slot with a current application, counter-offer or pending offer. The original references and terms stay intact. A cosmetic edit can notify the existing applicant without replacing their slot. Role changes require a new advertisement; booked and stale offer protections still hold.
- **Keep GM-10-Q06 split.** The ordinary editor's reference guard is not renewed agreement to material advertised changes. Confirmed occurrences have a distinct propose/agree route wired in Web and Expo; existing backend contracts model signed-in counterparties and the versioned booking note. A new connected confirmed-booking amendment and the wider advertised-edit reconfirmation are not proved by W249. No actual booking, payment, external delivery, integrated acceptance or device run took place.

## W248 follow-through: first password, dated invitation and handoff

- On the unchanged W247 product tree, **1/1 connected local Chromium case passed** at 390 px with reduced motion, using the actual Next development app and disposable Django/SQLite. The real invitation service generated the local synthetic first-password link; the fixture captured the task arguments without sending any message.
- The new recipient could check the link twice without activating either membership or setting a password. One explicit password submission activated the same current invitation, left the separate expired invitation inactive, prevented reuse of the link, and allowed sign-in with the new password. Independent database reads before and after checked the exact records. This does not verify external email delivery, registration via OTP, native links, or production gateway behaviour.

## Integration prerequisites rechecked, without combining code

- The branch for [PR #294](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/294) advanced independently to `f4bc70a536d2165271365e1457e2d4f896faa4ee`. Its history records that the other agent replayed the W232, W245, W247 and W251 checkpoints in `20225c0eb` before adjusting one attendance test fixture. The replay terminal tree and W251 patch identity match the standalone backup, and that replay is an ancestor of the observed #294 head. Do not reapply those batches blindly. In the observed exact-head workflow snapshot, seven succeeded, three were running and four were skipped. The older green head is historical.
- [PR #299](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/299) advanced independently to `229c6397e14dbc84d62f6b727e08eb2257550c62`, adding an admin history restriction for a party's own cancellation case. The read-only merge-tree probe against the new #294 head still reports the same two tracked conflicts, the Web and Expo cancellation pages. Preserve the mobile and Web visuals, payer/worker audience distinctions, own-case support restriction, and the W245 redacted export permission guidance. This is not a conflict resolution or an acceptance run.
- The standalone backup branch remains the source of this run's acceptance evidence. This verification did not edit any PR, main or staging, use an installed device, or contact an external message provider.

- [PR #294 Shared Core](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48259170077) at `c645e580c3ff90af9ebc9696d36037d44a257a72` finished green, including backend, PostgreSQL concurrency, and the release gate for that workflow. Ten exact-head workflows succeeded; four full/native/recovery workflows were skipped. This is not full acceptance.
- [PR #299](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/299) retains the two known cancellation-screen conflicts with #294, one Web and one Expo. Preserve both visual/recovery improvements and the correct payer, booked worker and independent reviewer boundaries. [PR #301](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/pull/301) at `e9747c81e64ad1f4f14eb35e6f09e4b8bc229f10` touches only history tests, selects the exact new audit row instead of sorting by a timestamp tie, and has no textual conflict in separate read-only probes against #294, #299 or #300.
- [PR #300 Shared Core](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48236379608) at `8fd5d41fd1d75b5870bcd3dd36a92269b275a813` is **not green**. An isolated attendance test lacks the new `TimesheetPeriod` dependency in its hand-built test schema. Reproduced the 400 and missing table; adding the table to the disposable fixture made **7/7** pass while leaving the actual lock check and assertion intact. The other failure is the source-derived runtime ledger: regenerating and comparing it locally passed, with the same direct and combined cycle edge sets. The strict import-graph check and 5 attendance/workforce boundary tests also passed. The new overnight module is not named in the hosted workflow commands. On unchanged #300 runtime code it passed **17/17 local PostgreSQL 16.16 cases with no skips**, including both concurrency cases; SQLite passed 15 with two PostgreSQL-only skips. Carry the fixture fix and generate the ledger on the final tree, explicitly include the new module in CI, then rerun the overnight workflow on the exact integrated candidate. No PR, product code, merge or deploy was changed by this review.

## Connected journey evidence and integration checklist

The route sweep (546/546) is closed. The rows below identify connected local evidence already available and the distinct checks to carry forward. A production-built browser against a disposable Django database is still local evidence; host fixtures, PostgreSQL contracts, installed apps, providers and staging each have separate acceptance.

| Journey | Connected local baseline | Next distinct check or exact integrated replay |
| --- | --- | --- |
| J01 Register, verify, role/workspace | W238 ordinary password reset and sign-in; W219 sign-in and owner setup samples | W248 invited first password, W253 four-role API boundaries, W255 owner and pharmacist fresh email and mobile verification through separate Web role workspaces; replay on the combined candidate, with provider delivery and native links separate |
| J02 Pharmacy and invitations | W247 one staff invitation through explicit Explorer consent and scoped CV link; W222 recipient negative | Preserve generic consent copy and replay owner/recipient, denied viewer and role/context after integration |
| J03 Post, edit, draft | W243 private same-ID draft and wrong-pharmacy denial; W229 cross-border preview; W249 one actual internal LOCUM post/reload and separate referenced-slot contracts | W253 confirms ordinary advertised-edit notices and new-post safeguards; keep confirmed-booking amendments and explicit agreement separate; replay on integrated source |
| J04 Browse, apply, offers | Production public application; W230 dated worker consent; W252 favourite applicant and W254 organisation peer applicant to pending offer | Replay on combined candidate; keep remaining audience variants and role/terms acceptance distinct |
| J05 Booking and payment | W60 original-dates booking during a pending reduction, no fee; W239 unpaid/expired return | Replay both on the integrated candidate; authorized payment, settlement and installed return remain distinct |
| J06 Roster, cover, leave | W224 pharmacy-local leave; W233–235 named cover consent through original-slot manager approval | Replay leave-to-cover/republish and roster state; include wrong-site, stale terms, DST and integrated native behavior |
| J07 Attendance and timesheets | W231/W232 roster-only manager correction; W226 kiosk pairing and replay refusal | Preserve no-PIN behavior, then run overnight/across-period, whole Windows installed and camera/offline/restart proof |
| J08 Finance and history | W211 issued/received invoice, version and correction-alert handoff | Verify integrated #300 split and totals from the same approved overnight timesheet through both period exports; separate settlement |
| J09 Change, cancel, dispute | W227 no-fee owner cancellation; W228 scoped approval; W250 confirmed booking agreement through both parties and reload | Preserve both clients' visual and privacy changes from #294/#299; recheck payer, booked worker, other worker and refund boundaries separately |
| J10 Talent and availability | W242 public Talent link/denied link and sign-in; production seeded availability and ratings/privacy | Preserve Job/Talent board visuals; verify precise reveal and expiry rules on integrated source and installed links separately |
| J11 Marketplace | W241 compact connected authority, terms and transfer cases plus production Marketplace safety samples | Replay policy/scoped access after integration; storage, camera and moderation provider boundaries remain separate |
| J12 Chat, notifications and Hub | W236 connected private live text chat; W210 real socket and logout; W234 notification producer contracts | Replay session revocation, alert scope and Hub role variants; real push and attachments need distinct evidence |
| J13 Account and security | W237 closure blocks with confirmed booking and advises for roster; W209 sign-out across browser tabs | Replay session clearing and obligation controls; completed lifecycle and installed persistence remain distinct |
| J14 Support/admin | W245 authorized redacted OTP export and denied-role recovery | Replay meaningful rights in combination with #299 independent-reviewer/own-case boundaries and #301 deterministic test assertions |
| J15 Public visitor | W238 password recovery, W242 public Talent and signed in return, signed reference terminal cases | Exact integrated production topology, public recovery/status and brand parity; staging through actual HTTPS gateway separately |

Treat pre-integration gaps separately from evidence only possible on the integrated build, installed devices, or approved services. Do not reopen the route sweep, repeat a verified same-source subcase without a reason, or infer approval to merge or deploy.

## Previous exact product checkpoint (W247)

- Source `5284271d7151d9f854c9ec6aee442bf4d3be7907`, tree `f8e0488eec2bf223f4d7e4a88e698698977d5ee6`. [Independently replayed recovery patch](../phase4-checkpoints/5284271d7151d9f854c9ec6aee442bf4d3be7907/README.md) from the recovered exact W245 tree. Web and Expo explain the conditional staff-account consent once before anyone enters an email. No account existence, role or permission is revealed by the notice.
- **1/1 connected Chromium case passed** in the actual local Vite/Next development apps and Django with disposable SQLite at 390 px. One invitation stayed pending when the Explorer cancelled the prompt. After one explicit acceptance, the same record showed the authorized pharmacy owner the contact and CV link without revealing the consent token. A separate database read confirmed one active Assistant membership, one accepted consent and the correctly carried synthetic CV. No real delivery or file access was tested.
- Web and Expo TypeScript, the production Vite build, three mounted Vite recipient regressions and the Mobile installed-dependency check passed. The SQLite invitation suite passed 14 tests and skipped one PostgreSQL-only row-lock test. The browser journey was not a production-build replay. No scoped-route change, integrated acceptance, device testing, merge or deployment.

## Previous exact product checkpoint (W245)

- Source `d336092c779a8a2ec07552f489094879acbd917f`, tree `294e7faf145e654a70a1b8ad165608d18234d175`. [Independently replayed recovery patch](../phase4-checkpoints/d336092c779a8a2ec07552f489094879acbd917f/README.md). This fixes W244's support case-export dead end. Staff without history-view permission see what access they need and a keyboard-usable return link before entering case details. Submission without that permission remains denied and audited.
- **2/2 connected compact Chromium cases, 47/47 SQLite and 36/36 PostgreSQL 16.16 support and admin checks passed**, zero skips. Database suites overlap. The authorized OTP staff member could still download one confirmed, private and redacted case; the limited staff member could not start an export. The browser used actual local Django and synthetic staff, not the deployed proxy or installed devices.
- Repo integration is still pending. Current #294 head `c645e580c3ff90af9ebc9696d36037d44a257a72` includes fixes for the earlier mounted tests: [hosted web and mobile jobs](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48259170077) passed when checked; broader backend jobs were still outstanding. Latest #299 adds an independent-reviewer boundary to support history. Keep that restriction and W245's permission guidance together. No merge, deployment, installed-device work or scoped-route change.

## W246 follow-through: sending a private staff invitation

- **1/1 connected production-build Vite Chromium case passed** at 390 px with reduced motion against real Django and disposable SQLite on W245. A synthetic pharmacy owner keyboard-opened Invite staff, sent one Casual Pharmacy Assistant invitation, and saw it in Invitations sent after reload. The private invitation was created on the actual selected pharmacy.
- An independent database read confirmed one pending and inactive invitation, the original Explorer account and synthetic CV left unchanged, and no accepted upgrade consent. This was sender-side browser proof, complementing W222's separate recipient-side journey. No external email or SMS delivery was tested.
- **Copy gap identified and fixed in W247:** the sender's extra consent explanation depends on a staff-only account lookup that ordinary pharmacy owners cannot use. The server correctly protects that lookup and still requires the recipient's consent. Explain the conditional upgrade generically on Web and Expo without revealing whether the email is registered or widening access.
- No product code, route count, merge, deployment or device use changed in W246.

## Previous exact product checkpoint (W232)

- Source `0dce89cb812a8df5df39624fdb7b5183ed54290f`, tree `24843389978f23d1cd781db8c679c6ffa00c37a7`. [Recovery patch and verification](../phase4-checkpoints/0dce89cb812a8df5df39624fdb7b5183ed54290f/README.md). Web staff PIN scope now matches Expo; roster-only managers keep their attendance and timesheet actions without seeing an unrelated connection error.
- Local production-build Chromium passed the actual Django overnight flow after the fix, including roster-only no-PIN, unrelated manager refusal and authorized owner PIN controls. Web TypeScript, production build and 26 component cases passed. Mobile source, Android build inputs and iOS bundle inputs are unchanged from W224; actual hardware and staging remain open.
- No route inventory change, merge or deployment.

## W233 follow-through: private team-cover alert and consent

- **One connected production-build Chromium case passed** against real isolated Django/SQLite. At 390 px, a worker opened the actual alert into the named pharmacy’s team-cover board. The invitation was present after reload, but did not expose the manager-only note. A second worker at the same pharmacy had an empty board and received 404 for the named invitation’s alert.
- The invited worker reviewed the current pharmacy-local terms and explicitly accepted the exact returned terms version. The interface showed that manager approval was still needed; a reload did not offer another acceptance. An independent read confirmed one recipient-specific invitation alert, one consent snapshot, and an unreleased original assignment.
- The invitation was seeded through the real application service; the acceptance was submitted from the browser. The test did not exercise the manager’s invitation or final approval UI, paid delivery, device push, installed native apps, or staging. No product source or scoped route count changed.

## W234 follow-through: notification boundaries in PostgreSQL

- **73/73 maintained tests passed, zero skips**, in a fresh local PostgreSQL 16.16 database. Scope: alert preferences and mandatory channels, persisted and queued team-cover receipts after membership revocation, Marketplace notice producers, and onboarding and shift credential alerts. Tests use synthetic data and local or stubbed transports; they do not establish any provider or device delivery.
- Exact product source, scoped route count and outstanding native and staging acceptance are unchanged.

## W235 follow-through: manager approval of the consented roster replacement

- **One connected production-build Chromium case passed** against real isolated Django/SQLite, extending W233’s browser recipient path rather than counting it as another independent journey. The owner reviewed the exact consent, dismissed once with no mutation, then explicitly confirmed. The worker and owner boards showed the same closure after reload.
- An independent read confirmed exactly one active replacement in the original slot, preserved original assignment history, the filled vacancy, and separate manager-attributed vacancy and consent audit entries tied to the original response. Neither the new assignment nor the test triggered payment; this scenario used an unpublished staff roster and did not republish.
- No product source, scoped-route totals, deployment or installed-device acceptance changed.

## W236 follow-through: private live Web chat

- **One connected production-build Chromium case passed** on exact W232 source. The intended recipient already had the synthetic handover open at 390 px. The sender posted once; the recipient received it through the loopback gateway’s actual room WebSocket before a reload, could reopen it from the inbox, and read exactly one persisted message.
- An additional staff member at the same pharmacy but outside the room could not read the room or message history (404). A separate database read confirmed one message, exactly the intended two participants and a recorded recipient read.

- **25/25 maintained PostgreSQL checks passed, zero skips**: room message APIs, unread counts, current-session revocation and WebSocket permissions. The test transport and users were local and synthetic.

- This is local Web text-chat and permission evidence, not native push, installed-device acceptance, attachment delivery or staging. No route count or product source changed.

## W237 follow-through: account closure with outstanding work

- **Two connected production-build Chromium cases passed** at 390 px with reduced motion on current Web and real isolated Django/SQLite. A synthetic worker with a confirmed booking was directed by keyboard to the actual cancellation centre with the original posting still visible, without offering the deletion form. A different worker with only a rostered shift saw the advisory, could open the review form, and could not submit without confirmation.
- Both assignments and both active accounts remained unchanged. Independently checked the disposable database; there were no account closure requests. **25 host-side mounted Web/Expo parity checks** also passed, separately from device coverage.

- **52/52 maintained PostgreSQL account lifecycle and booking-intent cases passed, zero skips** on a disposable database. These cover authorisation, obligation and cleanup contracts rather than a production deletion.

- No customer records, actual deletion, product source, route count, installed testing, or staging changed.

## W238 follow-through: public password reset and sign-in recovery

- **One connected production-build Next.js Chromium case passed**, on the unchanged W232 public source and real isolated Django/SQLite. At 390 px with reduced motion, a synthetic registered user could check a valid reset link, reload without consuming it, submit a new password, and sign in with that password.
- Opening the used link returned the generic invalid result, hid the password fields, and offered a keyboard-operable link to request a new one. The authoritative checks were non-cacheable. This was an ordinary reset; the browser did not use a first-password invitation or deliver a real email.
- **5/5 maintained PostgreSQL 16.16 cases passed, zero skips**: separate regular and invitation expiry limits, generic invalid responses, non-consuming validation, confirmation-time recheck, and throttling. The invitation membership side effect was mocked in these backend checks.
- No customer account, product source, scoped route count, deployment or installed-device acceptance changed.

## W239 follow-through: checkout return does not imply a booking

- **One connected production-build dashboard Chromium case passed** on W232 with real isolated Django/SQLite, at 390 px with reduced motion. A synthetic owner followed a success-labelled link into an unpaid pending attempt. The page did not show a confirmed booking, and keyboard recheck made the same status GET. A second success-labelled link to an expired unpaid attempt offered keyboard navigation to Active shifts instead of retrying payment.
- The browser saw three exact checkout-status GETs and no charge requests. A separate read confirmed the two original attempts and their hold states stayed unchanged, with no new attempt, payment or assignment. Browser requests were loopback-only and the returned status was private and non-cacheable.
- **75/75 separate mounted Web/Expo cases passed, zero skips**, covering Shift Centre scope, exact multi-date consent, charge deduplication, and status/recovery. These are host tests with fixture responses, not installed Expo.
- **68/68 maintained PostgreSQL 16.16 cases passed, zero skips**, spanning provider-stubbed reservation concurrency, same-attempt retry, paid-outcome reconciliation, precise release of cancelled work, and return-link contracts. The database suite is separate from the browser workflow and does not connect to a live provider.
- No live payment provider, product source, scoped route count, device, staging or deployment changed.

## W240 integration check: exact PR #294 repair

- Review-only checkout: PR #294 head `4a3f3a438192b9a18b72c0850515c9d9c53791c7`, tree `6714fb9029d7d6fcef7297c500f0c20e382cf7b8`. The current main commit is now an ancestor in Git history. The repair does not yet carry W232's three staff-PIN changes; the independent product branch is unchanged.
- **6/6 standalone kiosk Chromium cases passed, zero skips**, rebuilt locally from the exact PR with existing dependencies. Confirmed the staff PIN and manager controls, offline guidance and mixed attendance sync recovery at both 320 px and 1280 px. The test repair uses the same standalone origin for navigation and request scoping. This is browser/fixture evidence, not a Windows installation or proof of all hosted failures.
- Both local strict Shared Core audits passed: changed lines against current main and full-tree manifest enforcement over 1,819 files, with zero unreviewed callsites. **10/10 related audit contract tests passed.** The exact-head hosted frontend, Shared Core and serializer runs were still underway when checked. No PR edit, merge or deployment.

## W241 follow-through: compact Marketplace role journeys

- **3/3 connected production-build Next.js Chromium cases passed**, at 390 px with reduced motion against isolated Django/SQLite. A buyer enquired and the seller accepted the original price after repricing the listing; replay did not double-reserve. A seller withdrew and relisted a different item without widening its audience or disturbing already committed stock. A receiving manager approved and acknowledged an internal transfer; only the source could dispatch and an unrelated manager could not see or act on it.
- An independent read verified one active reservation with the original agreed terms, the preserved relist audience, unchanged committed stock, and one completed custody transfer. Fixtures used ordinary goods and captured email locally. No real listing, payment, or supplier was involved.
- **72/72 maintained PostgreSQL 16.16 cases passed, zero skips.** These separately covered fixture guards, receiving authority, relisting, agreement terms and replay rules.
- **47/47 separate support and admin Django cases passed, zero skips** on SQLite. They exercise local application views and authority/history contracts, not an operator browser or deployed admin gateway.
- The current scope stays fixed. Complete the end-to-end pass first, reconcile verified work into one agreed candidate second, and run installed-device testing only on the exact integrated build. No source change, merge, device action, or deployment.

## W242 follow-through: public Talent links and sign-in

- **2/2 connected production-build Next.js Chromium cases passed** at 390 px with reduced motion and isolated Django/SQLite. An anonymous shared card omitted its synthetic author identity. Keyboard activation of Save profile prompted sign-in without saving; signing in returned the person to the exact reference, still without revealing the author. The test used the real public and authenticated feeds.
- Expired and moderated references returned empty results, did not reveal their cards, and provided a keyboard-operable route back to the public board. An independent database read confirmed no new saves, reactions, or engagement counts.
- **26/26 maintained PostgreSQL 16.16 cases passed, zero skips**, separately covering public discovery, private saved contacts, availability eligibility, and the public slot contract. No product code, route count, devices, merge or deployment changed.

## W243 follow-through: private posting drafts and pharmacy scope

- **1/1 connected production-build Vite Chromium case passed** on exact W232 source at 390 px with reduced motion and isolated Django/SQLite. An owner used the keyboard to save a private draft, reloaded, reopened it from My saved drafts, and saved revised text against the same draft ID. A different pharmacy showed no saved drafts and none of the original text.
- An independent database read confirmed one revision-2 draft for the intended owner and pharmacy, with no new shift, posting purchase, or payment attempt. **18/18 mounted Expo draft cases passed, zero skips**, including interrupted saves and restored identity. The Expo run was host-side, not device acceptance.
- **34/34 maintained PostgreSQL 16.16 cases passed, zero skips**, covering author and pharmacy scope, revision contention, deleted-draft replay, named templates, and copying posts without creating one.
- PR #294 at `4a3f3a438192b9a18b72c0850515c9d9c53791c7` now has a passing [hosted frontend verification run](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48236323097), including Vite Playwright, appearance, live cross-app and snapshot jobs. [Shared Core remains red](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/48236323205) on the already identified membership/referee harnesses. No product code changes, route-count movement, merge, device use, or deployment.

## W244 follow-through: OTP support case export and permission recovery

- **2/2 connected Chromium cases passed** on exact W232 Django and isolated SQLite at 390 px. Both synthetic staff used the ordinary password and authenticator-code sign-in. A staff member with case-view and export authority downloaded the explicitly confirmed case, with a private non-cacheable response and no account names, emails or staff identifiers in the body.
- A synthetic export-only staff member had no access to the activity list and received a 403 with no file on submission. An independent database read confirmed the denied attempt was audited, no successful export was attributed to that actor, and the authorized download produced exactly one scoped export and one success audit entry.
- **Open usability defect:** the export-only staff member can still open and fill the form, then reaches a generic Forbidden page when submitting. The authorization is correct and must stay unchanged. Show the missing permission and a useful way back before the form can be filled, and keep the server-side denial and audit as the backstop. This is scoped local browser evidence, not an admin visual sign-off or deployed gateway check.
- No product code, route count, merge, deployment or device use changed.

## Previous exact product checkpoint (W224)

- Source `64c3a1531423eba5081b541dc0a38dee57d48a0e`, tree `d8cdbc113399a74903d2492b783ef8fff2522837`. [Exact recovery and leave verification](../phase4-checkpoints/64c3a1531423eba5081b541dc0a38dee57d48a0e/README.md). Supersedes the W223 cross-zone failure: a Perth browser and owner now both see the correct Melbourne time, including after approval. Unresolvable clock-change times are refused without discarding the draft.
- One real local stack Chromium journey, seven separate browser fixture cases, 26 PostgreSQL leave checks and **1,677 Expo script cases** passed. Expo typecheck passed; installed acceptance did not run. W221 Android packaging was for the previous Expo source and must be refreshed for this change. Route inventory, main and staging are unchanged.

## W225 follow-through: updated Android package and iOS bundle

- W224 also built offline with R8 into a locally test-signed ARM64 APK, 58,206,508 bytes. Verified that the APK and embedded bundle differ from the previous W221 package, which remains preserved.
- APK SHA-256: `ce495e6319fd6d42f3de2cf92f7089143378c10fb2212475ee5508f493aa3412`. Embedded Hermes SHA-256: `cda699b7f3bfe3a77415cbecb973796ef2eab000aec8820876a99682fa6ea87c`. Verified 16 KB ZIP alignment, the expected test certificate and v2/v3 signatures, ARM64 manifest metadata and disabled Expo Updates, Crashlytics collection and messaging auto-initialisation. This is a loopback-only synthetic test build, not a Play Store or production-signed build.
- The W224 iOS Metro/Hermes export also completed offline; iOS bytecode SHA-256: `d1a643738185c0d405bd8f93fac8ce8be323945177b4cdc55e7dd0190363833f`. This is not a signed or installable iPhone build.
- No hosted phone was reserved and no upload, install, launch, device sign-in or installed acceptance took place. iPhone, Windows and controlled staging remain separate release gates.

## W226 follow-through: kiosk authorization and connected browser pairing

- **One real local production-build Chromium workflow passed**: signed-in owner issued an online kiosk code for the selected pharmacy; a separate signed-out context redeemed it and displayed that pharmacy while receiving its scoped QR credential. Reload renewed the QR without a user session. A second browser could not reuse the code. An independent SQLite read confirmed one paired online device and a single consumed authorization, with no duplicate device.
- **52/52 separate PostgreSQL 16.16 checks passed**, pairing and manager review plus offline renewal, provisional evidence and revocation controls. Browser proof used a private synthetic SQLite stack and a loopback gateway that followed the repository's direct Vite kiosk route. It did not run a deployed proxy, installed Windows kiosk, camera or real worker clock-in.
- The product source, mobile artifacts and scoped route count are unchanged. No production terminal, account or stage was touched.

## W227 follow-through: early booking cancellation

- **One real local production-build Chromium workflow passed**: a signed-in pharmacy owner loaded the exact confirmed assignment, reviewed the no-fee preview, supplied an explicit reason and confirmed the cancellation. Reload showed one case and the booking was removed from current confirmed work. An independent SQLite read confirmed one cancellation for the original assignment with zero cancellation pay and no invoice.
- **117/117 separate PostgreSQL 16.16 checks passed** across worker approval, mutual agreement, cancellation race handling, whole-post preview, booking-fee consent, cancellation finance and policy evidence. These focused checks may overlap earlier regressions. The Chromium proof used an isolated synthetic database and no external provider; it does not verify payments, refunds, the full cross-platform journey or a staging release.
- The exact product candidate and route coverage are unchanged. No production account, install or deploy.

## W228 follow-through: worker request through pharmacy approval

- **One real local production-build Chromium workflow passed** using separate booked worker, unrelated pharmacist and pharmacy owner sessions. A worker at 390 px could review and submit a request without horizontal overflow. The owner saw the pending case; a separate database check confirmed the accepted assignment was still unreleased. The unrelated worker could not see the request or approve it.
- The pharmacy owner supplied a reason and explicitly approved. The worker re-opened the same case and saw the recorded decision. Read-only database checks confirmed one approval action and a release of the original assignment with no fee or invoice.
- This supplements W227's 117 backend checks; it does not add 117 new tests, claim payment-provider verification or count as an entire cross-platform journey. Runtime, route scope and installed-device status are unchanged. No merge or deployment.

## W229 follow-through: cross-border holiday preview

- **Two local production-build Chromium cases passed** against the real isolated Django API. A browser on Perth time reviewed synthetic assistant shifts with equal UTC windows. For 24 December 2026 the Gold Coast posting kept 17:00–20:00 AEST and its pricing response classified two holiday hours; the Tweed posting kept 18:00–21:00 AEDT and classified none. The Review step kept the correct pharmacy and time range. No posting was submitted.
- **17/17 maintained holiday tests passed**, plus four direct December calendar/pricing probes. On the 28 December positive control both store calendars classified all three hours as holiday time. The direct probes supported the exact UTC conversions; they do not represent a second browser journey.
- This is the owner preview, not locked worker terms, payroll, individual entitlement, installed-device acceptance or staging. No release source or company records changed.

## W230 follow-through: offer review, consent and stale terms

- **10 local Chromium fixture cases passed** on the production dashboard build, covering dated offer recovery, expired/overlapping/overnight choices, private requirements recovery, account loss, safe exits and separate consent proofs for original dates. Fixture responses do not prove a server write.
- **45/45 maintained PostgreSQL checks passed** for concurrent terms revision, frozen accepted recruitment terms, worker pay review, exact offer requirements and owner-to-worker offers. They exercised the real backend with synthetic data, not a live payment provider.
- **One connected production-build Chromium case passed**, using real isolated Django and a 390 px browser. The workforce account saw the exact rate and date; deliberate consent unlocked the submit action; the signed-in read after reload matched the saved terms. The offer was awaiting pharmacy confirmation. No payment or live provider was used.
- No source changes, native installs, staging deployment or merge.

## W231 follow-through: missed overnight clocking

- **One connected production-build Chromium case passed** with real isolated Django/SQLite. At 390 px on Perth browser time, a delegated roster manager opened the selected Melbourne pharmacy from Attendance Approvals, reviewed 10 pm–5 am pharmacy-local hours, and explicitly confirmed and explained the recovery. The same revised timesheet showed seven worked hours after reload, with the planned break not deducted as an actual break. A manager from a different pharmacy was denied the timesheet.
- An independent database read confirmed one attendance session and exactly two manager-attributed punches with matching reasons and no break punches. The maintained roster recovery suite also passed **23/23 PostgreSQL checks**, including lock, changed-revision and selected payroll-output contracts. No live payroll or kiosk device was involved.
- **UX issue found and corrected in W232:** the valid roster-only manager gets a misleading connection-and-retry message for the separate staff PIN panel when its API correctly replies forbidden. Attendance recovery itself is unaffected. Keep the staff PIN authorization unchanged, use the existing Expo access rule on Web, and distinguish denial from temporary failure.
- No source changes, installed-device test, staging deployment or merge.

## Previous exact product checkpoint (W217)

- Source `1b19cf9d1a588185c997eb0afc69febb50d59b92`, tree `9b759cc734e698a22643d69c1a89ea1a521eb59c`. [Exact roster and attendance receipt](../phase4-checkpoints/1b19cf9d1a588185c997eb0afc69febb50d59b92/README.md). Two test files only; no shipping changes, new scoped routes, or device claims.
- **18/18 isolated Django checks passed**, covering consented same-slot roster replacement, auditable attendance correction and cross-site provisional approval. Disposable SQLite and locally executed product services; not full client/device or staging acceptance.

## W218 follow-through: PostgreSQL roster and attendance

- Kept W217 source and tree unchanged. **60 tests passed, zero skips** on local PostgreSQL 16.16 with a fresh disposable database and the real migration graph.
- Targeted the maintained team-cover, vacancy, roster correction, approval-locking and cover-terms concurrency suites. This is separate from the 18 SQLite cases and may overlap earlier broad domain counts; do not add them to the route inventory.
- Separately, **3/3 Chromium cases** on the unchanged production-built Vite client verified delegated overnight-row recovery and return, the locked read-only row, and staff permission denial. These cases use a synthetic API fixture and are not the PostgreSQL cases above.
- No real shift, payment or provider was touched. Current native packaging/installation, independent integrated acceptance and staging are separate.

## W219 follow-through: sign-in and owner setup

- **6/6 production-built Vite browser checks** reverified password-help return, signed-out email/phone verification recovery with no code sent, no sign-in loops, original card branding and organisation invite options recovering without sending an invitation.
- **12/12 Expo owner setup React Native Web checks** at 320 px and the fixture's 140% text setting. Real current owner screens preserve draft edits on Back, retry failed reads, do not carry a held prior-account request forward, and open from four old step links and the legacy context redirect. The harness uses synthetic auth/read responses and animation seams. Compact visual samples are local spot checks, not motion or installed-device acceptance.
- W217 product tree and the 546-route scope are unchanged. These results do not prove full registration, SMS, invite delivery, an installed client or staging.

## W220 follow-through: invitations and membership authority

- **30/30 local PostgreSQL checks passed**, with a fresh migrated database and no skips. The maintained suites cover pharmacy-scoped manager onboarding, preservation of existing roles, and Explorer upgrades that require explicit consent for the current invitation. No real emails or accounts were used.
- Separately, **7/7 production-built Vite browser checks** with synthetic API responses verified same-link retry, useful expired-link recovery, role-correct actions, and withholding partial results when both membership lists could not be checked. No browser invitation or acceptance was submitted.
- Product source and scoped route coverage are unchanged. These are complementary local checks, not a single cross-platform journey or staging/device approval.

## W221 follow-through: current Android test package

- The current Expo and Shared Core code (unchanged from W216 to W217) built offline with R8 into a locally test-signed ARM64 APK, 58,206,508 bytes. The packaged Hermes bytecode differs from the older W208 identity-pilot package.
- APK SHA-256: `791fa8ac8636eaa927232c8abdbe234d6b937ce7a15124f624000a7a4622f1f8`. Embedded Hermes SHA-256: `d766a002d6f58d93ce30a32b90c3a0fa21e30b507bf1620f6f05917ee5d371c3`. Verified 16 KB ZIP alignment, the expected test certificate and v2/v3 signatures, ARM64 manifest metadata and disabled Expo Updates, Crashlytics collection and messaging auto-initialisation. This is a loopback-only synthetic test build, not a Play Store or production-signed build.
- No hosted phone was reserved and no upload, install, launch, device sign-in or installed acceptance took place. iPhone, Windows and controlled staging remain separate release gates.

## W222 follow-through: real Web Explorer consent and workspace handoff

- **One connected Chromium journey passed** at a 390 px starting viewport using the existing production Next/Vite assets and the current Django source with an isolated synthetic SQLite copy. The Explorer signed in and returned to Memberships. A second signed-in Explorer could not see that invitation. Closing the consent dialog left the first invitation pending with no acceptance request.
- Agreeing made one successful acceptance request, opened Other Staff onboarding and left the Assistant membership visible as active after browser reload. An independent database read confirmed exactly one accepted membership and consent receipt, the original synthetic CV path preserved, and no membership or role change for the other Explorer.
- The invitation was created through the actual membership API during deterministic fixture setup, with outbound setup work suppressed. The browser used the real local application and no mocked API. This verifies the recipient's Web handoff, not the sender UI, mail delivery, Expo parity, a hosted device or staging. No product code or route totals changed.

## W223 follow-through: real Web leave workflow and open timezone defect

- **The same-zone worker to owner leave flow passed** in local production Chromium with current Django and disposable SQLite: one unpaid request, owner review of 11 am–1 pm AEDT in a Perth browser, approval, and the worker seeing the approval and unpaid classification after reload. No actual email, payroll operation or production data.
- **The additional cross-zone scenario failed.** With the worker in Perth and the pharmacy in Melbourne, the same 11 am input was accepted as 03:00 UTC rather than 00:00 UTC. The pharmacy therefore receives 2 pm AEDT although the worker entered 11 am. This is a real persisted three-hour error in the worker's Web leave request, not a failure of manager formatting.
- Keep this journey open. The worker's Web form currently uses the browser timezone for input and display. Expo source also converts new leave inputs through the device zone; that platform has not been runtime-reproduced in this check. Fix pharmacy-local input and readback, preserve draft values when times cannot be resolved, and rerun with worker and site in different zones and at DST boundaries. Source and route totals are unchanged.

## Previous exact product checkpoint (W216)

- Source `d984847260a8ab8b1e620785d569d051a01eb61a`, tree `afaa56fcb1c07f0d1de691a594c1becb9bd72309`. [Exact recovery and verification receipt](../phase4-checkpoints/d984847260a8ab8b1e620785d569d051a01eb61a/README.md). Six test files changed; no product or route inventory changes.
- Local Expo script sweep: **1,677/1,677 passed, zero skips** under project-isolated Node resolution. The four remaining checks now pass and one account-switch case was added.
- The 18 narrow-layout pharmacy editor browser checks verify authorised entry and denials, same-pharmacy retry and account continuity. They are synthetic fixture checks, not hosted acceptance or an installed app.

## Previous exact product checkpoint (W215)

- Source `376a0aef24276106889ca846834546b188aaec42`, tree `c11c852eb1582053b77178d6957d8cdaf21f7fb6`. [Focused fixtures, broad results and Explorer browser evidence](../phase4-checkpoints/376a0aef24276106889ca846834546b188aaec42/README.md). Changed six test files only.
- Broad suite **1,672/1,676** with zero skips in project-isolated Node resolution. The ordinary host shell gave 1,670; two original dependency checks were affected by a global-only package and passed without verifier changes after isolating resolution. Four functional-contract checks remain open.
- Browser fixture verifies Explorer Shift Centre recovery and keyboard board-to-detail on both tested sizes. No fresh route inventory, installer or release readiness claim.

## Previous exact product checkpoint (W214)

- Source `6ca8ee87ecdda6e0bd14614ccd2eddba88e5b81c`, tree `4f944704c1d69d21252eb51ff538d56139b1a3c7`. [Recovered test coverage and bundle evidence](../phase4-checkpoints/6ca8ee87ecdda6e0bd14614ccd2eddba88e5b81c/README.md). Four test files changed; no runtime source changed.
- Broad Expo script sweep: **1,661/1,676** with no skips, **15 unresolved**. The prior 208/208 focused result still applies to the unchanged invoice and notification runtime. Android and iOS compiled on the identical W213 app source. This is not full Senior Package or installed-device acceptance.

## Previous exact product checkpoint (W213)

- Source `9d1ef1a2f4ed37b5f09fd9366842165cd7a8f308`, tree `b8e145d73ea4b5a221cb14b5f7aac989481d3b7e`. [Referral fixtures and local sweep](../phase4-checkpoints/9d1ef1a2f4ed37b5f09fd9366842165cd7a8f308/README.md). Test-only change; both previously failing referral sharing cases now pass, including stale response suppression.
- Focused Expo notification, ratings, invoice and finance regression: 208/208. Broader local Expo script sweep: 1,625/1,676; 51 unresolved failures. This sweep is not Senior Package Testing or installed-device acceptance. The W212 notification implementation is unchanged.

## Previous exact product checkpoint (W212)

- Source `06f1e16d2efd1684cc925c4d4dd5e0d273412031`, tree `91931aa633914fd3dea4fd86f07282c0bfba22dc`. [Expo invoice-review notification checks and recovery patch](../phase4-checkpoints/06f1e16d2efd1684cc925c4d4dd5e0d273412031/README.md).
- Expo inbox and redacted device-response harnesses verify the signed-in worker’s own receipt before opening the matching invoice. Workspace proof reaches the existing editor with the same invoice. Full Expo TypeScript no-emit passed. Two unrelated referral test-harness failures reproduce on W211; the full suite is not green.
- Expo changed after the frozen W208 APK. That build remains valid only for its original identity pilot and cannot verify this candidate or the new invoice route. No provider, installation, full journey or deployed acceptance is implied.

## Previous exact product checkpoint (W211)

- Source `459dd3e3a3c7e2379dce71c4cd483e872242810c`, tree `372ad6c86294ba653e537e4177bd5c5869681f93`. [Recovery patch and invoice handoff proof](../phase4-checkpoints/459dd3e3a3c7e2379dce71c4cd483e872242810c/README.md).
- Seeded local Django and production-built Chromium verified issued invoices (save, version history, PDF, locally captured delivery and duplicate protection), received invoices (only sent revision visible and a real correction request), and both Web alert controls reaching the same editable invoice afterward. An old notification path had led to a dead end.
- Only Web alert navigation and its helper tests changed. Expo, kiosk, backend and Shared Core are unchanged. The previous W209/W210 checks below keep their prior scope; full acceptance on this product tree remains open.

## Previous exact product checkpoint (W209)

- Source `5073b49bad56242a3e0dfb5231c4cd2334183f1d`, tree `5008a6e5e9627627ecbff77b04c5c08c7aeeb9f3`. [Recovered patch and signed-out browser receipt](../phase4-checkpoints/5073b49bad56242a3e0dfb5231c4cd2334183f1d/README.md).
- A seeded owner could see the login page before the server-side sign-out completed. The existing terminal logout page passed as a control. After routing the menu through it, the local production-build Chromium regression passed: backend HTTP 200, refresh cookie cleared, both tabs returned to login and a protected revisit still required authentication.
- W209 changes only the Vite dashboard profile-menu wiring and seeded browser coverage. The preflight below is the previous source baseline; its mobile, kiosk, backend and Shared Core code is unchanged. Web/browser and full integrated acceptance must still be completed on the new exact candidate. W209 does not increase the count of 546 scoped route entries and does not claim notification/WebSocket, installed-device or staging evidence.

## W210 follow-through: delegated manager and real local notification connection

- No product-source change from W209. With the production-built Web client and a loopback proxy that sends WebSocket upgrades directly to local Daphne with the original path intact, the browser received the server's notification-ready frame. An independently connected observer received the server's close on ordinary logout. The owner flow still closed both tabs and removed the browser session.
- A separate seeded delegated manager check passed: the assigned pharmacy was available, another pharmacy was denied, and the same profile-menu action signed out both tabs. These are two local Chromium scenarios with real isolated Django, not deployed Nginx or general real-time notification delivery proof.
- **23 existing PostgreSQL session-revocation and notification WebSocket checks passed** on the exact source using a disposable local database. The earlier local Next-only fallback did not model the repository gateway's direct WebSocket route. Controlled staging, provider delivery, other browsers, all journeys and installed devices remain open.

## Candidate

- Source `939174816c6860cf4253a4294ff4add470b6ca58`, tree `4bf1950dbc2b92cc5a631c12fc6e9a32065af4cc`. The source delta after the complete route-sweep checkpoint changes three test harnesses and two compact Expo label treatments with their focused tests. Web, backend, kiosk and Public Next product subtrees were unchanged for the corresponding checks.
- **546/546 inventoried client-route entries have a scoped check:** 304 Expo, 193 Vite, 48 Public Next, and one kiosk renderer route. Some entries have permission-denial, redirect, or browser-fallback evidence only. The count does not close the 15 cross-platform journeys or prove release readiness.

## Verified local candidate preflight

| Check | Result | Scope |
| --- | --- | --- |
| Shared Core | **1,259 passed across 135 files** | Repaired the team-cover test seam without weakening its required consent, scope or offline-write assertions. Native payroll harness exercises the actual locked-period guard, including wrong-period, open and busy controls. The TypeScript dependency source-map warning did not fail the run. |
| Vite Web connected browser cohort | **48 passed** | Locally built same-origin dashboard; synthetic browser fixtures for selected role/auth boundaries, chat, booking-to-invoice, team cover and attendance, leave, offers, and Talent Board. Not a real-backend sign-off. |
| Public Next production build and browser cohort | **10 passed** | Local signed-out navigation, hero and typography, imagery, keyboard controls, contrast and visual difference between the teal escalation section, mobile promo and navy footer, and selected public recovery. |
| Standalone kiosk renderer | **46 passed** | The isolated `/kiosk.html` renderer with synthetic bridge/backend: keyboard/PIN, QR and offline recovery, retry, manager access, and receipts. Not an MSI, Windows installation, WebView2 or actual device proof. |
| Expo scoped browser and type checking | **Passed** | Exact 8 worker-settings and 7 owner-profile browser checks re-ran after compact visual fixes. See the separate exact Android/iPhone bundle receipt below. Scope tests and bundles are not installed builds. |
| Targeted Django SQLite | **66 passed, 28 skipped** | 94 targeted cases discovered, with PostgreSQL-only and other explicit skips not accepted as passes. Exact unchanged backend scope: payroll, roster recovery and authority, cover terms, timesheet read audit, time zones and push preferences. |
| Targeted PostgreSQL 16.16 contracts | **111 passed** | Isolated loopback database: roster/attendance locking and publication, authority, team cover and payroll. Migration drift reported no changes. The broader suite is recorded separately below; these counts may overlap. |
| Static routing, architecture and deployment preflight | **Passed; 11 audit tests passed** | Native route discovery, frontend static wiring, Shared Core package and transport boundaries, API v1 cutover, and static production routing; Django deployment-security configuration and invariants passed with synthetic values. No deployed instance or container was checked. |
| Expo lint | **0 errors; 97 warnings** | The repository lint command exits successfully. Warnings are recorded, not silently removed or described as a clean lint result. |
| Native acceptance host-test contracts | **70 passed** | Full local Python host-test suite. Updated a stale test expectation to assert the existing stricter appointment-save guard; no app code or runtime requirement changed. Not a device run. |
| PostgreSQL 16.16 serializer and affected domains | **2,277 passed** | Full cohort from the serializer workflow, on a disposable local PostgreSQL database. No skipped tests were reported. This is not the full Senior Package or a release rehearsal. |
| Password recovery, sensitive administration and recovery contracts | **53 PostgreSQL cases passed; 18 inventory checks passed** | Disposable PostgreSQL 16.16 UTF-8, exact source: password-link checks, sensitive support and billing administration, cancellation resolution, and Package C recovery rules. The first isolated cluster used SQL_ASCII, which cannot represent the existing Unicode fixtures; the full correct-encoding rerun passed. Inventory assertions test comparison controls, not actual backup restoration. Counts are separate and may overlap with the broader cohort. |
| Exact local PostgreSQL backup and rollback rehearsal | **Passed** | PostgreSQL server, pg_dump and pg_restore all 16.16. Migrated verified main `bd8c3526bdd1bf4ccddcb08139514a4ae691b27a`, created its real synthetic database dump, checked the candidate upgrade and migration drift, and independently restored both candidate and pre-upgrade dumps into fresh databases. The repository comparator passed across all 282 tables and the candidate fixture verified restored records. Ran the workflow’s database sequence locally without Docker or any staging access. This proves database recovery for the synthetic scenario, not deployed database or attachment storage recovery. |
| Android ARM64 test packaging | **Signed and verified locally** | Exact application source with local test configuration, R8 release build succeeded offline. 58,206,508 bytes; APK SHA-256 `ff3c561764aaf8055999d15398310958e50ebeb3ad6677ecc3e70b663396470d`; embedded Hermes SHA-256 `3b08629382a43fa4f7a691ce4b5a5da455913b5aedefde5058b0b68b4a445002`. Verified ARM64-only, 16 KB ZIP alignment, test certificate, v2/v3 signatures, synthetic loopback endpoints, and disabled Expo Updates. Offline packaging removed the symbol-upload plugin only from the generated scratch project, with Firebase telemetry and messaging auto-init disabled for this test artifact. No device installation, external distribution, push, Crashlytics, or production release proof. |
| Native synthetic data fixtures | **44 passed** | Exact source, fresh local SQLite. Package C, engine, location, named-pattern, profile QR and shift-board fixtures passed. This verifies test-data contracts, not an installed app. |
| Exact Expo Android and iPhone bundle preflight | **Both passed** | Clean source `b83ee1e2edb6f8a55db8f70d2c95eef5c62be0e9`; only the Python test harness changed on the current source. Local loopback test targets, Metro/Hermes exported both platforms. This is bytecode/assets rather than a signed APK, IPA or installed-device run. Android SHA-256 `dc71c3d6d5764ba311ab4a14efed6a5cab1089a71491d5bbf43dfd4280ad27ad`; iOS `685ba49400569c9aa3ad81183943c577481865d4bc75c76ce9942ce440ca7621`. |
| Real Django seeded browser, development-app run | **8 passed; 3 unresolved renderer crashes** | Fresh isolated SQLite and synthetic accounts/captured mail. The three interrupted tests did not supply product pass/fail evidence; no waiver. The first production-build retry used development-only separate-origin expectations, which are invalid under Next’s production single-origin rewrites. That incompatible run is not product evidence. |
| Real Django seeded browser, production builds | **11 distinct local cases passed across two runs** | Nine passed in the production-build cohort; both signed reference cases passed in the separate production-topology follow-up. Fresh synthetic data for each: Marketplace safety, ratings/privacy, alert preferences, availability, public application, reference submission and decline. The follow-up checks the inaccessible development-only file path (404 in production, no private content), Next’s actual API namespace and the same no-session, submission, terminal-state and replay assertions. This is not a single green full-suite run; the first run’s two development-topology expectations did not pass on production builds. |
| Independent browser design spot review | **Reviewed; two compact fixes verified** | Public photos and headline, pale teal escalation, lavender app promo and navy footer, and 320/1280 kiosk ready and recovery samples. At 320px/140%, the qualifications dropdown label now fits and owner Terms/Privacy can wrap. This is visual sample evidence, not native design sign-off. |

The initial mixed Web/Kiosk browser attempt used the wrong origin or entry for some fixtures. The displayed counts are from the corrected independent Web, Public and standalone kiosk runs. Failed attempts were not accepted as product evidence. The earlier Shared Core run found failing harness seams; the complete corrected suite was rerun, not selectively waived.

## What remains

- Verify the reference-mail paths through the actual deployed gateway when authorised, and complete the remaining Senior Package cross-client/connected journeys and integrated acceptance. Keep client-fixture, seeded SQLite and PostgreSQL results separate.
- Android/iPhone bundles are verified separately from installed-device acceptance. Run test builds on approved real Android/iPhone devices (hosted physical devices can supply hardware) and the Windows kiosk MSI on a suitable licensed Windows VM or device. Keep real camera, notifications, entitlement-dependent checks and any required target device/peripheral behavior separate.
- Obtain explicit approval for any external device service use, build upload/signing change, merge or deployment. Controlled staging and operational launch acceptance have not been started or signed off.
