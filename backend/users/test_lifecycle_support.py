"""Isolated domain ports for identity tests; no live providers or booking engine."""
from unittest import mock

from onboarding.services.account_erasure import erase_profile_personal_data
from users.lifecycle_port import AccountLifecycleServices


class LifecycleTestBindings:
    def setUp(self):
        super().setUp()
        self.lifecycle_services = AccountLifecycleServices(
            booking_obligations=mock.Mock(return_value=[]), close_account_intents=mock.Mock(return_value=True),
            revoke_calendars=mock.Mock(), revoke_calendar_device=mock.Mock(),
            erase_feature_data=erase_profile_personal_data, preserve_financial_records=mock.Mock(),
        )
        for target, value in [('users.lifecycle_port._services', self.lifecycle_services),
                              ('users.device_sessions.notify_auth_changed', mock.Mock()),
                              ('celery.app.base.Celery.send_task', mock.Mock())]:
            patcher = mock.patch(target, value)
            patcher.start()
            self.addCleanup(patcher.stop)
