import uuid

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion
import django.utils.timezone


class Migration(migrations.Migration):
    dependencies = [('users', '0010_legal_agreements')]
    operations = [
        migrations.CreateModel(name='AccountLifecycle', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('state', models.CharField(choices=[('ACTIVE', 'Active'), ('PAUSED', 'Paused'), ('DELETION_PENDING', 'Deletion requested'), ('DELETED', 'Personal data erased')], default='ACTIVE', max_length=20)),
            ('request_id', models.UUIDField(default=uuid.uuid4, editable=False)),
            ('reason', models.CharField(blank=True, max_length=1000)),
            ('paused_at', models.DateTimeField(blank=True, null=True)),
            ('requested_at', models.DateTimeField(blank=True, null=True)),
            ('deletion_due_at', models.DateTimeField(blank=True, db_index=True, null=True)),
            ('intents_closed_at', models.DateTimeField(blank=True, null=True)),
            ('next_attempt_at', models.DateTimeField(db_index=True, default=django.utils.timezone.now)),
            ('erased_at', models.DateTimeField(blank=True, null=True)),
            ('updated_at', models.DateTimeField(auto_now=True)),
            ('user', models.OneToOneField(on_delete=django.db.models.deletion.PROTECT, related_name='account_lifecycle', to=settings.AUTH_USER_MODEL)),
        ]),
        migrations.CreateModel(name='AccountLifecycleAction', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('subject_reference', models.PositiveBigIntegerField(db_index=True)),
            ('actor_reference', models.PositiveBigIntegerField(null=True)),
            ('reason_code', models.CharField(max_length=32)),
            ('request_id', models.UUIDField()),
            ('action', models.CharField(max_length=24)),
            ('previous_state', models.CharField(max_length=20)),
            ('next_state', models.CharField(max_length=20)),
            ('created_at', models.DateTimeField(default=django.utils.timezone.now, editable=False)),
        ], options={'ordering': ('created_at', 'pk')}),
    ]
