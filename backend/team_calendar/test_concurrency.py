"""PostgreSQL proof that waiting calendar writes recheck current authority."""
from contextlib import nullcontext
from datetime import date
from queue import Queue
from threading import Thread
from time import monotonic, sleep
from unittest import skipUnless
from unittest.mock import patch

from django.db import close_old_connections, connection, transaction
from django.test import TransactionTestCase
from client_profile.characterization_support import client_for, make_owner_with_pharmacy, make_user
from organizations.models import PharmacyAdmin
from team_calendar.models import CalendarChange, CalendarEvent
from users.models import User


@skipUnless(connection.vendor == 'postgresql', 'Requires real PostgreSQL row-lock waiting.')
class CalendarRevocationPostgresTests(TransactionTestCase):
    def setUp(self):
        self.owner, self.pharmacy = make_owner_with_pharmacy('Calendar waiting authority')
        self.manager = make_user('PHARMACIST')
        self.admin = PharmacyAdmin.objects.create(user=self.manager, pharmacy=self.pharmacy,
                                                 admin_level='ROSTER_MANAGER', is_active=True)
        self.event = CalendarEvent.objects.create(pharmacy=self.pharmacy, date=date(2026, 12, 7),
                                                  title='Retained event', created_by=self.owner)

    def race(self, method='patch', *, disable_recheck=False):
        identity, result = Queue(), Queue()
        def mutate():
            close_old_connections()
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SET lock_timeout = '8s'")
                    cursor.execute('SELECT pg_backend_pid()')
                    identity.put(cursor.fetchone()[0])
                client = client_for(User.objects.get(pk=self.manager.pk))
                url = f'/api/v1/calendar-events/{self.event.pk}/'
                response = client.patch(url, {'title': 'Changed after revocation'}, format='json') if method == 'patch' else client.delete(url)
                result.put(response.status_code)
            except BaseException as exc:
                result.put(exc)
            finally:
                connection.close()

        context = patch('team_calendar.views.refresh_mutation_scope', return_value=None) if disable_recheck else nullcontext()
        with context:
            with transaction.atomic():
                CalendarEvent.objects.select_for_update().get(pk=self.event.pk)
                with connection.cursor() as cursor:
                    cursor.execute('SELECT pg_backend_pid()')
                    blocker = cursor.fetchone()[0]
                thread = Thread(target=mutate, daemon=True)
                thread.start()
                waiting = identity.get(timeout=5)
                deadline = monotonic() + 5
                while monotonic() < deadline:
                    with connection.cursor() as cursor:
                        cursor.execute('SELECT pg_blocking_pids(%s)', [waiting])
                        if blocker in cursor.fetchone()[0]:
                            break
                    sleep(0.01)
                else:
                    self.fail('Calendar mutation did not reach the held PostgreSQL row lock.')
                PharmacyAdmin.objects.filter(pk=self.admin.pk).update(is_active=False)
            thread.join(timeout=10)
            self.assertFalse(thread.is_alive(), 'The waiting mutation did not finish.')
        value = result.get(timeout=1)
        if isinstance(value, BaseException):
            raise value
        return value

    def test_revoked_manager_cannot_edit_after_waiting_for_event_lock(self):
        self.assertEqual(self.race(), 403)
        self.event.refresh_from_db()
        self.assertEqual(self.event.title, 'Retained event')
        self.assertFalse(CalendarChange.objects.exists())

    def test_revoked_manager_cannot_delete_after_waiting_for_event_lock(self):
        self.assertEqual(self.race('delete'), 403)
        self.assertTrue(CalendarEvent.objects.filter(pk=self.event.pk).exists())
        self.assertFalse(CalendarChange.objects.exists())

    def test_negative_control_cached_permission_reproduces_the_unauthorized_write(self):
        self.assertEqual(self.race(disable_recheck=True), 200)
        self.event.refresh_from_db()
        self.assertEqual(self.event.title, 'Changed after revocation')
        self.assertEqual(CalendarChange.objects.count(), 1)
