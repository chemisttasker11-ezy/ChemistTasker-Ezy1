from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [
        ('client_profile', '0106_shiftslot_planned_breaks'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [migrations.CreateModel(name='ShiftOfferRequirementRevision', fields=[
        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
        ('version', models.PositiveIntegerField()),
        ('request_id', models.UUIDField()),
        ('requirements', models.JSONField(default=list)),
        ('created_at', models.DateTimeField(auto_now_add=True)),
        ('reviewed_at', models.DateTimeField(blank=True, null=True)),
        ('declined_at', models.DateTimeField(blank=True, null=True)),
        ('offer', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
            related_name='requirement_revisions', to='client_profile.shiftoffer')),
        ('requested_by', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL,
            related_name='requested_offer_requirements', to=settings.AUTH_USER_MODEL)),
        ('worker', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
            related_name='received_offer_requirements', to=settings.AUTH_USER_MODEL)),
    ], options={'constraints': [
        models.UniqueConstraint(fields=('offer', 'version'), name='offer_requirement_version'),
        models.UniqueConstraint(fields=('offer', 'request_id'), name='offer_requirement_request'),
    ]})]
