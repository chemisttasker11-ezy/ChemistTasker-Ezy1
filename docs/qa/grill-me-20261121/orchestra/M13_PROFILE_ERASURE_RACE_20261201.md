# M13 profile erasure and current administration

This forward reconstruction starts from the original recovered authority chain
`213cdc41788acec14acca1bdef0440cce97167f9`. The unavailable `79f888` source and its
historical execution are not presented as recovered implementation or new proof.

## Reproduced failures

Two new controls failed against unchanged production source on PostgreSQL 16.14:

* An OTP-verified staff account changed to Explorer still reached the actual
  administration index and model route. The current platform-site gate did not
  apply the existing Explorer authority prohibition.
* An actual OTP/CSRF profile reassignment waited at its proposed holder's User
  foreign-key write while that account was erased by the canonical lifecycle.
  The original request then succeeded with HTTP 302 and attached the private
  biography to the erased account. Its earlier eligibility read was stale; the
  original profile row's form version had not changed.

The baseline ran nine controls and reported exactly these two failures. The
profile case uses independent PostgreSQL connections and observed real SQL;
the deletion service, profile form and persistence are not replaced. Unrelated
booking/financial test bindings and providers are synthetic.

## Correction

The OTP site now applies the canonical `can_use_admin_authority` predicate to a
fresh persisted staff account. The reasoned-history permission helper applies
the same predicate. Existing legacy staff flags and grants are not rewritten.

Profile administration locks the current actor, old holder and proposed holder
Users in canonical sorted order before locking the profile. It then rechecks
current administration authority and both holder identities, refuses erased
holders, and rebinds the form's User object to the locked record. A changed
holder requires a fresh form; no newly discovered User lock is taken late.
The existing form-version, AHPRA ownership, government-ID cleanup and minimal
reasoned-history controls remain active.

The original Explorer grant-route negative now expects the earlier site-wide
login redirect (302) and explicitly asserts its login destination. It still
asserts no scope mutation and no authority history. This is the intended earlier
denial, not a relaxed success criterion.

## Fresh execution

On 30 November 2026 UTC (1 December in the test log timezone), the corrected source passed **120 tests in 48.150
seconds**, with no skips or errors reported:

```sh
python backend/manage.py test \
  onboarding.test_admin_erasure_postgres core.test_admin_route_security \
  onboarding.test_account_erasure_fences onboarding.test_verification_transitions \
  onboarding.test_gov_id_deletion support.test_domain_admin_routes \
  organizations.test_admin_authority core.test_admin_registry_contract \
  core.test_backend_ownership_boundaries core.test_module_size_ratchet \
  --settings=core.postgres_test_settings --noinput --keepdb
```

New positive controls retain supported live-holder reassignment and ordinary
profile correction with the actual minimal administration history. A second
PostgreSQL control confirms that an actor becoming Explorer during a mutex wait
cannot save. No provider or production account was used.

Both strict architecture checks pass after refreshing the source-derived ledger: zero direct cyclic edges and thirty-six combined cyclic edges. No baseline or allowlist was relaxed.

This is a bounded profile/current-administration correction. Contact delivery,
production retention/erasure composition and broader foundation administration
remain separate work; this record does not claim full M13 or release acceptance.
