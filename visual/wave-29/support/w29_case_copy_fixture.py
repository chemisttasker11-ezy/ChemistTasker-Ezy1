import os
import re
from pathlib import Path
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice

from support.case_history import case_choices
from support.models import AdminAction, DomainAction


class CaseSelectorFixture(TestCase):
    def test_render_only(self):
        staff = get_user_model().objects.create_superuser(
            email='support-copy@example.test', password='synthetic-password', role='OWNER')
        client = Client(enforce_csrf_checks=True)
        client.force_login(staff, backend='django.contrib.auth.backends.ModelBackend')
        device = TOTPDevice.objects.create(user=staff, confirmed=True, name='Synthetic admin')
        session = client.session
        session[DEVICE_ID_SESSION_KEY] = device.persistent_id
        session.save()
        export_url = reverse('otpadmin:support_domainaction_export_case')
        base = client.get(export_url, secure=True)
        with patch('support.admin.case_choices', return_value=[*case_choices(),
                       ('example.FutureCase', 'Future case category')]):
            fallback = client.get(export_url, secure=True)
        folder = Path(os.environ['CASE_CAPTURE_FOLDER'])
        for name, html in (('default', base), ('fallback', fallback)):
            self.assertEqual(html.status_code, 200)
            content = html.content.decode()
            content = re.sub(r'<input type="hidden" name="csrfmiddlewaretoken" value="[^"]*">', '', content)
            (folder / (name + '.html')).write_text(content)
        (folder / 'url.txt').write_text(export_url + '\n')
        self.assertFalse(AdminAction.objects.exists())
        self.assertFalse(DomainAction.objects.exists())
