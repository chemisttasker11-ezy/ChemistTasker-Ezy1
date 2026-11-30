# M2 / M15 pharmacist hub access — 30 November 2026

## Requirement and reproduced gap

Owner answer `ON-Q02`, repeated by `GM01-Q04`, permits general browsing before full verification but explicitly excludes browsing or commenting in the pharmacist hub until pharmacist verification. The same refinement is recorded in `OWNER_DECISION_LEDGER.md` as `BL-GM01-3`.

At reference `40694688bce42a67a32db0b40791768c40562fa4`, `get_user_chemisttasker_hubs` advertised the pharmacist hub from the account role alone. `HubScopeResolver.platform_scope` checked active/email status and that list, so an email-verified pharmacist could read professional post/poll feeds, direct details and comment lists without any professional profile or with unverified/revoked AHPRA evidence. Existing publishing checks already required fuller verification; they did not protect reads.

The new endpoint regression suite reproduced eight failed assertions across ten tests before the change, including three adverse/review subcases. Confirmed suspension already triggered the canonical account middleware; the other negative states returned HTTP 200 from all six read endpoints.

## Change and engineering choice

`onboarding.verification.community.can_read_pharmacist_hub` owns the professional-read decision. It resolves the current pharmacist profile, requires the existing `ahpra_verified` evidence and asks the canonical current-number `ahpra_state` reader whether any adverse, review or unreadable state overrides that evidence. Pending/no new completed lookup preserves previously recorded verification, as does a provider failure excluded by that state reader. Merely typing an AHPRA number is insufficient. The check performs no provider lookup and does not mutate verification or membership.

The existing hub enumeration calls this capability. Both context/navigation data and the shared scope resolver therefore agree, including list/detail, poll and comment read routes. Full profile completion, optional documents and mobile verification are not added as read requirements. Public authoring still uses `can_publish_community`. Existing private pharmacy, group and organisation membership/admin authorization is unchanged.

**My engineering decision — confirm or change:** use the canonical recorded AHPRA verification result for the owner’s “verified as a pharmacist” requirement; do not interpret possession of an unverified number as professional verification, or impose unrelated full onboarding on reads. No new role gains entry to the pharmacist hub.

Four legacy context expectations now omit the pharmacist tile for unverified fixture users. The broader run also exposed an unrelated outdated tag test which mocked the removed `posts.async_task` symbol. That fixture now exercises the existing durable notification callback and asserts the stored real author, correct event/recipient, recoverable queue failure and generic privacy-safe notice. Application tag behavior was not changed.

## Observed verification

| Check | Observed result |
| --- | --- |
| New real API regressions before change | 10 tests; eight failed assertions, including three adverse/review subcases |
| New regressions plus existing pharmacy hub, public community capability, verification policy and AHPRA core suites after change | 121 tests passed; zero failures, errors or skips |
| Existing module import/cycle policy | Passed: 117 module-level edges, 60 delayed edges, zero mutual pairs; no policy change |
| Whitespace/diff check | Passed |

Exact backend labels:

```sh
python backend/manage.py test pharmacy_hub.test_professional_hub_scope pharmacy_hub.test_api pharmacy_hub.test_hub_scope_contract public_hub.test_community_capability onboarding.test_verification_policy onboarding.test_ahpra_core --settings=core.contract_test_settings
python scripts/module_import_graph.py --check --check-all-cycles --check-baseline
```

Evidence: `/workspace/scratch/54e19c3ff692/workforce-evidence/pharmacist-hub-before.log`, `pharmacist-hub-after.log` (the intermediate stale-fixture error), and `pharmacist-hub-final.log`. The disposable SQLite database was an independent copy of this lane’s normally migrated synthetic database, updated by the real migration runner with `--keepdb`; provider HTTP was forbidden by the test harness. This is API/runtime evidence, not a claim of native-device, staging or production acceptance. Parent integration owns the PostgreSQL and broader final-candidate checks. No production gate, deployment, live record or external message was changed.

## Independent review follow-up: registration number

Root review identified a missing negative: a legacy true `ahpra_verified` flag with a blank or malformed number reached the canonical state reader's pending fallback. Real API regressions reproduced all four invalid cases (null, empty, arbitrary text and truncated PHA number). The read capability now also requires `full_registration_number(profile.ahpra_number)`, using the existing onboarding number validator/normalizer; a valid ten-digit form remains accepted. Publishing policy and private team scope were not changed.

The final expanded six-label suite passed **123 tests, zero skips**, including the valid-number provider-failure control and current-evidence revocation. Before/after evidence is `/workspace/scratch/54e19c3ff692/workforce-evidence/pharmacist-hub-number-before.log` and `pharmacist-hub-number-final.log`. The original 121-test result above is retained as historical evidence of the earlier patch, not substituted for this follow-up.
