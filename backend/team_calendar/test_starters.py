from django.test import TestCase
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_staff_member
from team_calendar.models import CalendarTaskStarter


class CalendarStarterTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Starter test')
        self.worker, self.member = make_staff_member(self.pharmacy)
        self.other, self.other_pharmacy = make_owner_with_pharmacy('Other store')
        self.manager = client_for(self.owner)
        self.base = f'/api/v1/calendar-drafts/{self.pharmacy.pk}/starters/'

    def test_manager_crud_with_unique_titles(self):
        created = self.manager.post(self.base, {'title': 'Fridge temperature', 'body': 'Record twice daily.'}, format='json')
        self.assertEqual(created.status_code, 201, created.data)
        self.assertEqual(created.data, {'id': created.data['id'], 'title': 'Fridge temperature', 'body': 'Record twice daily.'})
        self.assertEqual(self.manager.post(self.base, {'title': 'Fridge temperature'}, format='json').status_code, 400)
        self.assertEqual(self.manager.post(self.base, {'title': '  '}, format='json').status_code, 400)
        self.assertEqual(self.manager.get(self.base).data['items'], [created.data])
        self.assertEqual(self.manager.delete(f"{self.base}{created.data['id']}/").status_code, 204)
        self.assertEqual(self.manager.get(self.base).data['items'], [])
        self.assertEqual(self.manager.delete(f"{self.base}{created.data['id']}/").status_code, 404)

    def test_starters_are_private_and_store_scoped(self):
        CalendarTaskStarter.objects.create(pharmacy=self.pharmacy, title='Store one starter')
        CalendarTaskStarter.objects.create(pharmacy=self.other_pharmacy, title='Store two starter')
        self.assertEqual(client_for(self.worker).get(self.base).status_code, 403)
        self.assertEqual(client_for(self.other).get(self.base).status_code, 403)
        self.assertEqual(client_for(self.worker).post(self.base, {'title': 'Nope'}, format='json').status_code, 403)
        self.assertEqual([row['title'] for row in self.manager.get(self.base).data['items']], ['Store one starter'])
        other_row = CalendarTaskStarter.objects.get(pharmacy=self.other_pharmacy)
        self.assertEqual(self.manager.delete(f'{self.base}{other_row.pk}/').status_code, 404)
