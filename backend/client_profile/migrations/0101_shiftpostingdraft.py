import django.db.models.deletion
import uuid
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0100_pharmacy_proprietor'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [migrations.CreateModel(
        name='ShiftPostingDraft',
        fields=[
            ('id', models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
            ('payload', models.JSONField(default=dict)),
            ('revision', models.PositiveIntegerField(default=1)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('updated_at', models.DateTimeField(auto_now=True)),
            ('deleted_at', models.DateTimeField(blank=True, null=True)),
            ('pharmacy', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to='client_profile.pharmacy')),
            ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
        ],
        options={'indexes': [models.Index(fields=['user', 'pharmacy', 'deleted_at'], name='shift_draft_private_scope')]},
    )]
