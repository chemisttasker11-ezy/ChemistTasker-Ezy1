"""A retained device notification is not proof of current account ownership."""
from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from notifications.models import Notification


class RatingReceiptNavigationTests(TestCase):
    def test_alert_detail_returns_only_the_current_accounts_stored_destination(self):
        current = get_user_model().objects.create_user(email='current-rating@example.test', role='PHARMACIST')
        previous = get_user_model().objects.create_user(email='previous-rating@example.test', role='PHARMACIST')
        owned = Notification.objects.create(user=current, title='Rating received',
            type=Notification.Type.ALERT, payload={'kind': 'rating_received'}, action_url='/dashboard/ratings')
        foreign = Notification.objects.create(user=previous, title='Previous account rating',
            type=Notification.Type.ALERT, payload={'kind': 'rating_received'}, action_url='/dashboard/ratings?pharmacy_id=7')
        client = APIClient(); client.force_authenticate(current)
        result = client.get(f'/api/v1/alerts/{owned.pk}/')
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.data['action_url'], '/dashboard/ratings')
        self.assertEqual(client.get(f'/api/v1/alerts/{foreign.pk}/').status_code, 404)
        self.assertIn(APIClient().get(f'/api/v1/alerts/{owned.pk}/').status_code, (401, 403))
        owned.refresh_from_db(); foreign.refresh_from_db()
        self.assertIsNone(owned.read_at)
        self.assertIsNone(foreign.read_at)
