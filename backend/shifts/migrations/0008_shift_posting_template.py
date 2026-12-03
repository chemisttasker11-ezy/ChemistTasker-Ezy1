import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ('shifts', '0006_cancellation_replacement_occurrence'),
        ('client_profile', '0115_regional_escalation_policy'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [migrations.CreateModel(
        name='ShiftPostingTemplate',
        fields=[
            ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
            ('name', models.CharField(max_length=80)),
            ('name_key', models.CharField(editable=False, max_length=240)),
            ('draft', models.JSONField(default=dict)),
            ('clock_windows', models.JSONField(default=list)),
            ('revision', models.PositiveIntegerField(default=1)),
            ('pharmacy', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='client_profile.pharmacy')),
            ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
        ],
        options={'constraints': [models.UniqueConstraint(fields=('user', 'pharmacy', 'name_key'),
                                                          name='posting_template_private_name')]},
    )]
