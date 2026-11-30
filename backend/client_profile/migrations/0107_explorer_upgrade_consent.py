import uuid

from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    # Package C integration will follow the incoming A+B 0106 migration.
    dependencies = [('client_profile', '0105_shift_opportunity_closure')]
    operations = [migrations.CreateModel(
        name='ExplorerUpgradeConsent',
        fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('subject_reference', models.PositiveBigIntegerField()),
            ('inviter_reference', models.PositiveBigIntegerField()),
            ('invited_at', models.DateTimeField()),
            ('token', models.UUIDField(default=uuid.uuid4, editable=False, unique=True)),
            ('target_account_role', models.CharField(max_length=20)),
            ('staff_role', models.CharField(max_length=20)),
            ('accepted_at', models.DateTimeField(blank=True, null=True)),
            ('membership', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL,
                                             related_name='explorer_upgrade_consents', to='client_profile.membership')),
        ],
        options={'constraints': [models.UniqueConstraint(fields=('membership', 'invited_at'), name='explorer_invite_consent_version')]},
    )]
