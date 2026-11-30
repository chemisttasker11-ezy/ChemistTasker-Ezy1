# ON-P03 selected server-provider signup integration

This implements the bounded source gap identified by the historical
[M17 provider review](M17_PROVIDER_READINESS_SLICE_20261130.md) and original
`codex-handover/research/answers-all-379.txt` answer ON-P03. The owner requires
signup to work without the office computer and allows follow-up protections to
depend on office availability. No deployed setting was changed, no real
person's registration was looked up, and no live-provider or release acceptance
is claimed here.

## Source checkpoints

| Commit | Change |
| --- | --- |
| `89bb51f67` | Recheck current registration number after profile waits and before legacy provider results can write |
| `aa7b60abb` | Preserve normalized-equivalent proprietor numbers while keeping the original request timestamp fence |
| `d7af92b81` | Pinned Scrapling adapter, strict canonical HTML mapping, runtime probe, matching browser installation and synthetic browser workflow |
| `f412d7541` | Route real signup/recheck serializers through selected server providers and canonical AHPRA checks; add migration 0114 and result/lease fencing |
| `a87503377` | Independently implemented symmetric handover when deployment explicitly selects desktop again; see its [review and evidence](ON_P03_EXPLICIT_PROVIDER_HANDOVER_20261201.md) |
| `48d6d1546` | Separate [draft regression correction](ONBOARDING_DRAFT_RECOVERY_20261130.md), needed by the broader onboarding acceptance run |

The local cumulative source uses tree-equivalent cherry-pick `baebf7064` for
`a87503377`; this is one logical change and must not be applied twice.

## Resulting behavior and preserved policy

`AHPRA_SOURCE` explicitly selects `desktop`, `scrapingbee` or `scrapling`.
The existing default remains ScrapingBee. Unsupported values fail before
provider work. Eligible pharmacist, proprietor-pharmacist and intern signup
submissions now create a durable `AhpraCheck` and dispatch only after commit
when a server provider is selected. Explicit recheck uses the same route.
The broker carries the model, profile ID, exact number and check ID; applicant
name and email are read from the current locked profile when applying results.

Server checks use source-specific stages (`scrapingbee` and `scrapling`). Model
and migration 0114 permit all eleven characters of `scrapingbee`; PostgreSQL
insertion and serialized readback are covered. Existing desktop stages remain
valid. The shared/mobile public verification summary is unchanged.

Both server routes use the existing canonical evaluator, verification-state
transitions, review precedence, expiry and restriction handling. A selected
Scrapling route does not depend on the office computer. An explicitly selected
desktop route still does. Existing automatic public rechecks remain desktop-only,
as allowed by ON-P03; this change does not introduce automatic provider fallback
or a new suspension/adjudication policy.

Workers claim and apply under Check → Profile locks, release them during
provider I/O, and recheck current account, registration number, configured
source and exact worker lease before writing. Duplicate workers share one active
lease. Recovered expired leases cannot accept a delayed old response. Erasure's
existing NOWAIT retry behavior is preserved. Request paths do not wait on an
existing Check while holding User/Profile; explicit source handover runs after
commit in the worker lock order. Checked-number immutability remains enforced.

## Scrapling runtime and fail-closed boundaries

The adapter uses official **Scrapling 0.5.2** with its fetcher extra and the
current `StealthyFetcher` API. The installed SDK uses **Patchright**. Both
Docker variants install its Chromium with
`python -m patchright install --with-deps chromium` into the explicit shared
browser path, including non-root access.

