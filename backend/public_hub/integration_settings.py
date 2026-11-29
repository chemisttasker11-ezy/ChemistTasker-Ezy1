"""Compatibility entry point for hermetic editorial/community integration tests.

Use the real application registry and verification policy. A hand-picked app
list cannot represent cross-domain startup or the promoted account models.
All provider transports and the database still come from the disposable
contract settings; the public rollout flag is enabled for this test harness.
"""
from .test_settings import *  # noqa: F403

PUBLIC_COMMUNITY_ENABLED = True
