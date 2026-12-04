import os, re
from pathlib import Path
from django.contrib.auth import get_user_model
from django.test import Client, TestCase
from django.urls import reverse
from django_otp import DEVICE_ID_SESSION_KEY
from django_otp.plugins.otp_totp.models import TOTPDevice
from support.models import DomainAction

class ActualCaseExportPage(TestCase):
    def test_exact_read_only_render(self):
        staff = get_user_model().objects.create_superuser(
            email='support-visual-fixture@example.test', password='synthetic-test-password', role='OWNER')
        client = Client(enforce_csrf_checks=True)
        client.force_login(staff, backend='django.contrib.auth.backends.ModelBackend')
        device = TOTPDevice.objects.create(user=staff, confirmed=True, name='Synthetic administrator')
        session = client.session
        session[DEVICE_ID_SESSION_KEY] = device.persistent_id
        session.save()
        origin = reverse('otpadmin:support_domainaction_changelist')
        target = reverse('otpadmin:support_domainaction_export_case')
        page = client.get(origin, {'q': 'fictional-case'}, secure=True)
        self.assertEqual(page.status_code, 200)
        self.assertContains(page, target)
        unfiltered = client.get(origin, secure=True)
        self.assertEqual(unfiltered.status_code, 200)
        html = client.get(target, secure=True)
        self.assertEqual(html.status_code, 200)
        self.assertFalse(DomainAction.objects.exists())
        tmp = Path(os.environ['CAPTURE_FIXTURE'])
        for n,p in (('source', page), ('export', html), ('list', unfiltered)):
            text = p.content.decode()
            text = re.sub(r'<input type="hidden" name="csrfmiddlewaretoken" value="[^"]*">', '', text)
            (tmp / (n + '.html')).write_text(text)
        (tmp / 'urls.txt').write_text(origin+'\n'+target+'\n')