Official provenance was checked against [PyPI](https://pypi.org/project/scrapling/),
the [upstream repository](https://github.com/D4Vinci/Scrapling), the published
wheel, and [the StealthyFetcher documentation](https://scrapling.readthedocs.io/en/latest/fetching/stealthy.html).
The wheel SHA-256 is
`b5a6b5fb98d8c61e60af69ebc7d420dbffcd7c5ea94f2a81491333f57c6a6bda`.
The pinned dependency set resolves and `pip check` passes in the isolated
provider interpreter. This is dependency consistency evidence, not a claim of
a completed vulnerability audit or deployed installation.

The adapter accepts a complete normalized PHA number, navigates only the fixed
AHPRA HTTPS register origin, and requires a matching detail record. Missing,
ambiguous or search-input-only numbers cannot verify. Conditions, undertakings
and reprimands must each be explicitly readable; missing sections fail closed.
Challenge pages, 403/429, unavailable runtime, incomplete callbacks and timeouts
produce a provider failure rather than a negative professional determination.
Challenge solving is disabled. No alternative provider is invoked after failure.

Provider log protection covers both the SDK's current context and callback
threads, including exception/stack fields. An actual installed-SDK threaded
control verifies that URLs, numbers and private exception text are suppressed.
Raw HTML is bounded, written to a private temporary file and removed afterwards.

## Validation and remaining environment evidence

The [source-specific manifest](evidence/ahpra-server-provider-20261130/manifest.json)
contains exact module selections, commands, source identities and retained-log
hashes. Cohorts overlap and must not be added as a platform-wide total.

- Legacy registration-fence gate: **39 passed**, zero skips. Its new six-control
  baseline failed three stale-number assertions before the correction.
- Proprietor normalized-number gate: **25 passed**, zero skips. The old writer
  failed both equivalent-format assertions in the added control.
- Actual serializer/signup controls with the pre-integration serializer restored:
  three methods failed four assertions, demonstrating the missing dispatch/check
  path. The existing successfully verified number-edit refusal remains covered.
- Focused provider gate: **45 passed, two browser-only skips**, no failures,
  47 collected. This includes real PostgreSQL stale-number, erasure and duplicate
  worker waits, canonical results, configuration and actual SDK privacy controls.
- The separate draft/handover joined gate passed **43/43**, zero skips.
- Final broader PostgreSQL gate on `48d6d1546`: **414 passed, two browser-only
  skips**, no failures/errors, 416 collected in 196.347 seconds. The exact
  36-module selection includes every onboarding test module except the
  deliberate SQLite-only seed/reset module, plus proprietor verification and
  the onboarding domain contract. No external provider attempt occurred.
- The unchanged SQLite seed/reset companion passed **4/4**, zero skips, in
  0.200 seconds after the full fresh SQLite migration setup. Its command was
  `python backend/manage.py test onboarding.test_ahpra_e2e --settings=core.contract_test_settings --noinput`.

The initial broader run also exposed the pre-existing draft/fixture regressions
and the SQLite-only seed/reset test's deliberate PostgreSQL refusal. Those are
retained as negative evidence, not relabeled as passing tests. The original and
final broad selections are distinct cohorts; exact module and command records
in the manifest prevent their counts being treated as interchangeable.

Local browser installation reached the official Chromium CDN but received
HTTP 403. The local runtime probe consequently reported unavailable; a browser
success is not inferred from SDK installation. Hosted workflow
`ahpra_provider_runtime.yml` requires the real pinned SDK/browser with
`CT_AHPRA_BROWSER_TEST=1`, exercises intercepted synthetic search/click/DOM
parsing, and retains source/probe/log artifacts. All browser requests are
intercepted before initial navigation. The cumulative lead also registered the
same real-browser controls in both Docker runtime-smoke jobs to verify packaged
browser dependencies and non-root execution.

The actual hosted SDK/browser gate **passed 24 tests, zero skips**, in 2.189
seconds on published source `01b64523267ccb473508838f21fa0bc82352a9fa`:
[run 46439430214, job 141920152118](https://github.com/chemisttasker11-ezy/ChemistTasker-Ezy1/actions/runs/46439430214/job/141920152118).
The independently inspected artifact `15389471726` contains the matching COMMIT,
test log and real synthetic probe. The probe reports browser launched and DOM
checked, with external requests and live verification both false. Its 1,075-byte
ZIP SHA-256 is
`981dae43d9b7ad62bc657cd51aaf37b7494b9639fcd2b6c9621724c5f0fc8cdf`.
The text entries are retained beside the manifest. The original `probe.json`
entry included Django startup logs before the JSON record; it is preserved
byte-for-byte as `hosted-01b-probe.log` with that filename provenance recorded.
This proves that historical source's actual synthetic browser execution; it
does not assert a later head or either container passed.

Final-head SDK/browser and both container results, deployed provider selection/credentials,
authorized synthetic staging verification with the office unavailable, and any
live external-provider acceptance remain separate evidence. This document alone
does not close M17 Full Senior Package Testing.
