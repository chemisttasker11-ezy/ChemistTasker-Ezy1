from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('talent', '0011_pharmacyunavailability'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [migrations.CreateModel(
        name='AvailabilityReview',
        fields=[
            ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
            ('version', models.PositiveIntegerField(default=0)),
            ('confirmed_at', models.DateTimeField(blank=True, null=True)),
            ('confirmed_fingerprint', models.CharField(blank=True, max_length=64)),
            ('remind_at', models.DateTimeField(blank=True, db_index=True, null=True)),
            ('reminder_sent_at', models.DateTimeField(blank=True, null=True)),
            ('last_request_id', models.UUIDField(blank=True, null=True)),
            ('last_request_fingerprint', models.CharField(blank=True, max_length=64)),
            ('user', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL)),
        ],
    )]
