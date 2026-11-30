"""GM-24-Q23: emitted share URLs resolve and contain only public opportunities."""
from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from core.sitemap import _build_shift_urls
from shifts.models import Shift
from shifts.public_sitemap import active_public_shifts


class PublicSitemapTests(TestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy()

    def shift(self, **values):
        return Shift.objects.create(pharmacy=self.pharmacy, created_by=self.owner,
                                    role_needed='ASSISTANT', employment_type='FULL_TIME',
                                    visibility='PLATFORM', min_hourly_rate=30, max_hourly_rate=35, **values)

    def test_public_url_uses_actual_share_token_and_opens(self):
        shift = self.shift()
        urls = _build_shift_urls('https://public.example.test/')
        self.assertEqual(urls[0]['loc'], f'https://public.example.test/shifts/link?token={shift.share_token}')
        response = client_for().get(f'/api/v1/view-shared-shift/?token={shift.share_token}')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data['id'], shift.pk)

    def test_dedicated_hidden_internal_and_tokenless_rows_never_enter_public_sitemap(self):
        self.shift(dedicated_user=make_user())
        self.shift(public_hidden_at=timezone.now())
        self.shift(withdrawn_at=timezone.now())
        self.shift(is_roster_container=True)
        self.shift(share_token=None)
        public = self.shift()
        limited = self.shift()
        Shift.objects.filter(pk=limited.pk).update(visibility='STAFF')
        self.assertEqual(list(active_public_shifts().values_list('pk', flat=True)), [public.pk])
