"""GM-18-Q14: losing admission removes the same card until restored."""
from datetime import timedelta

from django.test import TestCase
from django.utils import timezone

from client_profile.characterization_support import BASE, client_for, make_user
from onboarding.models import ExplorerOnboarding, OtherStaffOnboarding, PharmacistOnboarding
from talent.models import ExplorerPost, ExplorerPostReaction, SavedProfessionalContact
from talent.post_visibility import discoverable_talent_posts


POSTS = BASE + 'explorer-posts/'
SAVED = BASE + 'saved-professional-contacts/'


class TalentDiscoveryEligibilityTests(TestCase):
    def test_contractor_card_disappears_and_returns_after_expiry_and_revocation(self):
        worker = make_user('PHARMACIST', is_mobile_verified=True)
        profile = PharmacistOnboarding.objects.create(
            user=worker, verified=True, ahpra_verified=True,
            ahpra_expiry_date=timezone.localdate(),
        )
        card = ExplorerPost.objects.create(
            author_user=worker, role_category='PHARMACIST', headline='Synthetic contractor',
            reference_code='SYN-CONTRACTOR', work_types=['LOCUM'],
        )
        viewer = client_for(make_user('OWNER'))
        bookmarks = {'kind': 'WORKER_LISTING', 'reference': card.reference_code}
        detail = f'{POSTS}{card.pk}/'
        self.assertEqual(viewer.post(detail + 'like/').status_code, 200)
        self.assertEqual(viewer.post(SAVED, bookmarks, format='json').status_code, 201)

        def assert_visibility(visible):
            for reader, route, params in (
                (client_for(), 'public-feed/', {'reference_code': card.reference_code}),
                (viewer, 'feed/', {'saved_only': 'true'}), (viewer, '', {}),
            ):
                response = reader.get(POSTS + route, params)
                self.assertEqual(response.status_code, 200, response.data)
                self.assertEqual([r['id'] for r in response.data['results']], [card.pk] if visible else [])
            self.assertEqual(viewer.get(detail).status_code, 200 if visible else 404)
            self.assertEqual(len(viewer.get(SAVED).data), int(visible))
            mine = client_for(worker).get(POSTS, {'mine': 'true'}).data['results']
            self.assertEqual([r['id'] for r in mine], [card.pk])

        assert_visibility(True)
        PharmacistOnboarding.objects.filter(pk=profile.pk).update(
            ahpra_expiry_date=timezone.localdate() - timedelta(days=1),
        )
        assert_visibility(True)  # A passed expiry date doesn't hide the listing.
        PharmacistOnboarding.objects.filter(pk=profile.pk).update(
            ahpra_expiry_date=timezone.localdate() + timedelta(days=100), ahpra_verified=False,
        )
        assert_visibility(False)
        self.assertEqual(viewer.post(SAVED, bookmarks, format='json').status_code, 400)
        PharmacistOnboarding.objects.filter(pk=profile.pk).update(ahpra_verified=True, verified=False)
        assert_visibility(False)
        PharmacistOnboarding.objects.filter(pk=profile.pk).update(verified=True)
        assert_visibility(True)
        self.assertTrue(ExplorerPostReaction.objects.filter(post=card).exists())
        self.assertEqual(SavedProfessionalContact.objects.filter(reference=card.reference_code).count(), 1)
        card.refresh_from_db()
        self.assertIsNone(card.hidden_at)

    def test_other_staff_mobile_and_onboarding_apply_to_historical_uncategorized_card(self):
        worker = make_user('OTHER_STAFF', is_mobile_verified=True)
        OtherStaffOnboarding.objects.create(user=worker, verified=True, role_type='ASSISTANT')
        card = ExplorerPost.objects.create(author_user=worker, headline='Synthetic assistant')
        viewer = client_for(make_user('OWNER'))
        detail = f'{POSTS}{card.pk}/'
        self.assertEqual(viewer.get(detail).status_code, 200)
        type(worker).objects.filter(pk=worker.pk).update(is_mobile_verified=False)
        self.assertEqual(viewer.get(detail).status_code, 404)
        type(worker).objects.filter(pk=worker.pk).update(is_mobile_verified=True)
        self.assertEqual(viewer.get(detail).status_code, 200)

    def test_current_admission_for_many_authors_is_one_read(self):
        for index in range(6):
            worker = make_user('OTHER_STAFF', is_mobile_verified=True)
            OtherStaffOnboarding.objects.create(user=worker, verified=index % 2 == 0, role_type='ASSISTANT')
            ExplorerPost.objects.create(author_user=worker, headline=f'Synthetic worker {index}')
        with self.assertNumQueries(1):
            self.assertEqual(len(discoverable_talent_posts(ExplorerPost.objects.all())), 3)

    def test_existing_explorer_pitch_keeps_explorer_visibility_after_staff_upgrade(self):
        explorer = make_user('EXPLORER')
        profile = ExplorerOnboarding.objects.create(user=explorer, verified=True)
        pitch = ExplorerPost.objects.create(
            author_user=explorer, explorer_profile=profile, role_category='EXPLORER', headline='Training pitch',
        )
        type(explorer).objects.filter(pk=explorer.pk).update(role='OTHER_STAFF')
        response = client_for().get(POSTS + 'public-feed/')
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([r['id'] for r in response.data['results']], [pitch.pk])
        self.assertIsNone(response.data['results'][0]['author_user_id'])
