"""Hermetic public-content tests using the real account and verification models.

Public authorship now depends on the current onboarding verification policy.
The former auth.User-only harness could no longer exercise that policy and
failed when the real article serializer loaded onboarding. Use the common
in-memory contract database, local transports and real application startup;
never substitute a permissive publishing policy for this test entry point.
"""
from core.contract_test_settings import *  # noqa: F403
