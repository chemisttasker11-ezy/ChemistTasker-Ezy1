from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('notifications', '0005_scrub_kiosk_notice_secrets'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.CreateModel(name='AlertPreference', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('category', models.CharField(max_length=32)),
            ('app_enabled', models.BooleanField(default=True)),
            ('email_enabled', models.BooleanField(default=True)),
            ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='alert_preferences', to=settings.AUTH_USER_MODEL)),
        ], options={'constraints': [models.UniqueConstraint(fields=('user', 'category'), name='unique_alert_preference')]}),
        migrations.CreateModel(name='AlertEvent', fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('event_key', models.CharField(max_length=200)),
            ('kind', models.CharField(max_length=64)),
            ('email_status', models.CharField(default='skipped', max_length=16)),
            ('created_at', models.DateTimeField(auto_now_add=True)),
            ('notification', models.OneToOneField(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='alert_event', to='notifications.notification')),
            ('user', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='alert_events', to=settings.AUTH_USER_MODEL)),
        ], options={'constraints': [models.UniqueConstraint(fields=('user', 'event_key'), name='unique_alert_event_recipient')]}),
    ]
