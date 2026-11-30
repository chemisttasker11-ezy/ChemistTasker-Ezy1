# Backend runtime recovery — 30 November 2026

Base reviewed: `507ff2e8e4e5c1b66fc9d89db343af8f3a99402e`, cumulative draft PR #280.
This is targeted implementation evidence, not A+B or release acceptance.

## Root cause and correction

The production and development Dockerfiles and backend CI target Python 3.12.
The previous pin set could not resolve: Twisted 26.10.0 requires
`zope-interface>=8`, while the manifest pinned 7.2. The failure was reproduced
locally with `pip install --dry-run --ignore-installed --report ... -r
backend/requirements.txt`; it matches hosted job 141369930854.

The companion pin is now `zope.interface==8.7`. Its version-specific PyPI metadata
confirms Python >=3.11 and non-yanked CPython 3.12 wheels for Linux x86_64/aarch64,
macOS and Windows. The nine existing advisory-remediation upgrades are retained.
No vulnerable downgrade or advisory suppression was introduced.

The successful resolver also identified six previously floating runtime
dependencies. Their actual selected versions are now explicit: cbor2 6.3.0,
ujson 6.1.0, django-formtools 2.7, django-phonenumber-field 8.5.0, qrcode 7.4.2 and
pypng 0.20220715.0. All 120 installed application packages have manifest pins.

## Audit reliability

`backend_runtime_audit.yml` installs pip-audit 2.10.1 and packaging 25.0 in an
independent auditor environment before attempting the application install. It
captures the requested manifest, source commit and pip install report/log.
The metadata collector always runs with the auditor interpreter, so a resolver
failure no longer causes the misleading missing-packaging exception.

When no resolved audit exists, the collector verifies the requested exact pins
and labels the result `requested_pins` with `audit_available=false`. That result
does not imply successful installation or a clean vulnerability audit. Selected
versions must have a non-yanked Python/platform-compatible wheel or source
distribution. A source-only result explicitly records that a build is required.
Registry failures and unavailable selected versions fail evidence collection.
The collector does not modify pins or suppress audit results.

Five executable regressions cover application-install failure, yanked pins,
Python/platform compatibility, non-exact requirements and registry failures.
The runtime workflow additionally builds both actual Dockerfiles using the
repository root and runs pip check, ASGI import, Django check and the real PDF
rendering/runtime contracts inside each image. These container jobs are targeted
runtime checks; they do not substitute for Full Senior Package Testing.

## Actual local evidence

Executed in an isolated Python 3.12.14 environment against this source:

- Complete pinned application install: passed.
- `python -m pip check`: passed, no broken requirements.
- Independent `pip_audit --requirement requirements.resolved.txt --no-deps
  --disable-pip --strict --progress-spinner off --format json`: 120 packages,
  zero known vulnerabilities, exit 0; no ignore flags.
- Version-specific PyPI metadata verification for all 120 selected pins: passed.
- `from core.asgi import application`: passed.
- `manage.py check --settings=core.contract_test_settings`: no issues.
- `manage.py makemigrations --check --dry-run
  --settings=core.contract_test_settings`: no changes.
- `manage.py test core.test_runtime_contract core.test_pdf_rendering_contract
  core.test_foundation_startup core.test_foundation_dependencies
  --settings=core.contract_test_settings --verbosity=2 --noinput`: 8 passed,
  including actual invoice PDF rendering.
- `python -m unittest discover -s scripts -p test_backend_runtime_releases.py
  -v`: 5 passed.

Auth/billing and the full existing serializer/domain SQLite workflow command
are being executed separately; their results belong in the cumulative evidence
register once complete. Docker is unavailable in this local execution host, so
the added production/development container jobs require hosted verification.
PostgreSQL, native devices and the final cumulative candidate are separate gates.

## CVE-2026-106454 investigation

The historical “no fixed release” finding must not be carried forward without
checking the selected runtime. The upstream advisory's affected range is
`<=26.4.0`; its patched-version field remains “None”. The selected 26.10.0 wheel
contains the upstream correction: non-wildcard input in `wildcardToRegexp` is
escaped before regex compilation. A harmless local check confirmed that
`(a+)+z` matches the literal mailbox name and does not match `aaaaaz`. The current
strict audit reports no finding for 26.10.0. No exception was added.

The application uses Daphne for ASGI HTTP/WebSocket serving and contains no
Twisted IMAP server, LIST/LSUB handler or `twisted.mail` import. That source review
limits application reachability of the historical issue; it is not the reason
for passing the audit. The patched installed code and current audit are the
remediation evidence. The established Daphne/Channels architecture is preserved.

Primary sources checked:

- https://pypi.org/pypi/Twisted/26.10.0/json
- https://pypi.org/pypi/zope.interface/8.7/json
- https://pypi.org/project/zope.interface/8.7/
- https://github.com/twisted/twisted/security/advisories/GHSA-8pqf-f4m5-798g
- https://github.com/twisted/twisted/commit/2f8a3c29246f4eb324690e06a9767a11dc4aec9f
- https://security-tracker.debian.org/tracker/CVE-2026-106454

All evidence used synthetic test configuration and disposable local environments.
No production resources, customer data, deployments or protected branches changed.
