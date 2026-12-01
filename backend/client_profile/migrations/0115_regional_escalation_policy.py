from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0114_ahpra_provider_stages')]
    operations = [
        migrations.AddField('organization', 'regional_escalation_enabled', models.BooleanField(default=False)),
        migrations.AddField('organization', 'regional_escalation_revision', models.PositiveIntegerField(default=0, editable=False)),
        migrations.AddField('shift', 'escalation_region', models.CharField(max_length=255, blank=True, default='')),
        migrations.AddField('shift', 'escalate_to_region', models.DateTimeField(null=True, blank=True)),
        migrations.AlterField('shift', 'visibility', models.CharField(max_length=20, default='PLATFORM', choices=[
            ('FULL_PART_TIME', 'Full/Part Time Pharmacy Members'), ('LOCUM_CASUAL', 'Locum/Casual Pharmacy Members'),
            ('OWNER_CHAIN', 'Owner Chain'), ('REGION', 'Organization Region'),
            ('ORG_CHAIN', 'Organization Chain'), ('PLATFORM', 'Platform (Public)'),
        ])),
    ]
