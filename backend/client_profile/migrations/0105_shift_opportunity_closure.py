from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [('client_profile', '0104_team_cover_consent'), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [migrations.CreateModel(name='ShiftOpportunityClosure', fields=[
        ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
        ('intent_kind', models.CharField(choices=[('INTEREST', 'Application'), ('OFFER', 'Offer')], max_length=10)),
        ('intent_reference', models.PositiveBigIntegerField()),
        ('shift_reference', models.PositiveBigIntegerField()),
        ('pharmacy_reference', models.PositiveBigIntegerField()),
        ('confirmed_assignment_reference', models.PositiveBigIntegerField()),
        ('selected_occurrence_ids', models.JSONField(default=list)),
        ('overlapping_occurrence_ids', models.JSONField(default=list)),
        ('reason', models.CharField(default='CONFIRMED_OVERLAPPING_BOOKING', max_length=80)),
        ('created_at', models.DateTimeField(auto_now_add=True)),
        ('shift', models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL,
                                    related_name='opportunity_closures', to='client_profile.shift')),
        ('worker', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE,
                                     related_name='opportunity_closures', to=settings.AUTH_USER_MODEL)),
    ], options={'constraints': [models.UniqueConstraint(fields=('intent_kind', 'intent_reference'),
                                                       name='shift_intent_closure_unique')]})]
