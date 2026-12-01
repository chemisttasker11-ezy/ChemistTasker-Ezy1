import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('billing', '0014_posting_purchase'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='LocumFeeConfirmation',
            fields=[
                ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ('original_shift_id', models.PositiveBigIntegerField()),
                ('offer_ids', models.JSONField()),
                ('selection_hash', models.CharField(max_length=64)),
                ('method', models.CharField(choices=[('covered_days', 'Previously covered booking days'),
                    ('trial', 'Trial booking days'), ('own_staff', 'Own staff'),
                    ('pre_live', 'Platform fee waived'), ('suspension_repost', 'Authorized replacement credit')], max_length=24)),
                ('snapshot', models.JSONField()),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('actor', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL,
                    related_name='locum_fee_confirmations', to=settings.AUTH_USER_MODEL)),
                ('shift', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL,
                    related_name='locum_fee_confirmations', to='client_profile.shift')),
            ],
            options={'constraints': [models.UniqueConstraint(fields=('original_shift_id', 'selection_hash'),
                name='billing_locum_free_selection')]},
        ),
    ]
