import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('shifts', '0009_shift_posting_template_settings'),
        ('client_profile', '0120_shiftoffer_dated_payment_window'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [migrations.CreateModel(
        name='BookingCancellationConsent',
        fields=[
            ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
            ('operation_key', models.CharField(editable=False, max_length=72, unique=True)),
            ('original_shift_id', models.PositiveBigIntegerField(editable=False)),
            ('original_pharmacy_id', models.PositiveBigIntegerField(editable=False)),
            ('review_digest', models.CharField(editable=False, max_length=64)),
            ('snapshot', models.JSONField(editable=False)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('actor', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='booking_cancellation_consents', to=settings.AUTH_USER_MODEL)),
            ('shift', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL,
                related_name='cancellation_consent_receipts', to='client_profile.shift')),
        ],
    )]
